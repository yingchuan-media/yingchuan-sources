import argparse
import datetime
import ipaddress
import json
import re
import unicodedata
from collections import defaultdict
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit


ROOT = Path(__file__).resolve().parents[1]
HEALTH_ARCHIVE = "archive/unavailable.json"
UNAVAILABLE_PREFIX = "【不可用】"
LEGACY_UNAVAILABLE_PREFIX = "不可用 "
ARCHIVE_DAYS = 7
SCHEDULE_TZ = datetime.timezone(datetime.timedelta(hours=8))
GROUPS = {
    "film-tv": "影视",
    "short-drama": "短剧",
    "novel": "小说",
    "music": "音乐",
    "comic": "漫画",
    "unknown": "未知",
}
TYPED_PLUGIN_GROUPS = {
    "novel": "novel",
    "music": "music",
    "comic": "comic",
}
NAME_BLOCKS = re.compile(r"\[[^\[\]]*\]|［[^［］]*］|【[^【】]*】|\([^()]*\)|（[^（）]*）")
NAME_LATENCY = re.compile(
    r"(?:测速|延迟|耗时|响应(?:时间)?)?\s*[:：]?\s*"
    r"(?<![A-Za-z0-9])\d+(?:\.\d+)?\s*(?:毫秒(?:钟)?|msec|ms)(?![A-Za-z])",
    re.IGNORECASE,
)


def clean_source_name(value):
    value = unicodedata.normalize("NFC", value).replace("🔞", " ")
    value = NAME_BLOCKS.sub(lambda match: " " if NAME_LATENCY.search(match[0]) else match[0], value)
    value = NAME_LATENCY.sub(" ", value)
    plain = []
    for character in value:
        codepoint = ord(character)
        if (unicodedata.category(character) == "Cf" or character == "\u20e3"
                or 0xFE00 <= codepoint <= 0xFE0F or 0xE0100 <= codepoint <= 0xE01EF):
            continue
        plain.append(character if unicodedata.category(character)[0] in {"L", "N", "M"} else " ")
    return " ".join("".join(plain).split()).removeprefix("成人 ")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def read_json(path, limit=2 * 1024 * 1024):
    body = path.read_bytes()
    if len(body) > limit:
        raise ValueError(f"JSON document exceeds size limit: {path.name}")
    return json.loads(body.decode("utf-8-sig"), object_pairs_hook=unique_object)


def public_url(value):
    if not isinstance(value, str) or not value or re.search(r"[\s\\\x00-\x1f\x7f]", value):
        raise ValueError("Invalid public source URL")
    parsed = urlsplit(value)
    if (parsed.scheme not in {"http", "https"} or not parsed.hostname
            or parsed.username is not None or parsed.password is not None or parsed.fragment):
        raise ValueError("Invalid public source URL")
    if parsed.port is not None and not 1 <= parsed.port <= 65535:
        raise ValueError("Invalid source URL port")
    if parsed.netloc.endswith(":"):
        raise ValueError("Invalid source URL port")
    hostname = parsed.hostname.lower().rstrip(".")
    if (hostname in {"localhost", "localhost.localdomain"}
            or hostname.endswith((".localhost", ".local", ".localdomain"))):
        raise ValueError("Source URL points to a local hostname")
    try:
        address = ipaddress.ip_address(hostname)
    except ValueError:
        address = None
    if address is not None and not address.is_global:
        raise ValueError("Source URL points to a non-public address")
    return parsed


def base_source_name(name):
    for prefix in (UNAVAILABLE_PREFIX, LEGACY_UNAVAILABLE_PREFIX):
        if name.startswith(prefix):
            return name[len(prefix):]
    return name


def source_identity(site, group=None, require_key=True):
    required = {"key", "name", "api", "adult"} if require_key else {"name", "api", "adult"}
    optional = {"detail"}
    if (not isinstance(site, dict)
            or not required <= set(site)
            or set(site) - (required | optional)):
        raise ValueError("Invalid source schema")
    if require_key:
        key = site.get("key")
        if not isinstance(key, str) or not key or re.search(r"[\s\x00-\x1f\x7f]", key):
            raise ValueError("Invalid stable source key")
    if not isinstance(site.get("name"), str) or not site["name"].strip():
        raise ValueError("Source name is required")
    name = base_source_name(site["name"])
    if not name or name == LEGACY_UNAVAILABLE_PREFIX.strip() or name != base_source_name(name) or name != clean_source_name(name):
        raise ValueError("Source name must use plain words and numbers without decoration or latency")
    if type(site.get("adult")) is not bool:
        raise ValueError("Source adult flag must be boolean")
    if group is not None and site["adult"] != (group == "unknown"):
        raise ValueError("Source adult flag must match subscription group")
    parsed = public_url(site.get("api"))
    detail = site.get("detail", "")
    if not isinstance(detail, str):
        raise ValueError("Detail endpoint must be a string")
    if detail:
        public_url(detail)
    hostname = parsed.hostname.lower().rstrip(".")
    authority = f"[{hostname}]" if ":" in hostname else hostname
    if parsed.port is not None and parsed.port != {"http": 80, "https": 443}[parsed.scheme]:
        authority += f":{parsed.port}"
    query = defaultdict(list)
    for key, value in parse_qsl(parsed.query, keep_blank_values=True):
        query[key].append(value)
    if query.get("ac", [None])[0] == "list":
        query.pop("ac")
    encoded_query = urlencode([(key, value) for key in sorted(query) for value in query[key]])
    address = urlunsplit((parsed.scheme, authority, parsed.path.rstrip("/"), encoded_query, ""))
    return "api", address, detail


