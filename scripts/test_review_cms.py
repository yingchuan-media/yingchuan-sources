import json
from types import SimpleNamespace
import unittest

from review_cms import compare, sample, upstream_index, upstream_status


class CandidateTests(unittest.TestCase):
    def test_keeps_archives_distinct_and_flags_key_and_detail_conflicts(self):
        active = {"key": "a", "name": "A", "api": "https://a.example/vod",
                  "adult": False, "detail": "https://a.example/page"}
        old = {"site": {"name": "B", "api": "https://b.example", "adult": False}}
        def row(key, api):
            return {"key": key, "name": "站点", "type": 1, "api": api}

        data = [row("a", "https://A.example:443/vod/?ac=list"), row("b", "https://b.example"),
                row("a", "http://a.example/vod"), row("c", "http://a.example/vod/"),
                {"type": 3, "api": "hpp:js"}]
        rows = compare([("pack", {"sites": data})], [active], [old])
        self.assertEqual(3, len(rows))
        same = rows[active["api"]]
        self.assertTrue(same["key_conflict"] and same["detail_changed"])
        self.assertEqual(same["state"], "已收录")
        self.assertEqual(rows["https://b.example"]["state"], "已归档")
        self.assertEqual(rows["http://a.example/vod"]["count"], 2)
        self.assertRaises(ValueError, compare, [("pack", {"sites": [row("x", "http://localhost/")]})], [], [])

    def test_report_matches_only_unique_pack_and_key_pairs(self):
        def site(key, host):
            return {"name": "公共站", "type": 1, "key": key, "api": f"https://{host}.example"}

        rows = compare([
            ("a", {"sites": [site("one", "first"), site("same", "second"), site("same", "third")]}),
            ("b", {"sites": [site("two", "first"), site("same", "fourth")]}),
        ], [], [])
        data = {"probed_at": "2026-12-30T12:00:00Z", "sites": [
            {"pack": "a", "key": "one", "ok": True}, {"pack": "a", "key": "two", "ok": False},
            {"pack": "a", "key": "same", "ok": True}, {"pack": "b", "key": "same", "ok": False},
        ]}
        _, results = upstream_index(data)
        first, second, third, fourth = rows.values()
        self.assertEqual(upstream_status(first, results), "通过")
        self.assertEqual(upstream_status(second, results), "未覆盖")
        self.assertEqual(upstream_status(third, results), "未覆盖")
        self.assertEqual(upstream_status(fourth, results), "失败")
        self.assertEqual(upstream_status(first, {**results, ("b", "two"): False}), "结果不一致")
        self.assertTrue(all(r["state"] == "待复验" for r in rows.values()))
        for bad in [data["sites"][0], {"pack": "b", "key": "x", "ok": "false"}, None]:
            with self.assertRaises(ValueError):
                upstream_index({**data, "sites": data["sites"] + [bad]})

    def test_probes_only_metadata_and_checks_stable_ids(self):
        calls = []
        class Fake:
            def request(self, url):
                calls.append(url)
                row = {"vod_id": 9, "vod_name": "合成", "vod_play_url": "1$https://media.example/stream"}
                return SimpleNamespace(body=json.dumps({"list": [row]}).encode())
        self.assertEqual(sample("https://a.example/vod", Fake()).status, "ok")
        self.assertEqual(len(calls), 3)
        self.assertIn("wd=", calls[1])
        self.assertIn("ids=9", calls[2])
        self.assertTrue(all(url.startswith("https://a.example/") for url in calls))
