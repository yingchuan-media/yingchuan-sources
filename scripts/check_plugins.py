import base64
import hashlib
import re
from pathlib import Path

from check_subscriptions import public_url, read_json


SUBSCRIPTION_PATH = "plugins/subscription.json"
PLUGINS_DIR = "plugins"
SUBSCRIPTION_MAX_BYTES = 256 * 1024
BUNDLE_MAX_BYTES = 2 * 1024 * 1024
MAX_PLUGINS = 128

PLUGIN_ID_RE = re.compile(r"^[a-z0-9]+(?:\.[a-z0-9-]+){2,}$")
MANIFEST_FILE_RE = re.compile(r"^[a-z0-9][a-z0-9._-]*\.ycplugin$")
SUBSCRIPTION_PLUGIN_REL_RE = re.compile(r"^\.\./plugins/[a-z0-9][a-z0-9._-]*\.ycplugin$")
ENTRY_FILE_RE = re.compile(r"^[A-Za-z0-9_-]+\.js$")
SEMVER_RE = re.compile(r"^\d+\.\d+\.\d+$")
LOOSE_SEMVER_RE = re.compile(r"^\d+(?:\.\d+){0,2}$")
DOMAIN_HOST_RE = re.compile(r"^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$")
SETTING_KEY_RE = re.compile(r"^[a-zA-Z][a-zA-Z0-9_]{0,31}$")

REQUIRED_CAPABILITIES = {
    "video": ("detail", "play"),
    "cloud": ("detail", "play"),
    "shortdrama": ("detail", "play"),
    "comic": ("detail", "pages"),
    "live": ("play",),
    "music": ("play",),
    "novel": ("detail", "chapters", "content"),
    "rss": ("feeds", "articles", "article"),
    "tool": ("catalog",),
}

# iOS cannot decode these manifest types in a shared subscription.
STANDALONE_TYPES = {"rss", "tool"}

# yc1 v1. Each entry lists the host feature version and its prerequisite exports.
VIDEO_FEATURES = {
    "cloud.oauth2": (1, {"accountProfile", "accountLogout", "detail", "play"}),
    "playback.externalAudio": (1, {"play"}),
    "playback.externalSubtitles": (1, {"play"}),
    "playback.webPage": (1, {"detail", "play"}),
    "video.homeContinuation": (1, {"home", "category"}),
    "video.comments": (1, {"comments"}),
    "video.commentReplies": (1, {"comments", "commentReplies"}),
    "person.sort": (1, {"person"}),
}

ALLOWED_MANIFEST_KEYS = {
    "requiredCapabilities", "toolApiVersion",
    "schema", "id", "name", "version", "author", "description", "type",
    "adult", "language", "minAppVersion", "entry", "icon", "loginUrl",
    "permissions", "capabilities", "settings", "update", "integrity",
}

ALLOWED_SUBSCRIPTION_ITEM_KEYS = {
    "id", "name", "manifest", "type", "adult", "version", "description",
}


def validate_domain_rule(raw):
    if not isinstance(raw, str) or raw != raw.strip() or not raw:
        raise ValueError("Invalid domain rule")
    lowered = raw.lower()
    if lowered != raw or any(ch.isspace() for ch in lowered):
        raise ValueError(f"Domain rule must be lowercase without whitespace: {raw}")
    wildcard = lowered.startswith("*.")
    host = lowered[2:] if wildcard else lowered
    if "*" in host or ":" in host or "/" in host:
        raise ValueError(f"Invalid domain rule: {raw}")
    if not DOMAIN_HOST_RE.fullmatch(host) or not any(ch.isalpha() for ch in host):
        raise ValueError(f"Invalid domain rule host: {raw}")
    public_url(f"https://{host}/")
    return wildcard, host


def domain_rule_matches(rule, host):
    wildcard, suffix = rule
    candidate = host.lower().rstrip(".")
    if candidate == suffix:
        return True
    return wildcard and candidate.endswith(f".{suffix}")


def _policy_allows_host(rules, host):
    return any(domain_rule_matches(rule, host) for rule in rules)


