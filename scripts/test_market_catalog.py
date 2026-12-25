import hashlib
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from market_catalog import BASE, ROOT, catalog, read_json


class MarketCatalogTests(unittest.TestCase):
    def test_complete_deterministic_resource(self):
        data = catalog(ROOT, "fixture")
        self.assertEqual(data, catalog(ROOT, "fixture"))
        rows = data["plugins"]
        ids = [row["id"] for row in rows]
        self.assertEqual(ids, sorted(set(ids)))
        by_url = {row["manifest"]: row for row in rows}
        files = [p for d in ("plugins", "extensions") for p in (ROOT / d).glob("*.ycplugin")]
        self.assertEqual(len(files), len(rows))
        for path in files:
            row = by_url[BASE + path.relative_to(ROOT).as_posix()]
            manifest = read_json(path)["manifest"]
            for key in ("id", "type", "version", "adult", "minAppVersion"):
                self.assertEqual(row[key], manifest[key])
            self.assertEqual(row["packageSha256"], hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(row["entryIntegrity"], manifest["integrity"]["files"][manifest["entry"]])
            self.assertEqual(bool(row["subscriptions"]), path.parent.name == "plugins")
            self.assertTrue({"files", "settings", "permissions", "cms"}.isdisjoint(row))

    def test_reject_invalid_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            for directory in ("plugins", "extensions", "subscriptions", "archive", "builtins"):
                shutil.copytree(ROOT / directory, root / directory)
            catalog(root, "fixture")

            def reject(path, change, error):
                original = path.read_bytes()
                doc = read_json(path)
                change(doc)
                path.write_text(json.dumps(doc, ensure_ascii=False), encoding="utf-8")
                try:
                    with self.assertRaisesRegex(ValueError, error):
                        catalog(root, "fixture")
                finally:
                    path.write_bytes(original)

            film = root / "subscriptions/film-tv.json"
            reject(film, lambda d: d["plugins"][0].update(adult=True), "adult")
            reject(film, lambda d: d["plugins"][0].update(type="tool"), "type")
            # A bare filename passes the old local lookup but resolves under subscriptions/ online.
            name = Path(read_json(film)["plugins"][0]["manifest"]).name
            reject(film, lambda d: d["plugins"][0].update(manifest=name), "Wrong package path")
            ext = next((root / "extensions").glob("*.ycplugin"))
            pid = read_json(film)["plugins"][0]["id"]
            reject(ext, lambda d: d["manifest"].update(id=pid), "Duplicate standalone")
            reject(ext, lambda d: d["manifest"]["update"].update(url=BASE + "plugins/" + name),
                   "Unexpected update URL")
            reject(ext, lambda d: d["files"].update({d["manifest"]["entry"]: "changed"}),
                   "integrity mismatch")
