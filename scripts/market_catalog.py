"""Build the official market metadata from the verified v2 repository."""
import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from urllib.parse import urljoin

import check_plugins
import check_subscriptions
from check_subscriptions import ROOT, read_json

BASE = "https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/"
FIELDS = ("id", "name", "type", "version", "adult", "description", "minAppVersion",
          "capabilities", "requiredCapabilities", "toolApiVersion", "entry")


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
            row = {key: manifest[key] for key in FIELDS if key in manifest}
            row.update(
                manifest=url, source=directory, subscriptions=[],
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
    return {"schema": 1, "sourceCommit": revision, "plugins": [by_id[k] for k in sorted(by_id)]}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--output", type=Path, help="Write market metadata outside the source repository")
    mode.add_argument("--check", type=Path, help="Compare an existing app resource byte for byte")
    args = parser.parse_args()
    if subprocess.check_output(["git", "status", "--porcelain", "--untracked-files=all", "--ignored",
                                "--", "plugins", "extensions", "subscriptions"], cwd=ROOT):
        parser.error("Commit package and subscription changes before exporting")
    revision = subprocess.check_output(["git", "log", "-1", "--format=%H", "--",
                                        "plugins", "extensions", "subscriptions"], cwd=ROOT, text=True).strip()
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
    print(f"{revision}: {len(rows)} plugins, {sum(not r['adult'] for r in rows)} unrestricted")


if __name__ == "__main__":
    main()
