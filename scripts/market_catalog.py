"""Build the official market metadata from the verified v2 repository."""
import argparse
import hashlib
import json
import re
import subprocess
import tomllib
from pathlib import Path
from urllib.parse import urljoin

import check_plugins
import check_subscriptions
from check_subscriptions import ROOT, read_json

BASE = "https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/"
FIELDS = ("id", "name", "type", "version", "adult", "description", "minAppVersion",
          "capabilities", "requiredCapabilities", "toolApiVersion", "entry")


MARKET_RESOURCES = "builtins/market.toml"
INPUTS = ("plugins", "extensions", "subscriptions", MARKET_RESOURCES)


def market_resources(root, plugins):
    """Only data, never scripts, plugin URLs or copies of package manifests."""
    path = root / MARKET_RESOURCES
    if path.parent.is_symlink() or path.is_symlink() or not path.is_file() or path.stat().st_size > 256 * 1024:
        raise ValueError(f"Invalid market input: {MARKET_RESOURCES}")
    data = tomllib.loads(path.read_text(encoding="utf-8"))
    groups = ("featured", "recommended", "live", "vod")
    if data.keys() - set(groups):
        raise ValueError("Unknown market resource group")

    def text(value, limit=160):
        return (isinstance(value, str) and value and value.strip() == value and len(value) <= limit
                and value.isprintable())

    def fields(row, expected):
        return (isinstance(row, dict) and row.keys() == set(expected)
                and all(text(row[key], 2048 if key in ("url", "mirror", "status") else 160) for key in expected))

    seen_urls = set()
    for group in groups:
        rows = data.setdefault(group, [])
        if not isinstance(rows, list) or len(rows) > 256:
            raise ValueError(f"Invalid market list: {group}")
        seen_ids = set()
        for row in rows:
            if group in ("live", "vod"):
                expected = ("name", "description", "url")
                if group == "live" and isinstance(row, dict) and row.get("format") == "webview":
                    expected += ("format",)
                if isinstance(row, dict):
                    if group == "vod" and "mirror" in row:
                        expected += ("mirror",)
                    if "status" in row:
                        expected += ("status",)
                if not fields(row, expected):
                    raise ValueError(f"Invalid public {group} source")
                for key in ("url", "mirror", "status"):
                    if key not in row:
                        continue
                    url = row[key]
                    parsed = check_subscriptions.public_url(url)
                    if (parsed.scheme != "https" or parsed.port not in (443, None)
                            or not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,}", parsed.hostname)
                            or parsed.query or "?" in url or "#" in url):
                        raise ValueError("Expected public HTTPS URL without parameters")
                    identity = (parsed.hostname, parsed.path.rstrip("/"))
                    if identity in seen_urls:
                        raise ValueError("Duplicate public source URL")
                    seen_urls.add(identity)
                continue
            if group == "recommended" and not fields(row, ("id", "name", "subtitle")):
                raise ValueError("Invalid recommendation")
            pid = row["id"] if group == "recommended" else row
            if not text(pid) or pid not in plugins or plugins[pid]["adult"] or pid in seen_ids:
                raise ValueError(f"Unknown, restricted or duplicate {group} plugin: {pid}")
            seen_ids.add(pid)
    return data


def catalog(root, revision):
    # Existing checks cover file containment, strict JSON, manifest, script integrity,
    # subscription membership, ratings, duplicates within groups and CMS separation.
    check_subscriptions.check(root)
    by_id = {}
    for directory in ("plugins", "extensions"):
        folder = root / directory
        if folder.is_symlink() or not folder.is_dir():
            raise ValueError(f"Invalid directory: {directory}")
        for path in sorted(folder.glob("*.ycplugin")):
            manifest = read_json(path)["manifest"]
            pid = manifest["id"]
            if pid in by_id:
                raise ValueError(f"Multiple package files for {pid}")
            url = BASE + path.relative_to(root).as_posix()
            if manifest.get("update", {}).get("url") != url:
                raise ValueError(f"Unexpected update URL for {path.name}")
            author = manifest["author"]["name"].strip()
            if not author or len(author) > 160 or not author.isprintable():
                raise ValueError(f"Invalid author for {path.name}")
            row = {key: manifest[key] for key in FIELDS if key in manifest}
            row.update(
                manifest=url, author=author, source=directory, subscriptions=[],
                entryIntegrity=manifest["integrity"]["files"][manifest["entry"]],
                packageSha256=hashlib.sha256(path.read_bytes()).hexdigest(),
            )
            by_id[pid] = row

    if not by_id:
        raise ValueError("Refusing to publish an empty market")

    paths = [check_plugins.SUBSCRIPTION_PATH]
    paths.extend(f"subscriptions/{group}.json" for group in check_subscriptions.GROUPS)
    for relative in paths:
        doc = read_json(root / relative)
        if len(doc["plugins"]) + len(doc.get("cms", [])) > 256:
            raise ValueError(f"Too many entries: {relative}")
        for item in doc["plugins"]:
            row = by_id[item["id"]]
            if row["source"] != "plugins" or urljoin(BASE + relative, item["manifest"]) != row["manifest"]:
                raise ValueError(f"Wrong package path in {relative}: {item['id']}")
            if relative == check_plugins.SUBSCRIPTION_PATH and row["adult"]:
                raise ValueError(f"Restricted plugin in recommendations: {item['id']}")
            if relative == "subscriptions/film-tv.json" and row["type"] not in ("video", "live"):
                raise ValueError(f"Unexpected film type: {item['id']}")
            if relative == "subscriptions/short-drama.json" and row["type"] != "shortdrama":
                raise ValueError(f"Unexpected drama type: {item['id']}")
            row["subscriptions"].append(BASE + relative)
    return {"schema": 1, "sourceCommit": revision, "plugins": [by_id[k] for k in sorted(by_id)],
            "resources": market_resources(root, by_id)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--output", type=Path, help="Write market metadata outside the source repository")
    mode.add_argument("--check", type=Path, help="Compare an existing app resource byte for byte")
    args = parser.parse_args()
    if subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all", "--ignored",
                                "--", *INPUTS], cwd=ROOT):
        parser.error("Commit package, subscription and resource changes before exporting")
    revision = subprocess.check_output(["git", "log", "-1", "--format=%H", "--", *INPUTS],
                                       cwd=ROOT, text=True).strip()
    data = catalog(ROOT, revision)
    encoded = (json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
    if args.check:
        if args.check.read_bytes() != encoded:
            parser.error(f"Catalog differs from {revision}: {args.check}")
    else:
        if ROOT in args.output.resolve().parents or args.output.is_symlink():
            parser.error("Choose a regular output path outside this repository")
        args.output.write_bytes(encoded)
    rows = data["plugins"]
    counts = ", ".join(f"{len(v)} {k}" for k, v in data["resources"].items())
    print(f"{revision}: {len(rows)} plugins, {sum(not r['adult'] for r in rows)} unrestricted, {counts}")


if __name__ == "__main__":
    main()
