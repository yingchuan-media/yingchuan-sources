"""Compare TVBox JSON CMS entries with the six subscriptions. Never publish."""
import argparse
from collections import Counter, defaultdict
from pathlib import Path

from check_health import Client, Outcome, ProbeError, api_url, parse_catalog, safe_probe
from check_subscriptions import (
    GROUPS, HEALTH_ARCHIVE, ROOT, clean_source_name, read_json, source_identity,
)


def compare(packs, current, archived):
    # An API match with a different detail endpoint needs human review.
    by_api = defaultdict(set)
    by_key = defaultdict(set)
    for site in current:
        _, api, detail = source_identity(site)
        by_api[api].add(detail)
        by_key[site["key"]].add(api)
    old = {source_identity(row["site"], require_key=False)[1] for row in archived}
    result = {}
    for pack, doc in packs:
        if not isinstance(doc, dict) or not isinstance(doc.get("sites"), list):
            raise ValueError("需要包含 sites 的 TVBox 配置")
        for item in doc["sites"]:
            if not isinstance(item, dict) or item.get("type") not in (0, 1, "0", "1"):
                continue
            if isinstance(item.get("type"), bool):
                continue
            name = clean_source_name(str(item.get("name") or ""))
            site = {"name": name, "api": item.get("api"), "adult": True}
            if item.get("detail"):
                site["detail"] = item["detail"]
            try:
                _, api, detail = source_identity(site, require_key=False)
            except ValueError:
                raise ValueError(f"{pack} 的采集站配置无效，已停止检查") from None
            state = "已收录" if api in by_api else "已归档" if api in old else "待复验"
            row = result.setdefault(api, {"state": state, "names": set(), "packs": set(),
                                          "keys": set(), "detail": set(), "count": 0})
            key = item.get("key")
            if isinstance(key, str) and key:
                by_key[key].add(api)
                row["keys"].add(key)
            row["names"].add(name)
            row["packs"].add(pack)
            row["detail"].add(detail)
            row["count"] += 1
    for api, row in result.items():
        row["detail_changed"] = len(row["detail"] | by_api[api]) > 1
        row["key_conflict"] = any(len(by_key[k]) > 1 for k in row["keys"])
    return result


def sample(api, client):
    """Metadata only, never request covers or media for a candidate."""
    def check():
        def fetch(**args):
            return parse_catalog(client.request(api_url(api, ac="detail", **args)).body)

        rows = fetch(pg="1")
        if not rows:
            raise ProbeError("目录为空")
        first = rows[0]
        sid = str(first["vod_id"])
        if not any(str(r["vod_id"]) == sid for r in fetch(pg="1", wd=first["vod_name"][:80])):
            raise ProbeError("搜索未命中目录样本")
        detail = next((r for r in fetch(ids=sid) if str(r["vod_id"]) == sid), None)
        if not detail or not str(detail.get("vod_play_url") or "").strip():
            raise ProbeError("详情缺少分集")
        return Outcome("ok", "目录、搜索和详情样本一致，未实播")

    return safe_probe(check)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("configs", type=Path, nargs="+")
    parser.add_argument("--probe", action="append", default=[], metavar="NAME",
                        help="按候选站名复验公开元数据，可重复指定，仅测试未收录且未归档的地址")
    args = parser.parse_args()
    packs = [(p.stem, read_json(p)) for p in args.configs]
    current = [s for group in GROUPS for s in read_json(ROOT / f"subscriptions/{group}.json")["cms"]]
    sites = compare(packs, current, read_json(ROOT / HEALTH_ARCHIVE)["archived"])
    print("条目", sum(s["count"] for s in sites.values()), "独立地址", len(sites),
          dict(Counter(s["state"] for s in sites.values())))
    for api, row in sites.items():
        if row["state"] != "待复验":
            continue
        note = "稳定键冲突" if row["key_conflict"] else ""
        if row["detail_changed"]:
            note += " 详情配置冲突"
        if row["names"].intersection(args.probe):
            note += " " + sample(api, Client()).message
        print(" / ".join(sorted(row["names"])), "、".join(sorted(row["packs"])), note)


if __name__ == "__main__":
    main()
