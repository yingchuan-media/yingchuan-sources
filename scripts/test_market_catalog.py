import hashlib
import json
import shutil
import tempfile
import tomllib
import unittest
from pathlib import Path

from market_catalog import BASE, MARKET_RESOURCES, ROOT, catalog, market_resources, read_json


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
            self.assertEqual(row["author"], manifest["author"]["name"].strip())
            self.assertNotIn("contact", row)
            self.assertEqual(row["packageSha256"], hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(row["entryIntegrity"], manifest["integrity"]["files"][manifest["entry"]])
            self.assertEqual(bool(row["subscriptions"]), path.parent.name == "plugins")
            self.assertTrue({"files", "settings", "permissions", "cms"}.isdisjoint(row))

    def test_resources_are_metadata_only(self):
        doc = catalog(ROOT, "fixture")
        expected = tomllib.loads((ROOT / MARKET_RESOURCES).read_text(encoding="utf-8"))
        resources = doc["resources"]
        for key in ("featured", "recommended", "live", "vod"):
            self.assertEqual(resources[key], expected.get(key, []))
        visible = {r["id"] for r in doc["plugins"] if not r["adult"]}
        self.assertTrue(set(resources["featured"]) <= visible)
        for row in resources["recommended"]:
            self.assertIn(row["id"], visible)
            self.assertEqual(set(row), {"id", "name", "subtitle"})

    def test_reject_unsafe_or_ambiguous_resources(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            path = root / MARKET_RESOURCES
            path.parent.mkdir()
            plugins = {"visible": {"adult": False}, "restricted": {"adult": True}}
            def parse(contents):
                path.write_text(contents, encoding="utf-8")
                return market_resources(root, plugins)

            self.assertEqual(parse("")["live"], [])
            sample = 'name="Example"\ndescription="Channel"\nurl="https://example.org/list"\n'
            self.assertEqual(parse("[[live]]\n" + sample)["live"][0]["name"], "Example")
            web = parse("[[live]]\n" + sample + 'format="webview"')
            self.assertEqual(web["live"][0]["format"], "webview")
            for url in ("http://example.org/x", "https://127.0.0.1/test", "https://a.local/test",
                        "https://user@example.org/x", "https://example.org/x?key=1", "https://example.org/x#f"):
                with self.subTest(url=url), self.assertRaises(ValueError):
                    parse("[[vod]]\n" + sample.replace("https://example.org/list", url))
            extra = 'mirror="https://mirror.example/vod"\nstatus="https://status.example/health"'
            self.assertEqual(parse("[[vod]]\n" + sample + extra)["vod"][0]["mirror"], "https://mirror.example/vod")
            self.assertEqual(parse("[[live]]\n" + sample + extra)["live"][0]["mirror"], "https://mirror.example/vod")
            for contents in (
                "[[live]]\n" + sample + 'mirror="https://example.org/list"',
                "[[live]]\n" + sample + 'mirror="https://invalid.local/list"',
                "[[vod]]\n" + sample + 'mirror="https://example.org/list"',
                "[[vod]]\n" + sample + 'status="https://127.0.0.1/health"',
                "[[vod]]\n" + sample + 'mirror="https://example.org/r?k=1"',
                "[[live]]\n" + sample + "[[vod]]\n" + sample.replace("example.org/list", "EXAMPLE.org:443/list/"),
                "[[live]]\n" + sample + 'script="ignored"',
                "[[live]]\n" + sample + 'format="unknown"',
                "[[vod]]\n" + sample + 'format="webview"',
                'featured=["visible","visible"]',
                'featured=["restricted"]',
                'unexpected=[]',
                '[[recommended]]\nid="missing"\nname="Title"\nsubtitle="Description"',
                '[[recommended]]\nid="visible"\nname="Title"\nsubtitle="Description"\nurl="https://example.org"',
            ):
                with self.subTest(contents=contents), self.assertRaises(ValueError):
                    parse(contents)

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
