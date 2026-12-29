import copy
import json
import shutil
import tempfile
import unittest
from pathlib import Path

import check_plugins as plugins
import check_subscriptions as subscriptions


class PluginTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name) / "repo"
        shutil.copytree(subscriptions.ROOT / "plugins", self.root / "plugins")
        if (subscriptions.ROOT / "subscriptions").is_dir():
            shutil.copytree(subscriptions.ROOT / "subscriptions", self.root / "subscriptions")
        self.subscription = plugins.read_json(self.root / plugins.SUBSCRIPTION_PATH)
        self.bundle_name = self.subscription["plugins"][0]["manifest"]
        self.bundle = plugins.read_json(self.root / plugins.PLUGINS_DIR / self.bundle_name)

    def _write_state(self):
        (self.root / plugins.SUBSCRIPTION_PATH).write_text(
            json.dumps(self.subscription, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
            newline="\n",
        )
        (self.root / plugins.PLUGINS_DIR / self.bundle_name).write_text(
            json.dumps(self.bundle, ensure_ascii=False, separators=(",", ":")) + "\n",
            encoding="utf-8",
            newline="\n",
        )

    def test_current_repository_plugins_pass(self):
        manifests = plugins.check(subscriptions.ROOT)
        self.assertGreaterEqual(len(manifests), 8)
        ids = [m["id"] for m in manifests]
        for expected in (
            "com.yingchuan.video.bilibili",
            "com.yingchuan.video.av01",
            "com.yingchuan.video.javgg",
            "com.yingchuan.cloud.quark",
            "com.yingchuan.cloud.uc",
            "com.yingchuan.cloud.baidu",
            "com.yingchuan.cloud.aliyun",
            "com.yingchuan.cloud.115",
        ):
            self.assertIn(expected, ids)

    def test_cloud_protocol_and_drive_capabilities(self):
        drives = [p for p in self.subscription["plugins"] if p["id"].startswith("com.yingchuan.cloud.")]
        self.assertTrue(drives)
        for entry in drives:
            with self.subTest(plugin=entry["id"]):
                bundle = plugins.read_json(self.root / "plugins" / entry["manifest"])
                manifest = plugins.validate_bundle(bundle, expected_entry_meta=entry)
                self.assertEqual(manifest["type"], "cloud")
                for required in ("detail", "play"):
                    invalid = copy.deepcopy(bundle)
                    invalid["manifest"]["capabilities"].remove(required)
                    with self.assertRaisesRegex(ValueError, f"requires capability: {required}"):
                        plugins.validate_bundle(invalid)
                # An old bundle remains valid on its own, never under a cloud offer.
                if "cloud.oauth2" in manifest.get("requiredCapabilities", {}):
                    incompatible = copy.deepcopy(bundle)
                    incompatible["manifest"]["minAppVersion"] = "1.6.51"
                    with self.assertRaisesRegex(ValueError, "minAppVersion"):
                        plugins.validate_bundle(incompatible)
                    manifest["type"] = "video"
                    with self.assertRaisesRegex(ValueError, "cloud.oauth2"):
                        plugins.validate_bundle(bundle)
                    del manifest["requiredCapabilities"]["cloud.oauth2"]
                manifest["type"] = "video"
                plugins.validate_bundle(bundle)
                with self.assertRaisesRegex(ValueError, "type"):
                    plugins.validate_bundle(bundle, expected_entry_meta=entry)

    def test_cloud_contract_and_non_default_entry(self):
        bundle = plugins.read_json(self.root / "plugins" / "cloud-quark.ycplugin")
        m = bundle["manifest"]
        self.assertEqual("cloud", m["type"])
        old = m["entry"]
        m["entry"] = "drive.js"
        bundle["files"]["drive.js"] = bundle["files"].pop(old)
        integrity = m["integrity"]["files"]
        integrity["drive.js"] = integrity.pop(old)
        plugins.validate_bundle(bundle)
        for cap in ("detail", "play"):
            broken = copy.deepcopy(bundle)
            broken["manifest"]["capabilities"].remove(cap)
            with self.assertRaisesRegex(ValueError, "requires capability"):
                plugins.validate_bundle(broken)
        m["minAppVersion"] = "1.6.50"
        with self.assertRaisesRegex(ValueError, "minAppVersion"):
            plugins.validate_bundle(bundle)

    def test_versioned_capabilities_and_legacy_manifest(self):
        manifest = self.bundle["manifest"]
        manifest.pop("requiredCapabilities", None)
        plugins.validate_bundle(self.bundle)
        for feature, (version, exports) in plugins.VIDEO_FEATURES.items():
            with self.subTest(feature=feature):
                manifest["type"] = "cloud" if feature == "cloud.oauth2" else "video"
                manifest["minAppVersion"] = "1.6.52"
                manifest["requiredCapabilities"] = {feature: version}
                manifest["capabilities"] = sorted({"detail", "play"} | exports)
                plugins.validate_bundle(self.bundle)
                for missing in exports - {"play"}:
                    manifest["capabilities"] = sorted(({"detail", "play"} | exports) - {missing})
                    message = "requires capability: detail" if missing == "detail" else "missing exports"
                    with self.assertRaisesRegex(ValueError, message):
                        plugins.validate_bundle(self.bundle)
        for value in [None, [], {"unknown": 1}, *({"video.comments": v} for v in (True, 0, -1, 2, 1.0, "1"))]:
            with self.subTest(value=value):
                manifest["requiredCapabilities"] = value
                with self.assertRaisesRegex(ValueError, "requiredCapabilities"):
                    plugins.validate_bundle(self.bundle)

    def test_tampered_script_fails_integrity_check(self):
        self.bundle["files"]["main.js"] += "\n// tampered"
        self._write_state()
        with self.assertRaisesRegex(ValueError, "integrity"):
            plugins.check(self.root)

    def test_cookie_share_from_outside_http_whitelist_is_rejected(self):
        bundle = copy.deepcopy(self.bundle)
        bundle["manifest"]["permissions"]["cookieShare"][0]["from"] = "*.bilibili.com"
        with self.assertRaisesRegex(ValueError, "cookieShare\\.from"):
            plugins.validate_bundle(bundle)

    def test_subscription_and_bundle_metadata_mismatch_is_rejected(self):
        for field, value in (("version", "9.9.9"), ("id", "com.yingchuan.video.other")):
            with self.subTest(field=field):
                self.subscription = plugins.read_json(self.root / plugins.SUBSCRIPTION_PATH)
                self.subscription["plugins"][0][field] = value
                self._write_state()
                with self.assertRaisesRegex(ValueError, "mismatch"):
                    plugins.check(self.root)

    def test_path_traversal_and_orphan_bundle_are_rejected(self):
        self.subscription["plugins"][0]["manifest"] = "../x.ycplugin"
        self._write_state()
        with self.assertRaisesRegex(ValueError, "Unsafe or invalid plugin archive filename"):
            plugins.check(self.root)

        self.subscription = plugins.read_json(subscriptions.ROOT / plugins.SUBSCRIPTION_PATH)
        self._write_state()
        (self.root / plugins.PLUGINS_DIR / "orphan.ycplugin").write_text("{}", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Unexpected files under plugins"):
            plugins.check(self.root)

    def test_missing_capabilities_and_unsafe_urls_are_rejected(self):
        bad_caps = copy.deepcopy(self.bundle)
        bad_caps["manifest"]["capabilities"] = ["home", "detail"]
        with self.assertRaisesRegex(ValueError, "requires capability"):
            plugins.validate_bundle(bad_caps)

        bad_update = copy.deepcopy(self.bundle)
        bad_update["manifest"]["update"]["url"] = "http://example.com/plugin.ycplugin"
        with self.assertRaisesRegex(ValueError, "HTTPS"):
            plugins.validate_bundle(bad_update)

        for url in ("https://127.0.0.1/login", "https://localhost/login", "http://www.bilibili.com/login"):
            with self.subTest(loginUrl=url):
                bad_login = copy.deepcopy(self.bundle)
                bad_login["manifest"]["loginUrl"] = url
                with self.assertRaises(ValueError):
                    plugins.validate_bundle(bad_login)

    def test_shared_regular_plugin_and_duplicate_group_plugin_rules(self):
        manifests = plugins.check(self.root)
        self.assertEqual(len(manifests), len({m["id"] for m in manifests}))

        novel_path = self.root / "subscriptions" / "novel.json"
        comic_path = self.root / "subscriptions" / "comic.json"
        novel_doc = plugins.read_json(novel_path)
        comic_doc = plugins.read_json(comic_path)
        comic_doc["plugins"].append(copy.deepcopy(novel_doc["plugins"][0]))
        comic_path.write_text(json.dumps(comic_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Duplicate plugin id across subscriptions"):
            plugins.check(self.root)


if __name__ == "__main__":
    unittest.main()