def parse_date(value):
    date = datetime.date.fromisoformat(value)
    if date.isoformat() != value:
        raise ValueError("Invalid health archive date")
    return date


def parse_time(value):
    timestamp = datetime.datetime.fromisoformat(value)
    if timestamp.utcoffset() is None:
        raise ValueError("Missing health check time zone")
    return timestamp


def read_archive(root):
    path = root / HEALTH_ARCHIVE
    if path.is_symlink():
        raise ValueError("Health archive must be a regular repository file")
    state = read_json(path, 16 * 1024 * 1024)
    if (not isinstance(state, dict) or set(state) != {"last_checked_at", "pending", "archived"}
            or not isinstance(state["pending"], dict) or not isinstance(state["archived"], list)):
        raise ValueError("Invalid health archive envelope")
    last_check = state["last_checked_at"]
    if last_check is not None:
        last_day = parse_time(last_check).astimezone(SCHEDULE_TZ).date()
    elif state["pending"] or state["archived"]:
        raise ValueError("Missing health archive check time")
    for entry in state["pending"].values():
        if (not isinstance(entry, dict) or set(entry) != {"fingerprint", "first_failed", "last_failed"}
                or not isinstance(entry["fingerprint"], str)
                or not re.fullmatch(r"[0-9a-f]{64}", entry["fingerprint"])):
            raise ValueError("Invalid pending health record")
        first, last = parse_date(entry["first_failed"]), parse_date(entry["last_failed"])
        if last != last_day or not 0 <= (last - first).days < ARCHIVE_DAYS - 1:
            raise ValueError("Invalid pending failure period")
    for entry in state["archived"]:
        if (not isinstance(entry, dict)
                or set(entry) != {"group", "key", "site", "first_failed", "last_failed"}
                or not isinstance(entry["group"], str) or entry["group"] not in GROUPS
                or not isinstance(entry["key"], str) or not entry["key"]):
            raise ValueError("Invalid archived health record")
        first, last = parse_date(entry["first_failed"]), parse_date(entry["last_failed"])
        if last > last_day or (last - first).days != ARCHIVE_DAYS - 1:
            raise ValueError("Invalid archived failure period")
        source_identity(entry["site"], group=entry["group"], require_key=False)
    return state


def check(root=ROOT):
    root = Path(root).resolve()
    expected = {f"subscriptions/{group}.json" for group in GROUPS}
    actual = {
        path.relative_to(root).as_posix()
        for path in root.rglob("*")
        if path.is_file() and path.suffix.lower() == ".json"
        and ".git" not in path.relative_to(root).parts
    }
    from check_builtins import CATALOG_PATH, check as check_builtins
    from check_plugins import (
        SUBSCRIPTION_PATH as PLUGIN_SUBSCRIPTION_PATH,
        check as check_plugins,
        validate_plugin_entry,
    )
    allowed = expected | {HEALTH_ARCHIVE, CATALOG_PATH, PLUGIN_SUBSCRIPTION_PATH}
    if actual != allowed:
        raise ValueError(f"Expected configured subscriptions, builtin configuration, plugin subscription and {HEALTH_ARCHIVE}; missing={sorted(allowed - actual)}, extra={sorted(actual - allowed)}")
    check_builtins(root)
    check_plugins(root)
    read_archive(root)
    keys, identities, plugin_ids, summary = set(), set(), set(), {}
    native_sources = 0
    total_group_plugins = 0
    names = defaultdict(list)
    for group, name in GROUPS.items():
        path = root / "subscriptions" / f"{group}.json"
        if path.is_symlink():
            raise ValueError("Subscription must be a regular repository file")
        document = read_json(path)
        if (not isinstance(document, dict) or set(document) != {"name", "plugins", "cms"}
                or not isinstance(document["name"], str) or not document["name"].strip()
                or not isinstance(document["plugins"], list)
                or not isinstance(document["cms"], list)):
            raise ValueError("Invalid subscription envelope")
        group_plugins = document["plugins"]
        expected_plugin_type = TYPED_PLUGIN_GROUPS.get(group)
        for entry in group_plugins:
            _, manifest = validate_plugin_entry(
                entry,
                root / "plugins",
                allow_parent_prefix=True,
                expected_adult=(group == "unknown"),
            )
            if expected_plugin_type and manifest["type"] != expected_plugin_type:
                raise ValueError(f"Plugin type must match subscription group {group}: {manifest['id']}")
            pid = manifest["id"]
            if pid in plugin_ids:
                raise ValueError(f"Duplicate plugin across subscriptions: {pid}")
            plugin_ids.add(pid)
            total_group_plugins += 1
        sites = document["cms"]
        if len(sites) > 256:
            raise ValueError(f"Subscription exceeds 256 source entries: {group}")
        for site in sites:
            identity = source_identity(site, group=group, require_key=True)
            key = site["key"]
            if key in keys or identity in identities:
                raise ValueError(f"Duplicate source across subscriptions: {key}")
            keys.add(key)
            identities.add(identity)
            names[base_source_name(site["name"])].append(f"{group}:{key}")
        summary[name] = {"sources": len(sites), "plugins": len(group_plugins), "disabled": 0}
    return {"status": "PASSED", "files": len(expected), "sources": len(keys), "plugins": total_group_plugins,
            "native_sources": native_sources, "groups": summary,
            "duplicate_names": {name: entries for name, entries in names.items() if len(entries) > 1}}


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--github-output", type=Path)
    options = parser.parse_args()
    result = check()
    if options.github_output:
        with options.github_output.open("a", encoding="utf-8") as output:
            output.write(f"native={'true' if result['native_sources'] else 'false'}\nsources={result['sources']}\nnative_sources={result['native_sources']}\n")
    print(json.dumps(result, ensure_ascii=False))
