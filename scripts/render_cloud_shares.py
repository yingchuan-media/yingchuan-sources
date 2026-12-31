"""Build or check the inline, read-only share adapters of cloud packages."""
import argparse
import base64
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TEMPLATES = Path(__file__).with_name("cloud_share")
PROVIDERS = ("quark", "uc", "aliyun", "115", "123pan", "baidu", "139", "189")
START = "// BEGIN generated public share adapter"
END = "// END generated public share adapter"
EXTRA_API = {"123pan": "yun.123pan.com", "aliyun": "api.alipan.com"}


def render(name, package):
    manifest = package["manifest"]
    assert manifest["id"] == "com.yingchuan.cloud." + name
    entry = manifest["entry"]
    body = package["files"][entry]
    bridge = (TEMPLATES / "common.js").read_text(encoding="utf-8")
    key = "quark_uc" if name in ("quark", "uc") else name
    source = (TEMPLATES / (key + ".js")).read_text(encoding="utf-8")
    if key == "quark_uc":
        quark = name == "quark"
        source = (source.replace("/* DRIVE_API */", "DRIVE_API" if quark else "PC_API_UC")
                  .replace("/* DRIVE_HEADERS */", ("driveHeaders" if quark else "ucApiHeaders") + "(!!json)")
                  .replace("/* DRIVE_PR */", "ucpro" if quark else "UCBrowser"))
    hosts = [v.removeprefix("*.") for v in manifest["permissions"]["media"]]
    provider = f"  const mediaDomains={json.dumps(hosts)};\n" + source.strip("\n")
    block = START + "\n" + bridge.replace("  // PROVIDER", provider).rstrip() + "\n" + END
    if START in body:
        body = body[:body.index(START)] + block + body[body.index(END) + len(END):]
    else:
        for mark in ("export default {", "async detail(arg) {", "async play(arg) {"):
            assert body.count(mark) == 1
        if name == "189":
            body = body.replace("async category({id,page=1}) {",
                                "async category(arg) {\n    const {id,page=1}=arg;")
        assert body.count("async category(arg) {") == 1
        body = body.replace("export default {", block + "\n\nexport default {")
        body = body.replace("async category(arg) {", "async category(arg) {\n"
                            "    if (arg?.id === 'yc:share') return ycPublicShare.category(arg);")
        body = body.replace("async detail(arg) {", "async detail(arg) {\n"
                            "    if (arg?.id?.startsWith('file:share:')) return ycPublicShare.detail(arg.id);")
        body = body.replace("async play(arg) {", "async play(arg) {\n"
                            "    if ((arg?.episodeId || arg?.id)?.startsWith('file:share:')) return ycPublicShare.play(arg);")
        manifest["version"] = "1.2.0"
        manifest["description"] += " 支持从 TVBox 只读浏览分享，在服务商授权并返回可用地址时直接播放。"
    if "cloudShare" not in manifest["capabilities"]:
        manifest["capabilities"].append("cloudShare")
    if name in EXTRA_API and EXTRA_API[name] not in manifest["permissions"]["http"]:
        manifest["permissions"]["http"].append(EXTRA_API[name])
    package["files"][entry] = body
    digest = hashlib.sha256(body.encode()).digest()
    manifest["integrity"]["files"][entry] = "sha256-" + base64.b64encode(digest).decode()
    return package


def update(path, text, write):
    if path.read_text(encoding="utf-8") == text:
        return
    if not write:
        raise ValueError(f"Out of date {path.name}, run render_cloud_shares.py --write")
    path.write_bytes(text.encode("utf-8"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    path = ROOT / "plugins" / "subscription.json"
    sub = json.loads(path.read_text(encoding="utf-8"))
    for name in PROVIDERS:
        source = path.parent / f"cloud-{name}.ycplugin"
        pkg = render(name, json.loads(source.read_text(encoding="utf-8")))
        update(source, json.dumps(pkg, ensure_ascii=False, separators=(",", ":")) + "\n", args.write)
        manifest = pkg["manifest"]
        row = next(r for r in sub["plugins"] if r["id"] == manifest["id"])
        for key in ("version", "description"):
            row[key] = manifest[key]
    update(path, json.dumps(sub, ensure_ascii=False, indent=2) + "\n", args.write)


if __name__ == "__main__":
    main()