def _validate_permissions(permissions, login_url):
    if not isinstance(permissions, dict):
        raise ValueError("Plugin permissions must be an object")
    allowed_perm_keys = {"http", "media", "cloudflare", "storage", "login", "cookieShare", "proxy"}
    if set(permissions) - allowed_perm_keys:
        raise ValueError("Unexpected keys in plugin permissions")

    raw_http = permissions.get("http")
    if not isinstance(raw_http, list) or not raw_http:
        raise ValueError("permissions.http must be a non-empty list")
    http_rules = [validate_domain_rule(item) for item in raw_http]

    raw_media = permissions.get("media")
    media_rules = []
    if raw_media is not None:
        if not isinstance(raw_media, list):
            raise ValueError("permissions.media must be a list")
        media_rules = [validate_domain_rule(item) for item in raw_media]

    for flag in ("cloudflare", "storage", "login"):
        if flag in permissions and type(permissions[flag]) is not bool:
            raise ValueError(f"permissions.{flag} must be a boolean")

    proxy_policy = permissions.get("proxy")
    if proxy_policy is not None:
        if not isinstance(proxy_policy, str) or proxy_policy.strip().lower() not in {"system", "direct"}:
            raise ValueError(f"permissions.proxy must be 'system' or 'direct': {proxy_policy!r}")

    if login_url is not None:
        if not isinstance(login_url, str) or not login_url.strip():
            raise ValueError("loginUrl must be a non-empty HTTPS URL")
        parsed_login = public_url(login_url)
        if parsed_login.scheme != "https":
            raise ValueError("loginUrl must use HTTPS")
        if not _policy_allows_host(http_rules, parsed_login.hostname):
            raise ValueError(f"loginUrl host not declared in permissions.http: {parsed_login.hostname}")

    cookie_share = permissions.get("cookieShare")
    if cookie_share is not None:
        if not isinstance(cookie_share, list):
            raise ValueError("permissions.cookieShare must be a list")
        if cookie_share and permissions.get("login") is not True:
            raise ValueError("permissions.cookieShare requires permissions.login = true")
        for rule in cookie_share:
            if not isinstance(rule, dict) or set(rule) != {"from", "to", "names"}:
                raise ValueError("Invalid cookieShare rule schema")
            from_rule = validate_domain_rule(rule["from"])
            if not _policy_allows_host(http_rules, from_rule[1]):
                raise ValueError(f"cookieShare.from not allowed by permissions.http: {rule['from']}")
            to_list = rule["to"]
            if not isinstance(to_list, list) or not to_list:
                raise ValueError("cookieShare.to must be a non-empty list")
            allowed_to_rules = http_rules + media_rules
            for target in to_list:
                to_rule = validate_domain_rule(target)
                if not _policy_allows_host(allowed_to_rules, to_rule[1]):
                    raise ValueError(f"cookieShare.to not allowed by permissions.http or permissions.media: {target}")
            names = rule["names"]
            if not isinstance(names, list) or not 1 <= len(names) <= 30:
                raise ValueError("cookieShare.names must contain 1 to 30 names")
            for name in names:
                if not isinstance(name, str) or not name or "*" in name or any(ch.isspace() for ch in name):
                    raise ValueError(f"Invalid cookieShare cookie name: {name!r}")


def _web_playback_host(host):
    # General validation already requires lowercase, well-formed DNS rules.
    labels = host.split(".")
    reserved = {"local", "localhost", "internal", "lan", "home", "arpa", "invalid", "test", "onion", "localdomain"}
    return (not host.startswith("*.") and len(host) <= 253 and all(len(label) <= 63 for label in labels)
            and labels[-1] not in reserved and re.fullmatch(r"[a-z]{2,}", labels[-1]) is not None)


