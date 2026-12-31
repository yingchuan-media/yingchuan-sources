"""Compare TVBox JSON CMS entries with the six subscriptions. Never publish."""
import argparse
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path

from check_health import Client, Outcome, ProbeError, api_url, parse_catalog, safe_probe
from check_subscriptions import (
    GROUPS, HEALTH_ARCHIVE, ROOT, clean_source_name, read_json, source_identity,
)


def compare(packs, current, archived):
    # An API match with a different detail endpoint needs human review.
    by_api = defaultdict(set)
    by_key = defaultdict(set)
    by_pack = defaultdict(set)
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
                                          "keys": set(), "refs": set(), "detail": set(), "count": 0})
            key = item.get("key")
            if isinstance(key, str) and key:
                by_key[key].add(api)
                row["keys"].add(key)
                by_pack[pack, key].add(api)
                row["refs"].add((pack, key))
            row["names"].add(name)
            row["packs"].add(pack)
            row["detail"].add(detail)
            row["count"] += 1
    for api, row in result.items():
        row["detail_changed"] = len(row["detail"] | by_api[api]) > 1
        row["key_conflict"] = any(len(by_key[k]) > 1 for k in row["keys"])
        row["refs"] = {ref for ref in row["refs"] if len(by_pack[ref]) == 1}
    return result


def upstream_index(doc):
    """Only the pack and key pair identifies a result. Never trust names or messages."""
    if not isinstance(doc, dict) or not isinstance(doc.get("sites"), list):
        raise ValueError("检测报告缺少站点列表")
    time = doc.get("probed_at")
    if not isinstance(time, str) or len(time) > 40:
        raise ValueError("检测报告时间无效")
    stamp = datetime.fromisoformat(time.replace("Z", "+00:00"))
    if stamp.tzinfo is None:
        raise ValueError("检测报告时间缺少时区")
    results = {}
    for entry in doc["sites"]:
        if not isinstance(entry, dict) or not all(
            isinstance(entry.get(k), str) and entry[k] for k in ("pack", "key")
        ) or type(entry.get("ok")) is not bool:
            raise ValueError("检测报告站点格式错误")
        ref = (entry["pack"], entry["key"])
        if ref in results:
            raise ValueError("检测报告同一子仓内存在重复站点键")
        results[ref] = entry["ok"]
    return stamp, results


def upstream_status(row, results):
    values = {results[ref] for ref in row["refs"] if ref in results}
    if not values:
        return "未覆盖"
    if len(values) > 1:
        return "结果不一致"
    return "通过" if True in values else "失败"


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
    parser.add_argument("--health", type=Path,
                        help="同一快照的聚合检测报告，按子仓名和站点键匹配，仅供排序复验")
    parser.add_argument("--probe", action="append", default=[], metavar="NAME",
                        help="按候选站名复验公开元数据，可重复指定，仅测试未收录且未归档的地址")
    args = parser.parse_args()
    def pack_name(path):
        return path.parent.name if path.stem in ("config", "config.all") else path.stem

    packs = [(pack_name(p), read_json(p)) for p in args.configs]
    current = [s for group in GROUPS for s in read_json(ROOT / f"subscriptions/{group}.json")["cms"]]
    sites = compare(packs, current, read_json(ROOT / HEALTH_ARCHIVE)["archived"])
    print("条目", sum(s["count"] for s in sites.values()), "独立地址", len(sites),
          dict(Counter(s["state"] for s in sites.values())))
    if args.health:
        stamp, results = upstream_index(read_json(args.health))
        stats = Counter(upstream_status(row, results) for row in sites.values() if row["state"] == "待复验")
        print("候选上游检测", stamp.isoformat(), dict(stats), "仅供参考，未替代本地复验")
    for api, row in sites.items():
        if row["state"] != "待复验":
            continue
        note = "稳定键冲突" if row["key_conflict"] else ""
        if row["detail_changed"]:
            note += " 详情配置冲突"
        if args.health:
            note += " 上游" + upstream_status(row, results)
        if row["names"].intersection(args.probe):
            note += " " + sample(api, Client()).message
        print(" / ".join(sorted(row["names"])), "、".join(sorted(row["packs"])), note)


if __name__ == "__main__":
    main()
