<p align="center"><img src="assets/brand-icon.svg" width="80" alt="映川"></p>

# 映川 · 站源订阅

本仓库维护映川可选站源的地址、协议配置、分类、镜像和固定线路。安装包与使用说明见 [yingchuan-releases](https://github.com/yingchuan-media/yingchuan-releases)。内置 B站、红果、影视、影视2、奈飞不在此重复发布。

## 订阅与导入

<!-- source-inventory:start -->

| 分类 | 订阅地址 | 来源数 |
| --- | --- | ---: |
| 影视 | [subscriptions/film-tv.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/film-tv.json) | 66 |
| 短剧 | [subscriptions/short-drama.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/short-drama.json) | 0 |
| 动漫 | [subscriptions/animation.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/animation.json) | 2 |
| 未知 | [subscriptions/unknown.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/unknown.json) | 35 |

当前共 **103 项订阅来源，全部默认启用**。数量和检测清单从四份 JSON 逐次生成，随来源新增、移除及名称变更更新。

<!-- source-inventory:end -->

本次在 `v2` 分支将四份采集订阅全面升级为映川 `yc1` 原生订阅格式（`{ "name", "plugins", "cms" }`），移除了旧版 `cache_time` / `api_site` 外层结构及 15 项客户端原生适配器来源，保留 99 项标准采集站源。旧版 `0.1.x` 客户端请继续使用 `main` 分支订阅。

在客户端进入“管理 / 站源管理 → 配置订阅”，选择分类或填写上表地址，读取预览后确认导入。首次导入只新增，更新已有配置需要检查差异并确认；个人停用、账号权限及观看下载资料由客户端管理。

四份订阅使用映川 `yc1` 格式，外层包含 `name`、`plugins`（为空列表）与 `cms` 数组。每项 `cms` 来源包含 `key`、`name`、`api`、`adult`（仅未知分类为 `true`）及可选公开 `detail` 地址；不再包含 `disabled`、`adapter` 或 `native` 字段，客户端内置来源也不应再次导入。

## 内置站源配置

[builtins/native-v1.json](builtins/native-v1.json) 单独维护影视（看剧AI）、影视2（荐片H5）和奈飞工厂的地址及已支持规则，不计入上表的可选订阅数量。保留三个客户端内置入口，不需要把它们再次导入为可选站源。

支持该版本配置的客户端，在“设置 → 站源管理 → 对应内置源的配置 → 从站源仓库更新”读取预览并确认保存，下次启动时生效。旧客户端继续使用其内置配置，不认识本文件时不能按普通采集订阅导入。当前改动尚未发布到安装包。

配置版本固定为 `version: 1`，只维护入口、荐片备用入口、看剧AI永久入口、奈飞目录与既有解析端点及解析标识白名单。线路仍由源站针对当前影片、分集及授权动态返回；配置不包含媒体地址、登录资料或远程执行代码。客户端保留协议、签名、解密、授权与媒体生命周期处理。更新不覆盖个人来源启停、排序或观看下载资料，当前播放会话使用原配置直到退出。

维护时运行 `python -B scripts/check_builtins.py` 和订阅检查；健康报告生成的候选目录原样带上内置配置，检测与归档仅处理四类可选订阅。

## 插件订阅（yc1）

除四类传统采集订阅外，[plugins/subscription.json](plugins/subscription.json) 单独维护映川常规 `yc1` 插件订阅（共 **15** 个非 `18+` 插件，覆盖长视频、短剧、小说、音乐、漫画与五大网盘），不计入上方四类采集订阅数量或健康检查列表：

- **常规插件订阅地址**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/subscription.json`
- **B站单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-bilibili.ycplugin`
- **红果短剧单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-hongguo.ycplugin`

| 插件名称 | 插件 ID | 类型 | 版本 | 来源文件 | 能力说明 |
| --- | --- | --- | --- | --- | --- |
| B站 | `com.yingchuan.video.bilibili` | `video` | `1.4.1` | `plugins/video-bilibili.ycplugin` | 推荐、热门、排行、番剧/影视多维筛选、搜索、分P详情、DASH 双轨高画质播放与弹幕；支持扫码与 Cookie 登录、历史与收藏追番同步、进度上报 |
| 红果短剧 | `com.yingchuan.hongguo` | `shortdrama` | `2.0.20` | `plugins/shortdrama-hongguo.ycplugin` | 全维度榜单与多维筛选、搜索与联想、剧星榜与演员主页、多季切换、官方弹幕、扫码登录与云端同步 |
| 番茄小说 | `com.yingchuan.novel.fanqie` | `novel` | `1.0.1` | `plugins/novel-fanqie.ycplugin` | 书城推荐、排行榜、详情、目录与正文（内置字体混淆解码与 `openfanqie` 搜索协议支持） |
| 网易云音乐 | `com.yingchuan.music.netease` | `music` | `1.0.1` | `plugins/music-netease.ycplugin` | 搜歌、官方榜单、推荐歌单、日推与私人 FM、歌手/专辑、歌词翻译、扫码/网页登录与云歌单同步 |
| 汽水音乐 | `com.yingchuan.music.qishui` | `music` | `1.0.2` | `plugins/music-qishui.ycplugin` | 官方热榜与歌单、原生扫码/网页登录、云歌单同步、歌词与高清音频直连解析 |
| QQ 音乐 | `com.yingchuan.music.qq` | `music` | `1.0.1` | `plugins/music-qq.ycplugin` | 搜歌、官方榜单、推荐歌单、歌词翻译、网页登录与音频解析 |
| 酷狗音乐 | `com.yingchuan.music.kugou` | `music` | `1.0.0` | `plugins/music-kugou.ycplugin` | 搜歌、官方榜单、精准歌词、网页登录与音频解析 |
| 全平台音乐目录（洛雪伴侣） | `com.yingchuan.music.catalog` | `music` | `1.0.1` | `plugins/music-catalog.ycplugin` | 免登录聚合网易云/QQ/酷狗/汽水四平台搜歌、热榜、推荐歌单与歌词，搭配洛雪自定义音源（`.js`）播放直链 |
| 包子漫画 | `com.yingchuan.comic.baozimh` | `comic` | `1.0.1` | `plugins/comic-baozimh.ycplugin` | 国漫 / 日漫 / 韩漫中文漫画源（多镜像自动回退） |
| MangaDex | `com.yingchuan.comic.mangadex` | `comic` | `1.0.1` | `plugins/comic-mangadex.ycplugin` | MangaDex 官方公开 API · 全年龄/轻度分级 · 中文与英文章节 |
| 夸克网盘 | `com.yingchuan.cloud.quark` | `video` | `1.0.1` | `plugins/cloud-quark.ycplugin` | 扫码或 Cookie 登录、多级目录浏览、盘内搜索、同目录外挂字幕自动挂载、原画并发分块加速与云端多清晰度播放 |
| UC网盘 | `com.yingchuan.cloud.uc` | `video` | `1.0.1` | `plugins/cloud-uc.ycplugin` | UC 扫码或 Cookie 登录、多级子文件夹下钻与搜片、原画并发分块预取加速与云端多清晰度转码、外挂字幕挂载 |
| 百度网盘 | `com.yingchuan.cloud.baidu` | `video` | `1.0.1` | `plugins/cloud-baidu.ycplugin` | 百度网盘扫码或 Cookie 登录、多级目录浏览与全盘搜索、原画 dlink/PCS 并发分块加速与 M3U8 转码播放、外挂字幕挂载 |
| 阿里网盘 | `com.yingchuan.cloud.aliyun` | `video` | `1.0.1` | `plugins/cloud-aliyun.ycplugin` | 阿里云盘扫码或 `refresh_token` 登录、资源盘/备份盘多级浏览与搜片、原画并发分块加速与多清晰度转码、内嵌/外挂字幕挂载 |
| 115网盘 | `com.yingchuan.cloud.115` | `video` | `1.0.1` | `plugins/cloud-115.ycplugin` | 115 扫码或 Cookie 登录、多级目录浏览与搜索、原画 RSA/XOR 直链并发分块加速与云端多清晰度转码、外挂字幕挂载 |

除上方常规插件订阅外，[subscriptions/unknown.json](subscriptions/unknown.json) 采用 `plugins + cms` 混合格式，在同一份订阅内同时提供 **61 个 `18+` 直连 `yc1` 插件**（含短剧 11 项、长视频 36 项、漫画与图集 14 项）与 MacCMS 采集站：

| 分组 | 数量 | 代表插件与说明 |
| --- | ---: | --- |
| 短剧（`shortdrama`） | 11 | 黄果短剧（`com.yingchuan.huangguo`）、91短剧、黄豆短剧、肉视频短剧、SWAG 短视频、SOOP 短视频、PopkonTV 短视频、Pornhub Shorties、RedGifs、Tik.porn、Fyptt |
| 长视频（`video`） | 36 | AV01（`com.yingchuan.video.av01`）、JAVGG（`com.yingchuan.video.javgg`）、探花视频（`com.yingchuan.video.thdh`）、911爆料（`com.yingchuan.video.911bl`）、91Porn（`com.yingchuan.video.91porn`）、634影视（`com.yingchuan.video.tx634`）、MissAV、Jable、Hanime1、Hanime.tv、123AV、SupJav、Iwara、Rule34Video、Pornhub、XVideos、XNXX、SpankBang 等 |
| 漫画与图集（`comic`） | 14 | 漫蛙漫画（`com.yingchuan.comic.manwa`）、18comic 禁漫（`com.yingchuan.comic.jm18comic`）、绅士漫画（`com.yingchuan.hp.wnacg`）、E-Hentai、nhentai、Danbooru、Gelbooru、yande.re、CosplayTele、NudeCosplay、PixiBB、PornPics、Komikindo、Manga18fx |

> 含 `18+` 标记的插件导入后需在客户端开启显示隐藏/成人内容后展示；部分海外或受 Cloudflare 保护的站点需配合代理环境、导入浏览器会话或配置自建网关使用。

### 来源仓库与原作者致谢（Attribution）

本仓库尊重每一位开源社区与插件作者的劳动成果，所有改编或收录的插件均在各自 `manifest.author` 与描述中明确保留原作者及来源仓库信息：

| 来源 / 作者 | 仓库链接 | 收录范围与说明 |
| --- | --- | --- |
| **twobirdsfly / Hentai-Park** | https://github.com/twobirdsfly/Hentai-Park | `plugins/hp-*.ycplugin`（共 40 个 `com.yingchuan.hp.*` 插件）：基于 `Hentai-Park` 开源项目的站点解析规则适配封装为 `yc1` 格式，完整保留原作者及仓库链接。 |
| **s949492225（syiyi）** | https://github.com/s949492225/91porn | `plugins/video-91porn.ycplugin`（`com.yingchuan.video.91porn`）：91Porn 视频源插件源码与维护版本，支持登录、最近加精与当前最热播放解析。 |
| **s949492225（911爆料）** | https://github.com/s949492225/911bl | `plugins/video-911bl.ycplugin`（`com.yingchuan.video.911bl`）：911爆料独立插件，支持主分类、单一列表流、滚动分页、图文视频混排详情、二级列表、HLS 多线路播放与广告过滤。 |
| **YingChuan 社区维护** | https://github.com/yingchuan-media/yingchuan-sources | 视频（B站、AV01、JAVGG、探花视频、634影视等）、短剧（红果短剧、黄果短剧）、网盘（夸克/UC/百度/阿里/115）、小说（番茄小说，内置 `openfanqie` MIT 搜索协议模块）、音乐（网易云、汽水、QQ、酷狗、全平台音乐目录）及漫画（包子漫画、MangaDex、漫蛙、18comic 等）。 |

桌面端、Android 与 iOS 客户端可在“管理 / 插件管理”中直接导入上方**常规插件订阅地址**、`.ycplugin` **单插件直链**或 `subscriptions/unknown.json` 等混合订阅地址；全部 **76** 个插件包内的 `manifest.integrity.files` SHA-256 哈希由 [scripts/check_plugins.py](scripts/check_plugins.py) 离线校验。

## 维护规则

- 固定使用影视、短剧、动漫、未知四类订阅。连续失败的站源统一保存在 [不可用站源归档](archive/unavailable.json)，归档文件不参与订阅导入。内容范围待确认的来源保留在未知类。
- 新增项按稳定键、适配器及规范化接口地址与独立详情配置去重，追加到对应订阅的未标记项末尾。各状态内部保留原有相对顺序。
- URL 只统一主机大小写、默认端口、末尾斜线和 `ac=list`，保留其他查询、转义路径、协议和独立详情配置。
- 显示名保留站名、真实数字及英文大小写，移除装饰、测速延迟与批次标签。检测标记统一显示为 `【不可用】站名`，同名不同接口仍按原名报告。
- 所有发布配置默认启用，健康检查失败不自动禁用；已安装的个人停用选择由客户端保留。
- 不提交账号、Cookie、密钥、个人配置、媒体或图片正文，不绕过 TLS、登录、付费、DRM 或访问拒绝。

原有内容更新、迁类或协议变化应有明确任务依据。健康检测只修改名称前缀和发布归档状态。完整约束见 [AGENTS.md](AGENTS.md)。

## 离线校验

```sh
python -B scripts/check_plugins.py
python -B scripts/check_builtins.py
python -B scripts/check_subscriptions.py
python -B scripts/test_check_plugins.py
python -B scripts/test_check_subscriptions.py
python -B scripts/test_check_health.py
python -B scripts/test_setup_ffmpeg.py
```

校验范围包括四份 `yc1` 订阅 JSON（`name`、`plugins`、`cms`）和归档文件、字段及 `adult` 分类一致性、动态分类数量、256 项单订阅上限、稳定键及接口去重、名称、公开地址与默认启用；同时拒绝旧版 `api_site` / `adapter` / `native` / `disabled` 字段。合成回归不访问真实来源。

## 在线健康检测

[手动运行与结果](https://github.com/yingchuan-media/yingchuan-sources/actions/workflows/source-health.yml)。计划每天 **06:17（UTC+8）**运行，GitHub 可能排队延迟。仅默认分支运行可更新下方自动区；其他分支手动运行只提供摘要和 artifact，不写回默认分支。

| 项目 | 检查范围 |
| --- | --- |
| 目录 | 每站第一页的第一条有效记录，校验实际身份与非空列表 |
| 封面 | 最多三个不同媒体，仅检查 HEAD 状态和响应头，不读取图片正文 |
| 搜索 | 抽样片名与媒体身份匹配，本地有界搜索明确标注 |
| 播放 | 与封面使用同一批媒体，各取一条线路的一集作有界首帧验证；不支持或需授权时标为未验证 |
| 延迟 | 当前运行节点的单次请求耗时，包含 DNS、TLS 与读取；不是用户设备延迟或吞吐量 |

原生来源通过固定客户端核心调用实际协议，逐站使用空目录和独立进程。FFmpeg 下载与二进制身份均固定校验。检测 job 生成候选文件，默认分支的发布 job 将 README、订阅和归档作为同一笔提交写回。归档保存来源键、原分类、配置与失败日期，检测报告只保留站源及检查结果。

维护者需在 Actions Secrets 配置 `NATIVE_CLIENT_REPOSITORY` 和 `NATIVE_CLIENT_READ_TOKEN`，后者仅需固定客户端仓库的 Contents 只读权限。工作流只检出指定提交的 `native/`，随后移入 runner 临时目录，凭据不持久化，源码不进入公开报告和缓存。缺少凭据时会在检出前明确停止。

封面和播放分别统计通过、失败和未验证的样本数；有一个样本通过，该列即通过，其他样本结果仍保留。没有通过且存在未验证样本时，该列为未验证；所有抽到的样本均失败时，该列仅表示抽样失败。目录通过后自动去掉 `【不可用】` 前缀；封面、搜索和播放结果只写入报告，不改变站名或归档状态。目录失败及需客户端复验的目录仍按原规则标记；检测环境触发浏览器验证不加前缀、不计入归档。

以 UTC+8 的检查日计，目录连续 7 天被判定不可用后，从原订阅移出并进入 [不可用站源归档](archive/unavailable.json)。同日重复检查只算一天，漏检、恢复、转为待复验或站源配置变化会重新计数。计数从新规则生效后的首次完整检查开始。归档后可根据原分类和稳定键人工恢复。

<!-- source-health:start -->

检测时间：本版配置尚未执行在线检测；共 103 项，四项通过 0 项，含失败 0 项。

解码工具：尚未执行。延迟为运行节点的目录请求耗时（含 DNS、TLS 与正文），不代表本地延迟。

✅ 通过 · ❌ 失败 · ⚪ 未验证。封面和播放各抽查最多三个不同媒体；至少一个通过即通过，并保留各结果数量。封面仅检查 HEAD。每个播放样本只查一条线路的一集及一个有界片段；首帧通过不保证整片、其他线路、音轨或设备可播。

### 影视（66 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |
| iKun资源 · ikunzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 魔都资源 · www.moduzy.net | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 樱花资源 · api&#95;26 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 魔都影视 · tvbox-669206549ca535a328f57e7b | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 如意资源 · www.ryzyw.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 1080资源 · api&#95;1 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 柚子影视 · tvbox-8bda40c7eb0a44ed19d69658 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 暴风资源 · bfzy.tv | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 11 暴风 · tvbox-a74f697efc5b8180d65982ee | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 43 HG · tvbox-dfaa8e71bccb3d910803980d | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 天涯影视 · tyyszy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 茅台资源 · mtzy.me | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 电影天堂 · dyttzyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 猫眼资源 · www.maoyanzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 量子资源 · cj.lzcaiji.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 360资源 · 360zy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 极速资源 · jszyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 非凡资源 · ffzyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 无尽资源 · wujinzy.me | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 新浪资源 · xinlangapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 速播资源速博采集 · www.subozy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 金鹰资源金鹰 · jinyingzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| U酷资源 · api.ukuapi88.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 光速资源 · api.guangsuapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 红牛资源 · www.hongniuzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 豪华资源 · www.haohuazy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 百度云资源 · bdzy1.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| CK资源 · api&#95;4 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 丫丫点播 · api&#95;9 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 最大点播 · api&#95;24 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 牛牛点播 · api&#95;28 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 索尼资源 · api&#95;33 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 虎牙资源 · api&#95;36 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 量子资源2 · api&#95;41 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 金鹰资源集影 · api&#95;43 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 闪电资源 · api&#95;44 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 优质资源雅兹怀 · youzhidianying | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 大众 · tvbox-5e9012a3901227d3532187f0 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 巨量 · tvbox-4e0f32710feb8de77edad170 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 非凡影视 · tvbox-cc711eefdcf90fb5fe9fbc7f | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 66 360 · tvbox-b88e9a7d64d1b6f6de43459d | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 无尽CC · tvbox-34d17442bc922533c0aebc04 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 优质资源歪歪兹 · tvbox-90e7454f02d8b46f1b45635a | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 接口 猫眼影视 · tvbox-a44e553153466fe88df19f38 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 天涯 · tvbox-1762139b6c36f5f15f3a311c | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 62 秒播 · tvbox-fd46d56492b1499d2343f829 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 63 丫丫 · tvbox-d35beaa99199aad75ffb3a9b | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 36 牛牛 · tvbox-ebc3f498b660108843cf05ef | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 360 采集 · tvbox-e86eec9ebd2867ab9a4c12be | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| OK资源 · tvbox-bcd6f62ea15b88740bf1128e | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 火速资源 · tvbox-dfff5f69688040087c4fa032 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 柚子资源 · tvbox-99e23eb5ef9bf1b2ee32b40f | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 速播资源速博CJ · yszzq-156 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 厂长资源 · yszzq-252 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 西瓜资源 · yszzq-244 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 优质资源库 · yszzq-149 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 天涯影视资源网 · yszzq-221 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 爱奇艺 · iqiyizyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 最大资源 · zuida.xyz | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 新芒果资源站 · yszzq-251 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 无水印资源网 · yszzq-243 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 艾旦影视 · lovedan.net | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 吉吉资源 · caiji.jjzyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】都司资源 · tvbox-97e66eee0051b4370190faa1 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】飘零资源 · p2100.net | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】步步高资源 · api&#95;27 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |

### 短剧（0 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |

### 动漫（2 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |
| 魔都动漫 · caiji.moduapi.cc | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 魔都动漫资源采集网 · yszzq-181 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |

### 未知（35 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |
| 大地资源 · dadiziy | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 麻豆视频 · 91md.me | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 155资源 · 155zy2.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 玉兔资源 · apiyutu.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 番号资源 · fhapi9.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 老色逼 · apilsbzy1.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 大奶子 · apidanaizi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 乐播资源 · lbapi9.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 森林资源 · slapibf.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 辣椒资源 · apilj.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 鲨鱼资源 · shayuapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 杏吧资源 · xingbaziyuan | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 小鸡资源 · xiaojizy.live | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| JKUN资源 · jkunzyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 豆豆资源 · doudouzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 滴滴资源 · didizy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 黑料资源 · heiliaozy.cc | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 桃花资源 · thzy8.me | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 精品资源 · www.jingpinx.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 奥斯卡资源 · api&#95;57 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 星夜资源站 · yszzq-254 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 淫水机资源 · api&#95;60 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 白嫖资源 · api&#95;63 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 美少女资源 · api&#95;65 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 香奶儿资源 · api&#95;70 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 黄AV资源 · api&#95;72 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 黄色仓库 · hsckzy.xyz | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 奶香资源 · Naixxzy.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 番茄 · tvbox-7e4af83619f78c22d88ecb24 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| ckbh · tvbox-0cbc53f07e718c146dfc69fe | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 湿妹 · tvbox-14e6ae45581b8910065f099d | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 嘿嘿 · tvbox-753466b99afe3f1652e7a18c | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】黄色资源 · huangseziy | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】看看资源 · f-1.cc | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】SouavZY · souavzyw.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |

<!-- source-health:end -->