def _validate_manifest_fields(manifest):
    if not isinstance(manifest, dict):
        raise ValueError("Plugin manifest must be an object")
    extra_keys = set(manifest) - ALLOWED_MANIFEST_KEYS
    if extra_keys:
        raise ValueError(f"Unexpected plugin manifest keys: {sorted(extra_keys)}")

    if type(manifest.get("schema")) is not int or manifest["schema"] != 1:
        raise ValueError("Plugin manifest schema must be 1")

    plugin_id = manifest.get("id")
    if not isinstance(plugin_id, str) or len(plugin_id) > 100 or not PLUGIN_ID_RE.fullmatch(plugin_id):
        raise ValueError("Invalid plugin id")

    name = manifest.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 40:
        raise ValueError("Invalid plugin name")

    version = manifest.get("version")
    if not isinstance(version, str) or not SEMVER_RE.fullmatch(version):
        raise ValueError("Invalid plugin version")

    author = manifest.get("author")
    if not isinstance(author, dict) or not isinstance(author.get("name"), str) or not author["name"].strip():
        raise ValueError("Invalid plugin author")
    if "contact" in author and author["contact"] is not None and not isinstance(author["contact"], str):
        raise ValueError("Invalid plugin author.contact")

    if "description" in manifest and manifest["description"] is not None:
        if not isinstance(manifest["description"], str) or not manifest["description"].strip():
            raise ValueError("Invalid plugin description")

    kind = manifest.get("type")
    if not isinstance(kind, str) or kind not in REQUIRED_CAPABILITIES:
        raise ValueError("Unsupported plugin type")
    if kind == "tool":
        if type(manifest.get("toolApiVersion")) is not int or manifest["toolApiVersion"] != 1:
            raise ValueError("toolApiVersion must be 1 for tool plugins")
    elif "toolApiVersion" in manifest:
        raise ValueError("toolApiVersion is only valid for tool plugins")

    if type(manifest.get("adult")) is not bool:
        raise ValueError("Plugin manifest adult must be a boolean")

    min_app = manifest.get("minAppVersion")
    if not isinstance(min_app, str) or not LOOSE_SEMVER_RE.fullmatch(min_app):
        raise ValueError("Invalid plugin minAppVersion")
    if kind == "cloud" and tuple(map(int, min_app.split("."))) < (1, 6, 51):
        raise ValueError("Cloud plugins require minAppVersion >= 1.6.51")

    entry = manifest.get("entry")
    if not isinstance(entry, str) or not ENTRY_FILE_RE.fullmatch(entry):
        raise ValueError("Invalid plugin entry script filename")

    _validate_permissions(manifest.get("permissions"), manifest.get("loginUrl"))

    capabilities = manifest.get("capabilities")
    if (not isinstance(capabilities, list) or not capabilities
            or any(not isinstance(cap, str) or not cap for cap in capabilities)):
        raise ValueError("Plugin capabilities must be a non-empty string list")
    for req_cap in REQUIRED_CAPABILITIES[kind]:
        if req_cap not in capabilities:
            raise ValueError(f"Plugin type={kind} requires capability: {req_cap}")

    required = manifest.get("requiredCapabilities", {})
    if not isinstance(required, dict):
        raise ValueError("requiredCapabilities must be an object")
    for feature, version in required.items():
        if feature == "playback.webPage":
            if kind != "video" or plugin_id.startswith("cloud.") or ".cloud." in plugin_id:
                raise ValueError("playback.webPage requires a non-cloud video plugin")
            permissions = manifest["permissions"]
            hosts = set(permissions["http"])
            if hosts != set(permissions.get("media") or []) or not all(map(_web_playback_host, hosts)):
                raise ValueError("playback.webPage requires identical explicit public hosts in http and media")
            if (any(permissions.get(key) for key in ("storage", "login", "cloudflare", "cookieShare"))
                    or manifest.get("loginUrl")):
                raise ValueError("playback.webPage does not allow storage, login or verification permissions")
        if feature == "cloud.oauth2" and (kind != "cloud" or tuple(map(int, min_app.split("."))) < (1, 6, 52)):
            raise ValueError("cloud.oauth2 requires a cloud plugin and minAppVersion >= 1.6.52")
        if feature not in VIDEO_FEATURES:
            raise ValueError(f"Unknown requiredCapabilities feature: {feature}")
        maximum, prerequisites = VIDEO_FEATURES[feature]
        if type(version) is not int or not 1 <= version <= maximum:
            raise ValueError(f"Unsupported requiredCapabilities version for {feature}")
        if missing := prerequisites.difference(capabilities):
            raise ValueError(f"requiredCapabilities {feature} missing exports: {sorted(missing)}")

    settings = manifest.get("settings")
    if settings is not None:
        if not isinstance(settings, list):
            raise ValueError("Plugin settings must be a list")
        for setting in settings:
            if (not isinstance(setting, dict)
                    or not isinstance(setting.get("key"), str) or not SETTING_KEY_RE.fullmatch(setting["key"])
                    or not isinstance(setting.get("name"), str) or not setting["name"].strip()
                    or setting.get("type") not in {"text", "select", "secret"}):
                raise ValueError("Invalid plugin setting definition")
            if "playback.webPage" in required and setting["type"] == "secret":
                raise ValueError("playback.webPage does not allow secret settings")

    update = manifest.get("update")
    if update is not None:
        if not isinstance(update, dict):
            raise ValueError("Plugin update block must be an object")
        update_url = update.get("url")
        if update_url is not None and update_url != "":
            parsed_update = public_url(update_url)
            if parsed_update.scheme != "https":
                raise ValueError("Plugin update.url must use HTTPS")

    return entry


