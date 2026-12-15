import json
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import check_subscriptions as checks


class SubscriptionTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        (self.root / "subscriptions").mkdir()
        archive = self.root / checks.HEALTH_ARCHIVE
        archive.parent.mkdir()
        archive.write_text('{"last_checked_at":null,"pending":{},"archived":[]}', encoding="utf-8")
        builtin = self.root / 'builtins/native-v1.json'
        builtin.parent.mkdir()
        builtin.write_bytes((checks.ROOT / 'builtins/native-v1.json').read_bytes())
        plugins_dir = self.root / "plugins"
        plugins_dir.mkdir()
        sub_doc = checks.read_json(checks.ROOT / "plugins/subscription.json")
        (plugins_dir / "subscription.json").write_bytes((checks.ROOT / "plugins/subscription.json").read_bytes())
        for entry in sub_doc.get("plugins", []):
            manifest_rel = entry["manifest"]
            (plugins_dir / manifest_rel).write_bytes((checks.ROOT / "plugins" / manifest_rel).read_bytes())
        self.groups = dict(checks.GROUPS)
        self.documents = {
            group: {
                "name": f"映川 · {name}",
                "plugins": [],
                "cms": [
                    {
                        "key": group,
                        "name": name,
                        "api": f"https://{group}.example.test/vod",
                        "adult": group == "unknown",
                    }
                ],
            }
            for group, name in self.groups.items()
        }

    def validate(self):
        for group, document in self.documents.items():
            (self.root / "subscriptions" / f"{group}.json").write_text(json.dumps(document), encoding="utf-8")
        with patch.object(checks, "GROUPS", self.groups):
            return checks.check(self.root)

    def sample(self):
        return self.documents["film-tv"]["cms"][0]

    def test_current_group_subscriptions_pass(self):
        self.assertEqual(self.validate()["sources"], len(self.groups))

    def test_missing_group_is_rejected(self):
        self.validate()
        (self.root / "subscriptions/unknown.json").unlink()
        with patch.object(checks, "GROUPS", self.groups), self.assertRaisesRegex(ValueError, "missing"):
            checks.check(self.root)

    def test_extra_json_anywhere_is_rejected(self):
        for relative in ("404.json", "config.json", "subscriptions/index.json", "archive/old.json", "audits/old.JSON"):
            with self.subTest(relative=relative):
                path = self.root / relative
                path.parent.mkdir(exist_ok=True)
                path.write_text("{}", encoding="utf-8")
                with self.assertRaisesRegex(ValueError, "extra"):
                    self.validate()
                path.unlink()

    def test_health_archive_is_required_and_validated(self):
        path = self.root / checks.HEALTH_ARCHIVE
        path.unlink()
        with self.assertRaisesRegex(ValueError, "missing"):
            self.validate()
        path.write_text('{"last_checked_at":null,"pending":{"key":{}},"archived":[]}', encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "Missing health archive check time"):
            self.validate()

    def test_inventory_additions_and_removals_update_counts(self):
        self.documents["film-tv"]["cms"].append({"key": "additional", "name": "Extra", "api": "https://other.example.test/vod", "adult": False})
        self.assertEqual(self.validate()["sources"], len(self.groups) + 1)
        self.documents["comic"]["cms"].clear()
        self.assertEqual(self.validate()["groups"]["漫画"]["sources"], 0)

    def test_duplicate_stable_key_is_rejected(self):
        self.documents["unknown"]["cms"] = [{"key": "film-tv", "name": "Other", "api": "https://different.example.test/vod", "adult": True}]
        with self.assertRaisesRegex(ValueError, "Duplicate source"):
            self.validate()

    def test_equivalent_api_identity_is_rejected(self):
        self.documents["unknown"]["cms"][0]["api"] = "https://FILM-TV.example.test:443/vod/?ac=list"
        with self.assertRaisesRegex(ValueError, "Duplicate source"):
            self.validate()

    def test_protocol_query_detail_and_encoded_path_remain_distinct(self):
        base = {"key": "synthetic", "name": "Synthetic", "api": "https://catalog.example.test/vod%2Fdetail?ac=list", "adult": False}
        for changes in (
            {"api": "http://catalog.example.test/vod%2Fdetail?ac=list"},
            {"api": "https://catalog.example.test/vod/detail?ac=list"},
            {"api": "https://catalog.example.test/vod%2Fdetail?from=other"},
            {"detail": "https://detail.example.test/vod"},
        ):
            with self.subTest(changes=changes):
                self.assertNotEqual(checks.source_identity(base), checks.source_identity(base | changes))

    def test_duplicate_json_keys_are_rejected(self):
        self.validate()
        (self.root / "subscriptions/film-tv.json").write_text('{"name":"dup","name":"dup","plugins":[],"cms":[]}', encoding="utf-8")
        with patch.object(checks, "GROUPS", self.groups), self.assertRaisesRegex(ValueError, "Duplicate JSON key"):
            checks.check(self.root)

    def test_envelope_requires_exact_keys_and_types(self):
        for value in ([], {"name": "", "plugins": [], "cms": []}, {"name": "x", "plugins": "bad", "cms": []},
                      {"name": "x", "plugins": [], "cms": {}}, {"name": "x", "plugins": [], "cms": [], "extra": 1},
                      {"cache_time": 7200, "api_site": {}}):
            with self.subTest(value=value):
                previous = self.documents["film-tv"]
                self.documents["film-tv"] = value
                with self.assertRaisesRegex(ValueError, "envelope"):
                    self.validate()
                self.documents["film-tv"] = previous

    def test_invalid_source_schema_is_rejected(self):
        for value in ([], {"key": "k", "api": "https://catalog.example.test/vod", "adult": False},
                      {"key": "k", "name": "Synthetic", "api": "https://catalog.example.test/vod"},
                      {"key": "k", "name": "Synthetic", "api": "https://catalog.example.test/vod", "adult": False, "script": "x"}):
            with self.subTest(value=value):
                self.documents["film-tv"]["cms"][0] = value
                with self.assertRaises(ValueError):
                    self.validate()

    def test_invalid_public_api_and_detail_endpoints_are_rejected(self):
        addresses = [
            "http://localhost/vod", "http://LOCALHOST./vod", "http://a.localhost/vod",
            "https://127.0.0.1/vod", "http://10.0.0.1/vod", "http://[::1]/vod",
            "https://user:secret@public.example.test/vod", "ftp://catalog.example.test/vod",
            "https://catalog.example.test/vod#fragment", "https://catalog.example.test:/vod",
            "https://catalog.example.test:0/vod", "https://catalog.example.test:65536/vod",
            "https://catalog.example.test/has space", "https://catalog.example.test/vod\\other",
        ]
        for field in ("api", "detail"):
            for address in addresses:
                with self.subTest(field=field, address=address):
                    site = {"key": "synthetic", "name": "Synthetic", "api": "https://catalog.example.test/vod", "adult": False, field: address}
                    with self.assertRaises(ValueError):
                        checks.source_identity(site)

    def test_legacy_adapter_native_and_disabled_fields_are_rejected(self):
        for field, value in (("disabled", False), ("adapter", "cinejoy"), ("native", {"version": 1})):
            with self.subTest(field=field):
                self.sample()[field] = value
                with self.assertRaisesRegex(ValueError, "schema"):
                    self.validate()
                self.sample().pop(field)

    def test_adult_flag_must_be_boolean_and_match_group(self):
        for bad in ("true", 1, 0, None, True):
            with self.subTest(bad=bad):
                self.sample()["adult"] = bad
                with self.assertRaises(ValueError):
                    self.validate()
        self.sample()["adult"] = False
        self.documents["unknown"]["cms"][0]["adult"] = False
        with self.assertRaisesRegex(ValueError, "adult flag"):
            self.validate()

    def test_document_capacity_is_still_bounded(self):
        self.documents["film-tv"]["cms"] = [
            {"key": str(i), "name": "Sample", "api": f"https://site{i}.example/vod", "adult": False}
            for i in range(257)
        ]
        with self.assertRaisesRegex(ValueError, "256"):
            self.validate()

    def test_decorated_adult_marker_is_rejected(self):
        self.sample()["name"] = "Synthetic 🔞"
        with self.assertRaisesRegex(ValueError, "Source name"):
            self.validate()

    def test_name_cleanup_preserves_words_numbers_and_adult_markers(self):
        examples = {
            "🎬爱奇艺": "爱奇艺",
            "影视 • 索尼[直连]": "影视 索尼 直连",
            "鸭鸭（丫丫）资源网": "鸭鸭 丫丫 资源网",
            "🔞91精品": "91精品",
            "成人 91精品": "91精品",
            "66-360*": "66 360",
            "Clun📚在线·茅台 | 采集": "Clun 在线 茅台 采集",
            "1080资源库(切)": "1080资源库 切",
            "影视2": "影视2",
            "1717云资源网采集api": "1717云资源网采集api",
            "90s影视": "90s影视",
            "iKun资源": "iKun资源",
        }
        for original, expected in examples.items():
            with self.subTest(original=original):
                self.assertEqual(checks.clean_source_name(original), expected)

    def test_latency_blocks_and_standalone_milliseconds_are_removed(self):
        for name in ("[590ms|5] 影视2", "【37 ms|直播】影视2",
                     "（延迟32毫秒）影视2", "影视2 延迟：1.5ms", "影视2  18 毫秒"):
            with self.subTest(name=name):
                self.assertEqual(checks.clean_source_name(name), "影视2")

    def test_decorated_latency_and_untrimmed_names_are_rejected(self):
        for name in ("🎬影视2", "影视┃直连", "影视(直连)", "影视2  资源",
                     " 影视2", "影视2\u200b", "[590ms|5] 影视2", "影视2 32毫秒"):
            with self.subTest(name=name):
                self.sample()["name"] = name
                with self.assertRaisesRegex(ValueError, "Source name"):
                    self.validate()

    def test_unknown_names_reject_added_adult_prefixes(self):
        self.documents["unknown"]["cms"][0]["name"] = "成人 Synthetic"
        with self.assertRaisesRegex(ValueError, "Source name"):
            self.validate()

    def test_duplicate_display_names_are_reported_without_merging(self):
        for document in self.documents.values():
            document["cms"][0]["name"] = "Same source"
        result = self.validate()
        self.assertEqual(result["sources"], len(self.groups))
        self.assertEqual(len(result["duplicate_names"]["Same source"]), len(self.groups))

    def test_subscription_plugins_validate_schema_and_adult_flag(self):
        bundle_name = "video-av01.ycplugin"
        shutil.copy2(checks.ROOT / "plugins" / bundle_name, self.root / "plugins" / bundle_name)
        av01_bundle = checks.read_json(self.root / "plugins" / bundle_name)
        m = av01_bundle["manifest"]
        self.documents["unknown"]["plugins"] = [{
            "id": m["id"],
            "name": m["name"],
            "manifest": f"../plugins/{bundle_name}",
            "type": m["type"],
            "adult": True,
            "version": m["version"],
            "description": m["description"],
        }]
        result = self.validate()
        self.assertEqual(result["plugins"], 1)

        self.documents["unknown"]["plugins"] = [{}]
        with self.assertRaisesRegex(ValueError, "plugin subscription"):
            self.validate()

        self.documents["film-tv"]["plugins"] = [{
            "id": m["id"],
            "name": m["name"],
            "manifest": f"../plugins/{bundle_name}",
            "type": m["type"],
            "adult": True,
            "version": m["version"],
        }]
        self.documents["unknown"]["plugins"] = []
        with self.assertRaisesRegex(ValueError, "adult flag"):
            self.validate()

    def test_current_repository_inventory_passes(self):
        result = checks.check()
        actual = sum(len(checks.read_json(checks.ROOT / "subscriptions" / f"{group}.json")["cms"]) for group in checks.GROUPS)
        self.assertEqual(result["sources"], actual)


if __name__ == "__main__":
    unittest.main()