def validate_bundle(bundle, expected_entry_meta=None):
    if not isinstance(bundle, dict) or set(bundle) != {"manifest", "files"}:
        raise ValueError("Plugin archive envelope must have exact keys {manifest, files}")

    manifest = bundle["manifest"]
    entry = _validate_manifest_fields(manifest)

    files = bundle["files"]
    if not isinstance(files, dict) or set(files) != {entry}:
        raise ValueError(f"Plugin files must contain only entry script: {entry}")
    script = files[entry]
    if not isinstance(script, str) or not script.strip():
        raise ValueError("Plugin entry script must be non-empty UTF-8 text")

    integrity = manifest.get("integrity")
    if not isinstance(integrity, dict) or not isinstance(integrity.get("files"), dict):
        raise ValueError("Plugin manifest must declare integrity.files")
    expected_digest = integrity["files"].get(entry)
    actual_digest = "sha256-" + base64.b64encode(hashlib.sha256(script.encode("utf-8")).digest()).decode("ascii")
    if expected_digest != actual_digest:
        raise ValueError(f"Plugin integrity mismatch for {entry}: expected={expected_digest}, actual={actual_digest}")

    if expected_entry_meta is not None:
        for field in ("id", "name", "version", "type"):
            if manifest[field] != expected_entry_meta[field]:
                raise ValueError(f"Subscription metadata mismatch on {field} for {manifest['id']}")
        if manifest["adult"] is not expected_entry_meta["adult"]:
            raise ValueError(f"Subscription metadata mismatch on adult for {manifest['id']}")
        if "description" in expected_entry_meta and expected_entry_meta["description"] is not None:
            if manifest.get("description") != expected_entry_meta["description"]:
                raise ValueError(f"Subscription metadata mismatch on description for {manifest['id']}")

    return manifest


def validate_plugin_entry(item, plugins_dir, *, allow_parent_prefix=False, expected_adult=None):
    plugins_dir = Path(plugins_dir)
    if not isinstance(item, dict) or set(item) - ALLOWED_SUBSCRIPTION_ITEM_KEYS:
        raise ValueError("Invalid plugin subscription entry schema")
    for req_field in ("id", "name", "manifest", "type", "adult", "version"):
        if req_field not in item:
            raise ValueError(f"Missing required plugin subscription field: {req_field}")

    pid = item["id"]
    if not isinstance(pid, str) or len(pid) > 100 or not PLUGIN_ID_RE.fullmatch(pid):
        raise ValueError(f"Invalid plugin id in subscription: {pid!r}")

    if not isinstance(item["name"], str) or not item["name"].strip():
        raise ValueError("Plugin entry name must be non-empty")
    if item["type"] not in REQUIRED_CAPABILITIES or item["type"] in STANDALONE_TYPES:
        raise ValueError(f"Unsupported plugin type in subscription: {item['type']!r}")
    if type(item["adult"]) is not bool:
        raise ValueError("Plugin entry adult flag must be boolean")
    if expected_adult is not None and item["adult"] is not expected_adult:
        raise ValueError(f"Plugin entry adult flag must match subscription group: {pid}")
    if not isinstance(item["version"], str) or not SEMVER_RE.fullmatch(item["version"]):
        raise ValueError("Plugin entry version must be x.y.z")

    manifest_ref = item["manifest"]
    if not isinstance(manifest_ref, str):
        raise ValueError(f"Unsafe or invalid plugin archive filename: {manifest_ref!r}")
    if allow_parent_prefix and SUBSCRIPTION_PLUGIN_REL_RE.fullmatch(manifest_ref):
        manifest_rel = manifest_ref[len("../plugins/"):]
    elif MANIFEST_FILE_RE.fullmatch(manifest_ref):
        manifest_rel = manifest_ref
    else:
        raise ValueError(f"Unsafe or invalid plugin archive filename: {manifest_ref!r}")

    bundle_path = plugins_dir / manifest_rel
    if not bundle_path.is_file() or bundle_path.is_symlink():
        raise ValueError(f"Referenced plugin bundle missing or is symlink: {manifest_ref}")
    bundle = read_json(bundle_path, limit=BUNDLE_MAX_BYTES)
    manifest = validate_bundle(bundle, expected_entry_meta=item)
    return manifest_rel, manifest


def validate_subscription(document, root, *, extra_referenced=None):
    root = Path(root).resolve()
    plugins_dir = root / PLUGINS_DIR
    if not isinstance(document, dict) or set(document) != {"name", "plugins"}:
        raise ValueError("Invalid plugin subscription envelope")
    if not isinstance(document["name"], str) or not document["name"].strip():
        raise ValueError("Plugin subscription name is required")
    entries = document["plugins"]
    if not isinstance(entries, list) or len(entries) > MAX_PLUGINS:
        raise ValueError(f"Plugin subscription plugins must be a list with at most {MAX_PLUGINS} entries")

    referenced_files = set()
    seen_ids = set()
    validated_manifests = []

    for item in entries:
        manifest_rel, manifest = validate_plugin_entry(item, plugins_dir)
        pid = manifest["id"]
        if pid in seen_ids:
            raise ValueError(f"Duplicate plugin id in subscription: {pid}")
        seen_ids.add(pid)
        if manifest_rel in referenced_files:
            raise ValueError(f"Duplicate plugin archive reference: {manifest_rel}")
        referenced_files.add(manifest_rel)
        validated_manifests.append(manifest)

    actual_files = set()
    for path in plugins_dir.rglob("*"):
        if path.is_symlink():
            raise ValueError(f"Symbolic links are not allowed under plugins/: {path.relative_to(root).as_posix()}")
        if path.is_file():
            actual_files.add(path.relative_to(plugins_dir).as_posix())
    expected_files = {"subscription.json"} | referenced_files | set(extra_referenced or ())
    if actual_files != expected_files:
        raise ValueError(
            f"Unexpected files under plugins/; missing={sorted(expected_files - actual_files)}, extra={sorted(actual_files - expected_files)}"
        )

    return validated_manifests


def check(root):
    root = Path(root).resolve()
    plugins_dir = root / PLUGINS_DIR
    extra_referenced = set()
    group_seen_ids = set()
    adult_group_ids = set()
    group_manifests = []
    subs_dir = root / "subscriptions"
    if subs_dir.is_dir():
        for sub_path in sorted(subs_dir.glob("*.json")):
            sub_doc = read_json(sub_path, limit=SUBSCRIPTION_MAX_BYTES)
            group_plugins = sub_doc.get("plugins") if isinstance(sub_doc, dict) else None
            if not isinstance(group_plugins, list):
                continue
            expected_adult = sub_path.stem == "unknown"
            for item in group_plugins:
                manifest_rel, manifest = validate_plugin_entry(
                    item,
                    plugins_dir,
                    allow_parent_prefix=True,
                    expected_adult=expected_adult,
                )
                pid = manifest["id"]
                if pid in group_seen_ids:
                    raise ValueError(f"Duplicate plugin id across subscriptions: {pid}")
                group_seen_ids.add(pid)
                if expected_adult:
                    adult_group_ids.add(pid)
                extra_referenced.add(manifest_rel)
                group_manifests.append(manifest)

    sub_path = root / SUBSCRIPTION_PATH
    if not sub_path.is_file() or sub_path.is_symlink():
        raise ValueError("Plugin subscription must be a regular repository file")
    document = read_json(sub_path, limit=SUBSCRIPTION_MAX_BYTES)
    manifests = validate_subscription(document, root, extra_referenced=extra_referenced)
    unique_manifests = []
    seen_unique = set()
    for manifest in manifests:
        pid = manifest["id"]
        if pid in adult_group_ids:
            raise ValueError(f"Duplicate plugin id across subscriptions: {pid}")
        if pid not in seen_unique:
            seen_unique.add(pid)
            unique_manifests.append(manifest)
    for manifest in group_manifests:
        pid = manifest["id"]
        if pid not in seen_unique:
            seen_unique.add(pid)
            unique_manifests.append(manifest)
    extensions = root / "extensions"
    if extensions.is_symlink() or (extensions.exists() and not extensions.is_dir()):
        raise ValueError("Expected a regular extension directory")
    if extensions.is_dir():
        for path in sorted(extensions.iterdir()):
            if path.is_symlink() or not path.is_file() or not MANIFEST_FILE_RE.fullmatch(path.name):
                raise ValueError(f"Invalid standalone plugin path: {path.name}")
            manifest = validate_bundle(read_json(path, limit=BUNDLE_MAX_BYTES))
            if manifest["type"] not in STANDALONE_TYPES or manifest["adult"]:
                raise ValueError(f"Unexpected standalone plugin type or rating: {path.name}")
            if manifest["id"] in seen_unique:
                raise ValueError(f"Duplicate standalone plugin ID: {manifest['id']}")
            seen_unique.add(manifest["id"])
            unique_manifests.append(manifest)
    return unique_manifests


if __name__ == "__main__":
    manifests = check(Path(__file__).resolve().parents[1])
    print(f"Plugin subscription passed: {len(manifests)} yc1 plugin(s) verified")
