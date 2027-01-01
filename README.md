<p align="center"><img src="assets/brand-icon.svg" width="80" alt="映川"></p>

# 映川 · 站源与插件订阅（v2）

本仓库 `v2` 分支面向 **映川 `v2` 客户端（`0.1.5-v2` 及以上，覆盖 Windows x64、macOS `arm64`/`x86_64`、Android & Android TV、iOS / iPadOS 16.0+）**，提供原生 `yc1` 插件订阅、单插件包（`.ycplugin`）及六类 `yc1` 分类订阅（影视、短剧、小说、音乐、漫画、未知 / `18+`）。旧版 `0.1.x` 客户端请继续使用 [`main` 分支](https://github.com/yingchuan-media/yingchuan-sources/tree/main)。

映川 `v2` 客户端本身为纯净空壳，**不内置任何片源、书源、漫画源、音乐源、网盘或插件**；首次启动仅展示基础壳界面，所有内容来源均由使用者自行导入并按需启用。客户端安装包与使用说明见 [yingchuan-releases](https://github.com/yingchuan-media/yingchuan-releases) 与 [yingchuan Releases](https://github.com/yingchuan-media/yingchuan/releases)。

## 分支说明

本仓库仅维护 **`v2`** 与 **`main`** 两个分支，请按所用客户端版本选择：

| 分支 | 适用客户端 | 订阅与内容说明 |
| --- | --- | --- |
| **`v2`**（当前分支） | 映川 `v2` 客户端（`0.1.5-v2` 及以上） | 原生 `yc1` 推荐插件订阅（`plugins/subscription.json`，名称 `映川 · 推荐`，37 项精选常规插件）+ 六类 `yc1` 分类订阅（`{ "name", "plugins", "cms" }`：影视、短剧、小说、音乐、漫画、未知 / `18+` 混合订阅）· [MIT License](LICENSE) |
| **[`main`](https://github.com/yingchuan-media/yingchuan-sources/tree/main)** | 映川旧版 `0.1.x` 客户端 | 旧版 `cache_time` / `api_site` 采集订阅（含原生适配器来源）、内置站源配置（`builtins/native-v1.json`）与每日健康检测写回 |

## 快速导入（对应程序端 v2）

1. **常规插件订阅（推荐首选）**：在客户端进入 **「我的 ／ 插件与订阅」**，点击右上角 **「添加插件 / 订阅」**（开启 MacCMS 采集站后显示 **「添加插件 / 订阅 / 采集站」**），粘贴下方常规插件订阅地址或单插件 `.ycplugin` 直链，预览并确认导入；桌面端也支持直接将本地 `.ycplugin` / `.json` 文件拖入窗口。
2. **按需开启扩展模块**：在 `v2` 客户端中，**网盘、苹果 CMS（MacCMS）采集站、TVBox 多仓与 Telegram 频道默认关闭**，需先在 **「设置与同步」** 中开启对应开关后使用（例如导入下方含 MacCMS 采集站的订阅前，请先开启 **「启用 MacCMS 采集站」**）。
3. **隐藏 / 成人内容（`18+`）**：带 `adult: true` 标记的插件与采集站导入后默认隐藏，需在桌面端 **「设置与同步 → 显示成人内容（18+ 片源）」** 或移动端 **「我的 → 片源管理 → 显示成人片源」**（iOS 支持面容/触控 ID 解锁）开启后才会在发现与搜索中显示。
4. **网络代理与自建反代**：
   - 桌面端若处于未开启全局 / TUN 虚拟网卡的代理环境，可在 **「设置与同步 → 网络与代理」** 中切换「跟随系统代理」或「手动 HTTP / SOCKS5（`socks5h` 远程 DNS）代理」并一键测试连通性（自动旁路本机与局域网 NAS）。
   - 客户端默认仅允许公开 HTTPS 订阅与插件地址并拦截内网 SSRF；若需导入自建内网反代或非加密地址，可在三端按需开启默认关闭的 **「允许不安全的订阅/插件地址」** 开关。

> 首次导入仅新增缺失项，更新已有订阅时客户端会展示差异并由使用者确认；个人启停、排序、账号 Cookie、观看历史与下载资料均由客户端本地及 WebDAV Sync v2 自行管理，仓库更新不会覆盖个人状态。

## 市场公共源与分享

[市场目录](builtins/market.toml) 统一维护公共点播、IPTV 和网页频道。启用 TVBox 后，在市场选择来源并确认导入，或手动填写自己的配置。公共多仓已包含多个子仓，只需要 aiwex 时可单独导入。执行第三方脚本和 JAR 前请核对来源与授权，部分站点还需要 Android 运行环境。

公共多仓、猫窝 IPTV 和网页频道提供备用地址。主地址不可用时可手动切换。桌面端的「上游检测」只显示发布方的统计和检测时间，实际播放情况请以本机测试为准。

上游本轮检测异常并保留旧列表时，市场会标明沿用上一版。维护者可以用同一快照的检测报告和配置核对采集站，例如运行 `python scripts/review_cms.py --health docs/health.json docs/packs/lunatv/config.all.json docs/packs/fndepot/config.all.json`。结果按子仓和站点键关联，已归档站点不会自动恢复。追加 `--probe 站名` 可复验候选站的目录、搜索和详情，不会修改订阅。

TVBox 识别夸克、UC、阿里、百度、115、123、天翼和移动云盘的分享链接。请安装对应插件并登录，按提示输入提取码。客户端只读浏览分享，服务商返回账号获准使用的地址时可直接播放，其他情况可打开原分享页。切换账号后需要重新打开分享。

## 订阅链接分类与内容总览

仓库 `v2` 分支提供以下 **7 条**官方订阅链接（按内容类型与分级严格隔离：**常规插件总订阅与影视/短剧/小说/音乐/漫画分类订阅均不含 `18+` 插件及成人采集站，全部 `18+` 插件与成人采集站统一收归「未知 / 18+ 混合订阅」**；其中小说、音乐、漫画分类订阅与常规插件总订阅共享对应常规插件，可按需整包导入或仅订阅单个分类）：

| 订阅分类 | 订阅直链 | 分级 | `yc1` 插件数 | MacCMS 采集站 | 收录内容概览 |
| --- | --- | --- | ---: | ---: | --- |
| **映川 · 推荐（推荐首选）** | [plugins/subscription.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/subscription.json) | 常规（非 18+） | 37 | 0 | 按「长视频 → 直播 → 短剧 → 音乐 → 漫画 → 小说 → 网盘」排序：长视频 7 项（B站、YouTube、抖音、快手短视频、TikTok、影视、人人视频）、直播 3 项（虎牙/斗鱼/网易CC直播）、短剧 1 项（红果短剧）、音乐 8 项（网易云/QQ/酷狗/汽水/YouTube Music/全平台音乐/喜马拉雅/B站音乐）、漫画 3 项（包子漫画/MangaDex/Pixiv）、小说 4 项（番茄/七猫/哔哩轻小说/维基文库）、网盘 11 项（夸克网盘/UC网盘/百度网盘/阿里网盘/115网盘/天翼云盘/移动云盘/123 云盘/Google Drive/OneDrive/pCloud） |
| **映川 · 影视（含动漫采集）** | [subscriptions/film-tv.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/film-tv.json) | 常规（非 18+） | 24 | 65 | 看剧AI、AcFun、网易公开课、央视网新闻联播、Blender 社区视频、快手直播、中国新闻网、CGTN 视频、NASA 视频库、新华网视频、香港电台电视、看看新闻、CCC 技术演讲、ABC News 澳大利亚、熊猫频道、tagesschau24、Weathernews 日本天气、廉政行动、荐片、TED、凤凰新闻、澎湃新闻、国家智慧教育课程、Twitch，含影视和动漫采集站 |
| **映川 · 短剧** | [subscriptions/short-drama.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/short-drama.json) | 常规（非 18+） | 9 | 0 | SUB影视、短剧TV、短剧剧、ReelShort、NetShort、FlexTV、畅读热剧 MoboReels、南粤清风微短剧、广州廉洁文化微短剧 |
| **映川 · 小说** | [subscriptions/novel.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/novel.json) | 常规（非 18+） | 21 | 0 | 番茄小说、七猫免费小说、哔哩轻小说、维基文库、古腾堡书库、17K小说、纵横中文网、读书网国学、Standard Ebooks、轻之文库、古文岛、晋江免费文库、汉典古籍、数位经典、Melolo 小说、Kakuyomu、小説家になろう、塔读文学、格林童话中文版、古诗集古文典籍、青空文库夏目漱石 |
| **映川 · 音乐** | [subscriptions/music.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/music.json) | 常规（非 18+） | 19 | 0 | 网易云音乐、汽水音乐、QQ 音乐、酷狗音乐、全平台音乐、YouTube Music、喜马拉雅、故事FM、硅谷101、声东击西、津津乐道、少数派播客、字谈字畅、The Changelog、无知无用 Noledge、新新人类 Pixel Perfect、捕蛇者说、拆盒子、B站音乐 |
| **映川 · 漫画** | [subscriptions/comic.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/comic.json) | 常规（非 18+） | 15 | 0 | MangaDex、包子漫画、Pixiv、咚漫、LINE WEBTOON、快看漫画、xkcd、小辣椒与萝卜头、The Oatmeal、Penny Arcade、Girl Genius、War and Peas、Existential Comics、PHD Comics、国家智慧教育教材 |
| **映川 · 未知（18+ 混合订阅）** | [subscriptions/unknown.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/unknown.json) | `18+`（默认隐藏） | 90 | 38 | 长视频 50 项、音乐 2 项、短剧 13 项、漫画 18 项、小说 7 项（统一收纳全部 18+ 插件：JAV/综合视频、直播/录播、音声/ASMR、吃瓜图文视频流、短剧/短视频、漫画/写真/创作者与中英文小说）+ 成人/伦理 MacCMS 采集站 |

**筛选找片**　按插件 ID 去重，76 个长视频插件中有 72 个、23 个短剧插件中有 18 个提供筛选面板，共 90 个。其中快手短视频和 TikTok 选择的是官网分区。其余 9 个插件保留原有浏览入口。

**扫码登录**　长视频和短剧中，B站、AcFun、人人视频和红果短剧支持在映川内发起扫码并查询登录状态。另有 4 个音乐插件和 6 个网盘插件支持这两项操作，合计 14 个。仅提供网页登录的插件不计入。

## 推荐插件订阅（`映川 · 推荐` / `yc1`）

[plugins/subscription.json](plugins/subscription.json) 维护 **`映川 · 推荐`** 精选常规 `yc1` 插件订阅（共 **37** 个非 `18+` 插件，严格按 **长视频 → 直播 → 短剧 → 音乐 → 漫画 → 小说 → 网盘** 排序：长视频 7 项、直播 3 项、短剧 1 项、音乐 8 项、漫画 3 项、小说 4 项、网盘 11 项）。下方分类订阅提供更多可选站源。

- **映川 · 推荐订阅地址**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/subscription.json`
- **B站单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-bilibili.ycplugin`
- **B站音乐单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-bilibili.ycplugin`
- **影视单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-cinema.ycplugin`
- **红果短剧单插件直链**：`https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-hongguo.ycplugin`

网盘插件使用 yc1 的 `cloud` 类型，最低插件兼容版本为 `1.6.51`。123 云盘、Google Drive、OneDrive 和 pCloud 另需 `1.6.52` 及 `cloud.oauth2` 第 1 版，请使用自己的应用注册信息或平台允许的授权凭据。在插件市场选择「网盘」即可查看。原有 `video` 版网盘仍按网盘显示，同来源升级保留插件 ID。使用前请在设置中启用网盘。旧宿主请保留已安装的旧包，先升级应用。用 `node scripts/test_cloud_detail.mjs` 离线核对实际发布入口的分页、字幕缓存与异常响应。测试只使用合成目录和登录状态。

新版视频插件通过 `requiredCapabilities` 声明所需的 yc1 功能版本。YouTube、B站和抖音支持独立回复分页，人人视频显示最多 5 条回复预览。YouTube 的回复入口依赖当前视频和会话的短期分页信息，失效后请刷新评论。B站在能获取投稿总数时从投稿列表末尾读取最早作品。抖音未声明全量作品排序。

快手短视频与 TikTok 需要支持 `playback.webPage` 版本 1 的客户端。可在对应来源中粘贴分享文字、作品或作者链接，再选择打开官方页面。官网搜索、关注、评论、登录等由平台处理，结果取决于所在地区和账号权限。客户端不会将网页存为离线视频，也不会从官网读取登录凭据。快手直播仍由原来的独立插件提供。

**B站音乐**和 B站视频插件分别安装、独立登录。在音乐页输入关键词可搜索 B站音乐区，点播时默认播放第一 P。输入 BV 号可展开全部分 P，粘贴 `https://www.bilibili.com/video/BV…/?p=2` 可选中第二 P。歌单搜索按合集关键词查找投稿，详情按原站分 P 列出曲目，单段视频不会按时间戳拆歌。收藏夹按原站顺序读取前 500 个条目，仅列出有效视频。

播放时优先使用独立 AAC 音轨。选择无损或 Hi-Res 时，只有原站向当前账号提供 FLAC 才会切换，否则显示实际取得的 AAC 码率。没有可用独立音轨的投稿无法通过音乐插件收听。

**播客离线缓存**　音乐分类中的 11 个公开 RSS 播客插件会在 `play` 时重新核对当前单集。只有通过校验的公开整集音频附件才同时返回 `entitlement: 'full'` 和 `podcastEnclosure: true`。前者表示整集公开可听，后者标明音频来自该集的 RSS `enclosure`。支持离线缓存的客户端还需确认权限允许，并由用户主动选择缓存。歌曲、会员或付费内容、试听和普通网页链接不在此范围内。这两个字段均不授予转分发权。

离线运行 `python -B scripts/check_plugins.py` 校验清单、订阅和脚本摘要，运行 `node --test scripts/test_video_contract.mjs scripts/test_youtube.mjs` 检查模拟响应下的分页、排序和播放字段。真实站点的可用性需另行验证。

涉及登录的插件会在说明中区分游客、已登录的非会员和会员。通过站点验证只能恢复网页访问。会员内容、按次购买、创作者订阅、音画质量和地区限制以原站实际授权为准。请在对应插件中登录自己的账号，各插件独立保存会话。看剧 AI、午夜剧场和影视中的看剧 AI 线路优先使用网页会话，也可用已保存的本人账号自动登录。午夜剧场只有在插件设置中由本人开启年龄确认授权后才会同步一次，换号不会继承授权。哔咔使用插件设置内的本人账号或本机已有的专用账号。退出看剧 AI 后，重新网页登录可恢复自动登录。

国家智慧教育课程和教材各自保存登录状态。在对应插件中选择「网页登录」，进入[国家中小学智慧教育平台](https://basic.smartedu.cn/)，点击「登录」。完成验证并回到平台后，如果窗口未自动关闭，点击「完成」。课程按当前账号授权请求播放清单。教材登录后仍显示公开图片预览。退出仅清除当前插件的本地会话。

Twitch 支持网页登录。在 Twitch 插件中选择「网页登录」，进入 [Twitch](https://www.twitch.tv/login) 完成账号验证后同步会话。非会员登录后可查看关注中的开播主播并按账号权限请求受限频道，Turbo 或频道订阅会员权益以官方返回为准；退出仅清除当前插件的本地会话。

快看漫画、FlexTV、NetShort 和 ReelShort 只提供公开免费章节或分集，会员账号不会增加这些插件的可见目录。

| 插件名称 | 插件 ID | 类型 | 版本 | 来源文件 | 能力说明 |
| --- | --- | --- | --- | --- | --- |
| B站 | `com.yingchuan.video.bilibili` | 长视频 | `1.7.0` | `plugins/video-bilibili.ycplugin` | 游客可看公开投稿、番剧和直播。非会员登录后可同步历史、收藏、追番和播放进度。大会员可看账号获授权的番剧和画质，单独付费影片需另购。支持扫码登录、分 P、进度条章节看点、弹幕、字幕、评论和 DASH 双轨播放。支持充电专属标记、UP 主合集、投稿相关推荐和按分 P 查看 B 站提供的 AI 总结。支持确认后发弹幕、评论、点赞、投币和三连，可打开消息中心。 |
| YouTube | `com.yingchuan.video.youtube` | 长视频 | `1.0.16` | `plugins/video-youtube.ycplugin` | 游客可看公开视频和直播。非会员登录后可看订阅动态、历史和账号获准观看的视频。Premium 会员仍需另行加入频道才能看频道会员专享内容。支持章节分段、字幕、评论与 DASH/HLS 播放。 |
| 抖音 | `com.yingchuan.video.douyin` | 长视频 | `1.0.11` | `plugins/video-douyin.ycplugin` | 游客可看公开短视频和直播。非会员登录后可查看关注、喜欢、收藏、稍后再看和历史。会员专享内容须有对应账号授权，付费作品须另购。支持合集、视频章节断点、作者主页、评论和弹幕。 |
| 快手短视频 | `com.yingchuan.video.kuaishou` | 长视频 | `1.0.0` | `plugins/video-kuaishou.ycplugin` | 在快手官网浏览短视频、推荐、同城、小剧场、关注和直播。可粘贴分享整句、作者主页或作品 ID。关键词搜索、观看、评论与登录均在官网完成。 |
| TikTok | `com.yingchuan.video.tiktok` | 长视频 | `1.0.0` | `plugins/video-tiktok.ycplugin` | 粘贴 TikTok 视频、图文、合集或分享链接，输入 @账号、#话题 或关键词。支持官方静音播放器和公开作品、作者资料。推荐、探索、直播、搜索、评论和登录后操作均在官网完成。 |
| 影视 | `com.yingchuan.video.cinema` | 长视频 | `1.2.6` | `plugins/video-cinema.ycplugin` | 游客可搜片和使用公开线路。非会员登录后仅看剧 AI 线路使用该账号会话。会员权益不跨线路共享，插件会过滤标记为 VIP 的线路。支持影视筛选、每日放送、演员资料和线路优选。可复用网页会话或用已保存的本人账号自动登录。 可在详情页查看豆瓣预告片。 |
| 人人视频 | `com.yingchuan.video.renren` | 长视频 | `1.0.5` | `plugins/video-renren.ycplugin` | 游客可浏览剧集和网页端免费集。非会员登录后可同步收藏、历史和进度。会员只能看网页版对该账号开放的集数和画质，版权限制仍适用。支持扫码登录、多季选集、弹幕和评论。 |
| 虎牙直播 | `com.yingchuan.video.huya` | 直播 | `1.0.5` | `plugins/video-huya.ycplugin` | 虎牙直播免登录源：热门/分区房间、全部分区导航、关键词搜索、房间详情与多 CDN 多线路 FLV/HLS 拉流（纯 MD5 签名）。 |
| 斗鱼直播 | `com.yingchuan.video.douyu` | 直播 | `1.0.7` | `plugins/video-douyu.ycplugin` | 斗鱼直播免登录源：热门/分区房间、分区导航、关键词搜索、房间详情与多清晰度 FLV 拉流（getEncryption + getH5PlayV1 纯 MD5 签名）。 |
| 网易CC直播 | `com.yingchuan.video.cc` | 直播 | `1.0.6` | `plugins/video-cc.ycplugin` | 网易CC直播免登录源：热门/游戏分区、关键词本地检索、房间详情与蓝光/超清/高清/标清多清晰度 HLS 拉流。 |
| 红果短剧 | `com.yingchuan.hongguo` | 短剧 | `2.0.36` | `plugins/shortdrama-hongguo.ycplugin` | 游客可浏览免费短剧、漫画和小说。非会员扫码登录后可同步收藏、历史和播放进度。会员与非会员使用相同的插件功能，仅展示平台授权内容。支持榜单、搜索、多季切换和弹幕。 |
| 网易云音乐 | `com.yingchuan.music.netease` | 音乐 | `1.2.0` | `plugins/music-netease.ycplugin` | 游客可搜歌、搜歌单，浏览官方榜单、分类歌单、新歌、新碟、热门歌手、电台节目与只读评论。非会员登录后可同步红心、管理云歌单、浏览音乐云盘与听歌排行、使用日推和私人 FM。支持在客户端选择上报实际听歌记录。黑胶会员曲目和音质以账号授权为准，付费专辑需另购。支持扫码登录、完整歌单曲目、歌手简介、专辑和歌词翻译。 |
| QQ 音乐 | `com.yingchuan.music.qq` | 音乐 | `1.1.0` | `plugins/music-qq.ycplugin` | 游客可搜歌、搜歌单，浏览榜单、分类歌单、新歌速递、新碟上架、热门歌手及歌手/专辑详情。非会员登录后可查看账号资料，播放开放曲目或试听。会员曲目及无损音质以 QQ 音乐授权为准，数字专辑可能需另购。支持歌词翻译。 |
| 酷狗音乐 | `com.yingchuan.music.kugou` | 音乐 | `1.1.0` | `plugins/music-kugou.ycplugin` | 游客可搜歌、搜歌单，浏览榜单、推荐歌单、新歌速递与歌词。非会员登录后可查看账号资料，按授权播放免费曲目或试听。会员可用音质和完整曲目以酷狗返回为准，数字专辑可能需另购。 |
| 汽水音乐 | `com.yingchuan.music.qishui` | 音乐 | `1.0.4` | `plugins/music-qishui.ycplugin` | 游客可浏览热榜和公开歌单。非会员扫码或网页登录后可同步云歌单、播放账号可听曲目。会员可听范围和音质以汽水音乐返回为准。支持歌词。 |
| YouTube Music | `com.yingchuan.music.ytmusic` | 音乐 | `1.0.1` | `plugins/music-ytmusic.ycplugin` | 游客可搜歌、查榜单和歌词。非会员登录后可请求需要账号的曲目。Premium 会员的音质和完整播放权限以平台返回为准，地区和版权限制仍适用。支持推荐歌单与歌单详情。自动校验已保存的原站会话。 |
| 全平台音乐 | `com.yingchuan.music.catalog` | 音乐 | `1.1.1` | `plugins/music-catalog.ycplugin` | 免登录聚合网易云/QQ/酷狗/汽水四平台搜歌、搜歌单、热榜、分类歌单、新歌速递、新碟上架、热门歌手、歌手/专辑详情、歌词与直连播放，同时兼容洛雪自定义音源（.js）解析无损直链 |
| 喜马拉雅 | `com.yingchuan.music.ximalaya` | 音乐 | `1.0.3` | `plugins/music-ximalaya.ycplugin` | 游客可搜索专辑和收听公开单集。非会员登录后可同步订阅专辑、请求已购单集。会员仅可收听授权范围内的声音，单独付费专辑需另购。支持扫码登录、榜单、选集和单集文稿。 |
| B站音乐 | `com.yingchuan.music.bilibili` | 音乐 | `1.0.1` | `plugins/music-bilibili.ycplugin` | 游客可搜投稿和合集、浏览音乐榜和新歌速递，输入 BV 号或视频链接可按分 P 收听。非会员登录后可只读浏览本人创建的收藏夹。支持扫码和网页登录，会员音质与付费内容以账号授权和原站返回的独立音轨为准。 |
| 包子漫画 | `com.yingchuan.comic.baozimh` | 漫画 | `1.0.3` | `plugins/comic-baozimh.ycplugin` | 游客可搜漫画、读公开章节。非会员登录后可在当前站点请求限登录章节。会员仍需原站返回章节图片，镜像之间不共享登录状态。自动复用本站有效会话。 |
| MangaDex | `com.yingchuan.comic.mangadex` | 漫画 | `1.0.1` | `plugins/comic-mangadex.ycplugin` | MangaDex 官方公开 API · 仅全年龄/轻度分级 · 中文与英文章节 |
| Pixiv | `com.yingchuan.hp.pixiv` | 漫画 | `1.0.6` | `plugins/hp-pixiv.ycplugin` | 游客可看全年龄排行、搜索和多页作品。非会员登录后可查看原站向账号开放的限登录作品。会员也受作者公开范围和账号分级设置限制，付费赞助另计。自动校验已保存的原站会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 番茄小说 | `com.yingchuan.novel.fanqie` | 小说 | `1.0.4` | `plugins/novel-fanqie.ycplugin` | 游客可搜书、读免费章节。非会员登录后仅网页目录和正文请求使用原站会话。会员专享或仅限原站 App 的章节不保证可读。自动复用本站有效会话。 |
| 七猫免费小说 | `com.yingchuan.novel.qimao` | 小说 | `1.0.2` | `plugins/novel-qimao.ycplugin` | 七猫免费小说官网（qimao.com）正版小说源：男女频榜单、全部分类书库、搜索、详情、目录与正文阅读 |
| 哔哩轻小说 | `com.yingchuan.novel.bilinovel` | 小说 | `1.0.3` | `plugins/novel-bilinovel.ycplugin` | 哔哩轻小说（bilinovel.com）中文轻小说源：排行榜、分类文库、搜索、分卷目录、自动拼接分页章节与插图 |
| 维基文库 | `com.yingchuan.novel.wikisource` | 小说 | `1.0.2` | `plugins/novel-wikisource.ycplugin` | 维基文库（zh.wikisource.org）公共领域中文古籍与古典名著阅读源，官方 MediaWiki API，自动简体中文转换 |
| 夸克网盘 | `com.yingchuan.cloud.quark` | 网盘 | `1.2.0` | `plugins/cloud-quark.ycplugin` | 夸克网盘 yc1 插件：扫码或 Cookie 登录、目录浏览与子文件夹下钻、盘内搜索、同目录及 Subs 子目录外挂字幕自动挂载，以及原画并发分块加速与云端多清晰度播放。 支持只读浏览 TVBox 分享。 |
| UC网盘 | `com.yingchuan.cloud.uc` | 网盘 | `1.2.0` | `plugins/cloud-uc.ycplugin` | UC网盘 yc1 插件：UC 浏览器扫码或 Cookie 登录、多级子文件夹下钻与搜片、原画并发分块预取加速与云端多清晰度转码、同目录及 Subs 子目录外挂字幕自动挂载。 支持只读浏览 TVBox 分享。 |
| 百度网盘 | `com.yingchuan.cloud.baidu` | 网盘 | `1.2.0` | `plugins/cloud-baidu.ycplugin` | 百度网盘 yc1 插件：百度网盘 App 扫码或 Cookie 登录、多级目录浏览与全盘搜索、原画 dlink/PCS 直链并发分块加速与 M3U8 转码播放、同目录及 Subs 子目录外挂字幕自动挂载。 支持只读浏览 TVBox 分享。 |
| 阿里网盘 | `com.yingchuan.cloud.aliyun` | 网盘 | `1.2.0` | `plugins/cloud-aliyun.ycplugin` | 阿里网盘 yc1 插件：阿里云盘 App 扫码或 refresh_token 登录、资源盘/备份盘多级目录浏览与搜片、原画并发分块加速与云端多清晰度转码、内嵌/同目录及 Subs 子目录外挂字幕挂载。 支持只读浏览 TVBox 分享。 |
| 115网盘 | `com.yingchuan.cloud.115` | 网盘 | `1.2.0` | `plugins/cloud-115.ycplugin` | 115网盘 yc1 插件：115 App 扫码或 Cookie 登录、多级目录浏览与文件搜索、原画 RSA/XOR 加密直链解析（并发分块预取）与云端转码多清晰度、同目录及 Subs 子目录外挂字幕自动挂载。 支持只读浏览 TVBox 分享。 |
| 天翼云盘 | `com.yingchuan.cloud.189` | 网盘 | `1.2.0` | `plugins/cloud-189.ycplugin` | 扫码登录天翼云盘，浏览个人云与家庭云，搜索影片、挂载目录、播放原画和匹配同目录及 Subs 子目录字幕。 支持只读浏览 TVBox 分享。 |
| 移动云盘 | `com.yingchuan.cloud.139` | 网盘 | `1.2.0` | `plugins/cloud-139.ycplugin` | 中国移动云盘个人空间。网页登录后可浏览、搜索、挂载和播放，自动匹配同目录及 Subs 子目录字幕。 支持只读浏览 TVBox 分享。 |
| 123 云盘 | `com.yingchuan.cloud.123pan` | 网盘 | `1.2.0` | `plugins/cloud-123pan.ycplugin` | 授权后浏览个人文件、挂载目录和播放原画。原画流量不足时可选择已就绪转码。 支持只读浏览 TVBox 分享。 |
| Google Drive | `com.yingchuan.cloud.googledrive` | 网盘 | `1.2.0` | `plugins/cloud-googledrive.ycplugin` | 浏览个人云盘、与我共享和共享云端硬盘。支持私有文件和字幕的授权播放。 |
| OneDrive | `com.yingchuan.cloud.onedrive` | 网盘 | `1.2.0` | `plugins/cloud-onedrive.ycplugin` | 通过 Microsoft Graph 授权浏览、搜索和挂载文件，使用短期预授权地址播放。 |
| pCloud | `com.yingchuan.cloud.pcloud` | 网盘 | `1.2.0` | `plugins/cloud-pcloud.ycplugin` | 授权后按账号区域浏览、搜索和挂载目录，播放原画并匹配同目录及 Subs 子目录字幕。 |

### 分类扩展常规插件（归类于对应分类订阅）

| 插件名称 | 插件 ID | 类型 | 所属订阅 | 版本 | 来源文件 |
| --- | --- | --- | --- | --- | --- |
| 看剧AI | `com.yingchuan.video.kanju` | 长视频 | `subscriptions/film-tv.json`（映川 · 影视） | `1.0.6` | `plugins/video-kanju.ycplugin` |
| SUB影视 | `com.yingchuan.shortdrama.subvod` | 短剧 | `subscriptions/short-drama.json`（映川 · 短剧） | `1.1.7` | `plugins/shortdrama-subvod.ycplugin` |
| 短剧TV | `com.yingchuan.shortdrama.duanjutv` | 短剧 | `subscriptions/short-drama.json`（映川 · 短剧） | `1.1.0` | `plugins/shortdrama-duanjutv.ycplugin` |
| 短剧剧 | `com.yingchuan.shortdrama.duanjujui` | 短剧 | `subscriptions/short-drama.json`（映川 · 短剧） | `1.0.3` | `plugins/shortdrama-duanjujui.ycplugin` |
| 古腾堡书库 | `com.yingchuan.novel.gutenberg` | 小说 | `subscriptions/novel.json`（映川 · 小说） | `1.0.1` | `plugins/novel-gutenberg.ycplugin` |

### 公开站源

下列插件随对应的分类订阅更新。快手直播在影视分类。已添加分类订阅的用户可刷新订阅再选择新插件。搜索范围随各站公开目录而定，短剧只列出已确认免费的集数。

| 名称 | 客户端标签 | 插件 | 范围 |
| --- | --- | --- | --- |
| AcFun | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-acfun.ycplugin) | 游客可浏览全站榜单、番剧剧场、10 大一级分区及 59 个细分二级子分区与视频搜索。非会员扫码或网页登录后可同步账号会话并观看开放内容；会员专享番剧与画质以原站账号授权为准。支持分 P 弹幕、多清晰度线路、评论与楼中楼，以及作者空间作品排序。 |
| 网易公开课 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-open163.ycplugin) | 按名校、学科和专题浏览公开课，支持课程搜索、分页和公开分集。 |
| 央视网新闻联播 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-cctv.ycplugin) | 按央视栏目分组浏览和翻页，支持在最近一百条新闻联播标题和简介中检索。 |
| Blender 社区视频 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-blender.ycplugin) | Blender 官方 PeerTube 公开授权视频，支持热门、最新、实例分类与搜索。 |
| 快手直播 | 直播 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/live-kuaishou.ycplugin) | 公开推荐和游戏分区直播，支持分区翻页和首页房间搜索。 |
| ReelShort | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-reelshort.ycplugin) | 繁中推荐短剧与片名搜索，仅列出公开免费集。 |
| NetShort | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-netshort.ycplugin) | 简中首页搜索与免费分集，仅解析当前未锁定的公开集。 |
| 17K小说 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-17k.ycplugin) | 首页选书、男女生分类书库翻页、首页书名过滤、公开目录及章节阅读。 |
| 纵横中文网 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-zongheng.ycplugin) | 按原站题材浏览分类书目，支持首页书名搜索和官方免费章节。 |
| 读书网国学 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-dushu.ycplugin) | 按国学部类翻页，支持首页书目检索、古籍篇章目录与正文。 |
| Standard Ebooks | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-standardebooks.ycplugin) | 按原站题材和书名翻页检索，按单页版章节结构分章阅读。 |
| 故事FM | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-storyfm.ycplugin) | 公开播客的最新节目、分页合辑、标题搜索和单集解析，排除标注为显式内容的节目。 |
| 咚漫 | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-dongman.ycplugin) | 支持连载、完结、每周排期和题材分类，提供书名检索与公开章节。 |
| LINE WEBTOON | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-webtoon.ycplugin) | 繁中每日更新、每周排期、完结作品和题材目录，支持书名搜索和公开章节。 |
| 快看漫画 | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-kuaikan.ycplugin) | 官网书目与公开免费话，仅显示免登录且未锁定的章节。 |
| xkcd | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-xkcd.ycplugin) | 按日期翻页及标题检索，每期一话，含作者注释。 |
| 中国新闻网 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-chinanews.ycplugin) | 中新视频精选、最新、新闻分类翻页和特色栏目，支持首页标题搜索。 |
| CGTN 视频 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-cgtn.ycplugin) | CGTN 视频栏目、专题和精选节目，支持视频页标题搜索。 |
| NASA 视频库 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-nasa.ycplugin) | 支持全部公开视频翻页、航天与天文专题、视频检索与多档 MP4。 |
| FlexTV | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-flextv.ycplugin) | 繁中首页作品与目录内搜索。仅列出站方标为免费且价格为零的分集，播放时重新核对。 |
| 轻之文库 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-linovel.ycplugin) | 按热度和题材浏览书库，支持前两页书名搜索，按卷读取公开章节。 |
| 古文岛 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-guwendao.ycplugin) | 支持经史子集各门类翻页、首页书目检索和公开古籍阅读。 |
| 晋江免费文库 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-jjwxc.ycplugin) | 免费文库当前推荐、短篇作品分页、首页书名过滤和公开章节。 |
| 硅谷101 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-sv101.ycplugin) | 公开播客单集、标题搜索、最新节目与分页合辑，过滤标为显式内容的单集。 |
| 声东击西 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-shengdongjixi.ycplugin) | 公开播客单集、标题搜索、最新节目与分页合辑，过滤标为显式内容的单集。 |
| 津津乐道 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-jjld.ycplugin) | 公开播客单集、标题搜索、最新节目与分页合辑，过滤标为显式内容的单集。 |
| 小辣椒与萝卜头 | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-peppercarrot.ycplugin) | David Revoy 和社区创作的简中漫画，按集浏览官方分页。 |
| 新华网视频 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-xinhua.ycplugin) | 浏览新华视频首页、健康解码、逐梦苍穹、全球连线等公开栏目与专题。检索首页标题，播放原站直接提供的视频。 |
| 香港电台电视 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-rthk.ycplugin) | 按频道和节目浏览港台电视，翻页查看重温分集，搜索鏗鏘集最新各期。播放受地区和重温期限制。 |
| 看看新闻 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-knews.ycplugin) | 精选新闻、已结束的直播回看和看电视各栏目最新一期及片段。仅检索精选标题，预告不列作可播放视频。 |
| CCC 技术演讲 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-ccctalks.ycplugin) | 按会议浏览 media.ccc.de 的公开演讲目录，支持旧版演讲编号。搜索最近一届会议，播放有公开 MP4 录像的场次。 |
| ABC News 澳大利亚 | 直播 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/live-abcnews.ycplugin) | 澳大利亚 ABC 新闻频道官方英语直播。部分节目受地区和时段限制。 |
| 熊猫频道 | 直播 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/live-ipanda.ycplugin) | 按地点浏览和检索官网直播机位，实际开播状态、地区和时段以频道授权为准。 |
| 畅读热剧 MoboReels | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-moboreels.ycplugin) | 按繁中分类翻页，按标题检索原站搜索结果。游客仅可看网页明确标为免费且未锁定的分集。未接入会员和付费解锁。 |
| 汉典古籍 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-zdic.ycplugin) | 按经史子集及各部标签浏览古籍，标题检索限精选。按卷次排序，保留序和附录。 |
| 数位经典 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-chineseclassic.ycplugin) | 浏览数位经典的近期发布、部落格和最新內容中的篇章。标题检索限近期发布首页，只读取公开网页正文。 |
| Melolo 小说 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-melolo.ycplugin) | 按全部小说和题材浏览英文书库，按原站页码翻页，检索推荐书名。仅阅读公开网页章节。 |
| Kakuyomu | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-kakuyomu.ycplugin) | 分长篇、短篇和全部篇幅浏览各题材的日、周、月、年及累计榜，搜索综合长篇周榜首页，阅读公开章节。 |
| 小説家になろう | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-syosetu.ycplugin) | 浏览综合、连载、完结、短篇、题材、异世界转生及关注榜。按综合日榜首页标题搜索，阅读公开正文。 |
| 塔读文学 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-tadu.ycplugin) | 浏览男女频推荐、榜单和书库题材、状态、字数及排序。搜索男频首页书名，只读取明确允许游客访问的正文。 |
| 少数派播客 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-sspai.ycplugin) | 数码与生活访谈。按合辑浏览及搜索公开节目，过滤标记为 explicit 的单集和非 HTTPS 音频。 |
| 字谈字畅 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-typechat.ycplugin) | 中文字体和排印访谈。按合辑浏览及搜索公开节目，过滤标记为 explicit 的单集和非 HTTPS 音频。 |
| The Changelog | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-changelog.ycplugin) | 英语软件开发访谈。按合辑浏览及搜索公开节目，过滤标记为 explicit 的单集和非 HTTPS 音频。 |
| The Oatmeal | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-oatmeal.ycplugin) | 英文漫画。最新、热门和旧版归档，按标题检索公开漫画目录，排除外站、博客与游戏链接。 |
| Penny Arcade | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-pennyarcade.ycplugin) | 英文漫画。历年归档、年度逐期阅读和近期标签，使用原站漫画搜索。按年份从首篇顺序翻页。 |
| Girl Genius | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-girlgenius.ycplugin) | 英文漫画。按卷、场景和年份查阅，另可逐期回溯连载。前十二卷共用原站书封，支持场景名和八位日期检索。 |
| War and Peas | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-warandpeas.ycplugin) | 英文漫画，提取官网文章中的公开漫画页，按页浏览并检索首页标题。 |
| Existential Comics | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-existential.ycplugin) | 英文漫画，按日期倒序浏览和标题搜索。含原站五个主题，保留英文版多图顺序。 |
| tagesschau24 | 直播 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/live-tagesschau.ycplugin) | 德国公共电视新闻频道官方直播，播放取决于所在地区。 |
| Weathernews 日本天气 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-weathernews.ycplugin) | 日本七个地区的最新天气短片，按地区搜索。固定地址滚动更新。 |
| 廉政行动 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-icac.ycplugin) | 香港廉政公署自托管的廉政行动 2019 和 2022 两季，可按季名搜索。 |
| 南粤清风微短剧 | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-gdjct.ycplugin) | 按剧名搜索，合并同剧各集并按集序播放。仅收录南粤清风视频栏目标题标明微短剧的正片。 |
| 广州廉洁文化微短剧 | 短剧 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/shortdrama-gzjjjc.ycplugin) | 按剧名搜索，合并同剧各集并按集序播放。收录广州廉洁文化微短剧专题。 |
| 格林童话中文版 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-grimm.ycplugin) | 以中文正文目录为准，含最美丽的童话和字母顺序。仅有外语入口的篇目不列入，支持中文标题搜索。 |
| 古诗集古文典籍 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-gushiji.ycplugin) | 按原站典籍总目录和篇章顺序阅读，支持书名及作者检索。 |
| 无知无用 Noledge | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-noledge.ycplugin) | 无知无用 Noledge公开播客，按订阅顺序分组合辑，可检索全部普通单集。排除原站标为 explicit 的单集。 |
| 新新人类 Pixel Perfect | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-pixelperfect.ycplugin) | 新新人类 Pixel Perfect公开播客，按订阅顺序分组合辑，可检索全部普通单集。排除原站标为 explicit 的单集。 |
| 捕蛇者说 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-pythonhunter.ycplugin) | 捕蛇者说公开播客，按订阅顺序分组合辑，可检索全部普通单集。排除原站标为 explicit 的单集。 |
| 拆盒子 | 音乐 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/music-watchoutside.ycplugin) | 拆盒子公开播客，按订阅顺序分组合辑，可检索全部普通单集。排除原站标为 explicit 的单集。 |
| 青空文库夏目漱石 | 小说 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/novel-aozora.ycplugin) | 夏目漱石公开作品，支持日文标题检索及旧编码 XHTML 正文阅读。仅含该作者的公开作品目录。 |
| PHD Comics | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-phdcomics.ycplugin) | 按归档日期倒序，检索英文标题。收录有正文图的条目，保留多图顺序，排除纯视频和交互页。 |
| 国家智慧教育教材 | 漫画 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/comic-smartedu.ycplugin) | 支持国家中小学智慧教育平台网页登录。插件不区分会员和非会员，游客和登录用户均可按学段、年级、学科、版别和册次检索教材，阅读公开图片预览。完整 PDF 请在原站阅读。 |
| 荐片 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-jianpian.ycplugin) | 荐片 H5 首页、Netflix、电影、电视剧、短剧、动漫、综艺、纪录片和周榜。在筛选中选择片库或频道栏目，支持专题与分页搜索。游客可用，仅提供支持的公开线路，会员及付费内容不提供。 |
| TED | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-ted.ycplugin) | 按发布日期浏览 TED 精选演讲，按标题或英文网址中的讲者名搜索。仅播放详情页提供公开 HLS 的演讲。 |
| 凤凰新闻 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-ifeng.ycplugin) | 凤凰视频分类与凤凰卫视频道，支持检索两个首页的视频标题。 |
| 澎湃新闻 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-thepaper.ycplugin) | 澎湃新闻视频推荐、锋线视频、时政湃和 World湃公开点播。搜索仅匹配三个栏目最新一页的标题。 |
| 国家智慧教育课程 | 长视频 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/video-smartedu.ycplugin) | 游客可检索分册、查看课时和播放公开课程。支持国家中小学智慧教育平台网页登录。插件不区分会员和非会员，登录后按账号授权请求播放清单。需专用播放器的课时请在原站观看。 |
| Twitch | 直播 | [单独导入](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/plugins/live-twitch.ycplugin) | 游客可浏览热门直播、多语言及游戏分区、搜索主播或分区并观看公开直播（匿名单分区约 30 条，含服务端贴片广告）。支持 Twitch 网页登录；非会员登录后可查看关注中的开播主播并按账号权限观看受限频道；Turbo 或频道订阅会员按官方账号权益免广告及观看订阅专享内容。 |

### 阅读、工具与直播清单

桌面端和 Android 可单独导入下列阅读和工具插件。为保持 iOS 对分类订阅的兼容性，这些插件不写入通用订阅。

- [线报酷优惠榜](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-xianbao.ycplugin) 按[线报酷](https://new.xianbao.fun/docs/api)的 13 个时间段查榜，单榜取前 30、50、100 或 300 条。另可查看生活权益前 100 项、好单频道和优惠搜索前 20 条。支持按价格区间查询，复制好单或微博线报编号可查价格判断。免单可能需要抽奖或完成任务，未标价不代表零元。
- [AI 羊毛与免费额度](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-aiwelfare.ycplugin) 用 [AI 羊毛牧场](https://ai-yangmao.com/)的公开接口查低门槛、免付费及即将截止的权益。免付费列表每页最多 50 条，按返回偏移量继续查。可按关键词查前 20 条，复制权益编号查看活动步骤和原始依据。注册、地区和资格要求以官方页面为准。
- [惠报雷达优惠查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-huibao.ycplugin) 按咖啡奶茶、话费流量、地方消费券、平台红包、银行支付、AI 和电商专题或关键词向[惠报雷达](https://hbradar.ran9lab.com/skills/)查询前 10 条摘要。用活动编号查说明。查询用只读的 POST 请求，不提交订单。活动可能含推广或抽奖。
- [百度热搜榜](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-baidutop.ycplugin) 读取[百度热搜](https://top.baidu.com/board?tab=realtime)的实时、文娱、民生、财经、体育、国际、小说、电影和电视剧榜。按默认榜页原序列出标题，保留置顶项。
- [Readhub 热榜与知乎日报](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-headlines.ycplugin) 列出 [Readhub](https://readhub.cn/) 的 24 小时榜、热门话题、当期早报、AI、科技、财经、医疗和汽车频道首屏标题，以及[知乎日报](https://daily.zhihu.com/)首页的最新标题。详情和后续分页请到原站查看。
- [应用与开发热榜](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-hotlist.ycplugin) 展示中国区 App Store 免费与付费榜各前 50 项、[GitHub Trending](https://github.com/trending) 今日、本周、本月的仓库路径，以及 Hacker News 首页标签下按相关性排列的前 30 项。免费排行包含长期免费应用和内购应用。
- [每日一言、诗词与英语](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-daily.ycplugin) 在工具里按需刷新[古诗词](https://gushi.ci/)、[一言](https://hitokoto.cn/)和[金山词霸每日一句](https://open.iciba.com/index.php?c=wiki)。可查指定日期的英语、中文维基百科精选历史事件与香港天文台农历。先确认公历日期有效，原站可能顺延无效日期。
- [软件限免与优惠资讯](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-deals.ycplugin) 在阅读里添加反斗限免全站与网络分类、AI 羊毛牧场、免费资源网络社群、V2EX 免费赠送、Giveaway of the Day 软件与游戏、HotUKDeals 英国优惠。不同分类可能重合，历史文章可能已过期。
- [游戏赠送与折扣榜](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-gameoffers.ycplugin) 订阅 [GamerPower](https://www.gamerpower.com/) 的热门游戏赠送及 PC、Steam、Epic、GOG 分类，另有 [CheapShark](https://www.cheapshark.com/) 的 Steam 美元折扣前 20 项。打开原文核实地区、时限和实际售价。暂无活动时列表可以为空，已读记录可能保留旧活动。
- [Steam 免费游戏查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-steam.ycplugin) 可浏览免费游玩游戏、输入名称搜索，或查现价为零且折扣为 100% 的限时全免游戏。仅列出 [Steam 中国区搜索](https://store.steampowered.com/search/?category1=998&maxprice=free&l=schinese&cc=cn)首屏符合条件的游戏名。免费游玩可能含内购，限时活动是否可保留以商店条款为准。
- [Epic 免费游戏查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-epic.ycplugin) 展示[商城免费游戏](https://store.epicgames.com/zh-CN/free-games)的中国区本期活动与预告。时间采用 UTC，北京时间加 8 小时。切换时可能有缓存延迟，无活动时段的条目不计入限免。常驻免费榜单可从工具内复制官方地址查看。
- [Steam 与 Epic 游戏动态](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-games.ycplugin) 在阅读模块添加并刷新。Steam 免费游玩精选从搜索前 50 项中筛选，Epic 限免日程标注北京时间。另含 Steam 新闻、Dota 2 与 CS2 公告。历史订阅可能包含已过期活动，点原文到商店核对价格和领取条件。
- [1905 电影网影片库](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-cinema.ycplugin) 提供[电影资料订阅](https://www.1905.com/rss.php?rssid=73)的简介和影片链接，时间按资料更新记录。
- [科技与开发者社区](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-techplus.ycplugin) 收录博客园首页与新闻、钛媒体、量子位和 Hacker News。钛媒体取正文首张有效配图，排除通用插图。Hacker News 先打开讨论页。
- [GitHub 版本查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-github.ycplugin) 输入公开仓库的所有者和仓库名，查询最新正式版或最近 10 次发布，附标签、发布时间与发布页地址。匿名请求受 [GitHub 配额](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api)限制。
- [TVmaze 追剧日历](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-tvmaze.ycplugin) 先搜剧名，核对首播日期和语言后复制编号查下一集。中文无结果时可尝试原名。日期按原播出地区展示，数据由 [TVmaze](https://www.tvmaze.com/api) 按 CC BY-SA 提供。
- [中文维基百科](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-wikipedia.ycplugin) 使用关键词检索最多 10 个条目和原文链接，访问取决于所在网络。
- [Stack Overflow 与 Hacker News](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-devsearch.ycplugin) 分别向 [Stack Exchange](https://api.stackexchange.com/docs/advanced-search) 和 [Algolia](https://hn.algolia.com/api) 发送关键词，查看最多 10 条技术问答或文章索引。社区提交的外部地址请自行核对。
- [App Store 应用查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-appstore.ycplugin) 按应用名查中国区 iPhone 应用的版本、开发者、系统要求、更新时间和商店链接，仅展示文字资料，最多 10 项。
- [新闻与书影音热评](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-daily.ycplugin) 收录[中新网](https://www.chinanews.com.cn/rss/)的要闻、国际、财经、社会、东西问、文化、体育、教育和生活，另有[联合国中文新闻](https://news.un.org/feed/subscribe/zh/news/all/rss.xml)及豆瓣热门影评、书评和乐评。安装后在阅读模块添加插件订阅并刷新，点原文查看完整内容。只看新闻和文化生活时，Android 可改用 [新闻 OPML](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/feeds/daily.opml) 导入前两组，避免与插件重复。豆瓣热评由插件清理摘要格式，封面加载取决于原站访问限制。
- [放假与调休](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-calendar.ycplugin) 可直接查今天是否上班、下个节假日和下个工作日，也可输入年份查看中国内地放假与补班清单。当天及后续日期来自 [Timor](https://timor.tech/api/holiday)，年份发送至 jsDelivr 获取 [holiday-cn](https://github.com/NateScarlet/holiday-cn) 数据，普通周末不单列。
- [城市天气与空气质量](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-weather.ycplugin) 将城市名发送至 [wttr.in](https://github.com/chubin/wttr.in) 查询当前天气、三日预报和日出日落。核对匹配地点后，可将经纬度填入另一个工具，向 [Open-Meteo](https://open-meteo.com/en/docs/air-quality-api) 查询 CAMS 空气质量估算值和紫外线指数。
- [Bangumi 新番放送表](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-bangumi.ycplugin) 按星期列出[每日放送](https://bgm.tv/calendar)。复制条目编号，在「番剧条目查询」中查看封面、简介、首播日期、集数与评分。查询编号发送至 Bangumi，只提供公开资料。
- [中文阅读插件](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-reading.ycplugin) 提供 17 份 RSS 和 Atom。进入阅读模块添加插件订阅并刷新。Android 也可下载 [阅读 OPML](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/feeds/reading.opml) 批量导入其中 16 份。V2EX 仅在阅读插件中提供。两种方式任选其一可避免重复。
- [音乐、短剧与频道发现](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-discovery.ycplugin) 在阅读模块显示 Audius、酷我音乐、街声、Radio Browser 的目录、ShortMax 繁中剧目以及 Telegram News 和 Solidot 的公开消息。点原文前往官方页面。该插件不提供音乐流、ShortMax 站内播放和私有频道同步。
- [iTunes 音乐资料](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-itunes.ycplugin) 可按歌手或专辑名检索香港区专辑，复制专辑编号后查询曲目。查询词发给 Apple，结果提供原站链接，不提供歌曲播放。
- [实用查询](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-query.ycplugin) 提供地名坐标、实况天气、汇率和 ISBN 图书查询。也可按书名或作者查前 5 条 Open Library 书目，查看作者、首版年份和作品编号。数据来自 [Open-Meteo](https://open-meteo.com/)、[Frankfurter](https://frankfurter.dev/) 和 [Open Library](https://openlibrary.org/)。执行查询时会把输入发送到对应服务。
- [产品与技术阅读](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-product.ycplugin) 虎嗅、人人都是产品经理和 AWS 中文博客。读取公开订阅，全文或摘要以原站提供为准。
- [萌典](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-moedict.ycplugin) 查询繁体中文词语的读音、释义和例句。输入词会发送到萌典。
- [FreeToGame 游戏资料](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-freetogame.ycplugin) 按平台、类型或多标签筛选 FreeToGame 游戏，输入编号查询简介和系统要求。不提供游戏下载。
- [中文科技阅读](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-techcn.ycplugin) 爱范儿、cnBeta 中文业界资讯、菜鸟教程、云风的 BLOG、微软中国新闻中心。按每份公开订阅的当前窗口阅读和检索，只有摘要时可打开原文。
- [海外科技与教育](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/rss-techworld.ycplugin) Obsidian Blog、Arch Linux News、OMG! Ubuntu、TechCrunch、Education Next。按每份公开订阅的当前窗口阅读和检索，只有摘要时可打开原文。
- [Free Dictionary](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-freedictionary.ycplugin) 查询英语单词的音标、词性、释义和用法。
- [香港天文台](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-hko.ycplugin) 查询香港九天天气、分区观测、本地预报及现行天气警告。
- [PokéAPI 物种资料](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-pokeapi.ycplugin) 按图鉴编号或英文名查询物种、多语名称和基础属性。
- [USGS 地震快讯](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/extensions/tool-usgs.ycplugin) 查看美国地质调查局全球近一小时及近一天的地震事件。
- [直播 M3U](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/feeds/live.m3u) 可在桌面端「TVBox / 直播」导入。含 17 路节目，覆盖宜昌、上虞、萧山、东莞、广州、江苏及兰州地方台，CGTN 英语和纪录频道、NHK WORLD-JAPAN、France 24 西班牙语、DW 三个语种及香港电台第二台。频道清单参考 IPTV-org 的[中国](https://github.com/iptv-org/iptv/blob/master/streams/cn.m3u)、[日本](https://github.com/iptv-org/iptv/blob/master/streams/jp.m3u)及[法国](https://github.com/iptv-org/iptv/blob/master/streams/fr.m3u)列表。DW 使用官方 720p 子清单，香港电台使用官方播出地址。部分频道非全天播出，香港电台为纯音频。

## 采集站与混合订阅（`subscriptions/*.json`）

<!-- source-inventory:start -->

| 分类 | 订阅地址 | 来源数 |
| --- | --- | ---: |
| 影视 | [subscriptions/film-tv.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/film-tv.json) | 65 |
| 短剧 | [subscriptions/short-drama.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/short-drama.json) | 0 |
| 小说 | [subscriptions/novel.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/novel.json) | 0 |
| 音乐 | [subscriptions/music.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/music.json) | 0 |
| 漫画 | [subscriptions/comic.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/comic.json) | 0 |
| 未知 | [subscriptions/unknown.json](https://raw.githubusercontent.com/yingchuan-media/yingchuan-sources/v2/subscriptions/unknown.json) | 38 |

当前共 **103 项采集站来源，全部默认启用**。数量和检测清单从 6 份订阅 JSON 逐次生成，随来源新增、移除及名称变更更新。

<!-- source-inventory:end -->

`v2` 分支的六份分类订阅均采用映川 `yc1` 原生订阅结构（`{ "name", "plugins", "cms" }`），移除了旧版 `cache_time` / `api_site` 外层结构及客户端原生适配器来源：

- 影视分类同时收录长视频、直播和公开 MacCMS 采集接口。短剧分类提供扩展剧源，红果短剧保留在推荐订阅。
- `subscriptions/novel.json`、`subscriptions/music.json`、`subscriptions/comic.json` 分别收纳常规非 `18+` 小说、音乐、漫画 `yc1` 插件（与 `plugins/subscription.json` 共享引用，便于按需单独订阅）。
- 每项 `cms` 来源包含 `key`、`name`、`api`、`adult`（仅未知分类为 `true`）及可选公开 `detail` 地址，不再包含 `disabled`、`adapter` 或 `native` 字段。
- **[subscriptions/unknown.json](subscriptions/unknown.json)** 采用 `plugins + cms` 混合格式，在同一份订阅内同时提供 **90 个 `18+` 直连 `yc1` 插件**（长视频 50 项、音乐 2 项、短剧 13 项、漫画 18 项、小说 7 项）与未知/成人 MacCMS 采集站，完整插件清单如下：

| 插件名称 | 插件 ID | 类型 | 版本 | 来源文件 | 能力说明 |
| --- | --- | --- | --- | --- | --- |
| 123AV | `com.yingchuan.hp.av123` | 长视频 | `1.0.5` | `plugins/hp-av123.ycplugin` | JAV 视频，支持推荐、热门、搜索与 HLS 播放，支持 SubtitleCat 中文字幕自动匹配 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 51吃瓜网 | `com.yingchuan.hp.feed51cg` | 长视频 | `1.0.2` | `plugins/hp-feed51cg.ycplugin` | 51吃瓜图文视频资讯流，支持分类搜索、正文图文 AES 解密与内嵌多视频播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 634影视 | `com.yingchuan.video.tx634` | 长视频 | `1.1.4` | `plugins/video-tx634.ycplugin` | 634.tv：12 分区、排序筛选、搜索联想、多线路按码率择优 ｜ 18+ |
| 911爆料 | `com.yingchuan.video.911bl` | 长视频 | `1.0.14` | `plugins/video-911bl.ycplugin` | 911爆料：首页、今日大瓜、正文图文与多视频卡片、搜索和 HLS 播放。 |
| 91Porn | `com.yingchuan.video.91porn` | 长视频 | `1.0.20` | `plugins/video-91porn.ycplugin` | 游客可看公开列表和可用影片。非会员登录后可查看账号状态和原站开放的限登录影片。会员专属影片及观看次数以原站授权为准。自动复用本站有效会话。 |
| ASMR Gay | `com.yingchuan.hp.asmrgay` | 音乐 | `1.0.2` | `plugins/hp-asmrgay.ycplugin` | 同人音声归档站，支持分类浏览、搜索与多音轨在线播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| ASMR Moon | `com.yingchuan.hp.asmrmoon` | 音乐 | `1.0.2` | `plugins/hp-asmrmoon.ycplugin` | 多语种同人音声归档站，支持中/日/英分区、搜索与多音轨播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| ASMRHoney | `com.yingchuan.hp.asmrhoney` | 长视频 | `1.0.2` | `plugins/hp-asmrhoney.ycplugin` | ASMR 视频与音声合集站，支持分区筛选、搜索、多音轨与字幕播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| AV01 | `com.yingchuan.video.av01` | 长视频 | `1.0.7` | `plugins/video-av01.ycplugin` | AV01 视频直连插件：支持最新/热门/专题分类、制作商/女优/类别多维筛选、搜索、HLS 签名播放与 SubtitleCat 中文字幕自动匹配。 |
| CAM4 | `com.yingchuan.hp.cam4` | 长视频 | `1.0.4` | `plugins/hp-cam4.ycplugin` | 公开直播间 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| CamwhoresBay 亚洲录播 | `com.yingchuan.hp.camwhoresbay-recording` | 长视频 | `1.0.3` | `plugins/hp-camwhoresbay-recording.ycplugin` | 韩国、日本与中国主播录播，支持搜索和 MP4 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Eporner | `com.yingchuan.video.eporner` | 长视频 | `1.0.1` | `plugins/video-eporner.ycplugin` | Eporner · 官方公开 API · HLS + MP4 多画质 |
| EroASMR | `com.yingchuan.hp.eroasmr` | 长视频 | `1.0.3` | `plugins/hp-eroasmr.ycplugin` | 真人 ASMR 视频，支持浏览和搜索 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| FCJav | `com.yingchuan.video.fcjav` | 长视频 | `1.0.4` | `plugins/video-fcjav.ycplugin` | FCJav 直连视频插件：支持最新/去码/无码流出/素人等分类、搜索、多线路嵌入解包与 SubtitleCat 中文字幕自动匹配。 |
| Hanime.tv | `com.yingchuan.hp.hanime` | 长视频 | `1.0.4` | `plugins/hp-hanime.ycplugin` | 游客可浏览排行和多清晰度视频。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Hanime1 | `com.yingchuan.video.hanime1` | 长视频 | `1.0.3` | `plugins/video-hanime1.ycplugin` | 游客可浏览和播放公开动画。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| Hentai ASMR | `com.yingchuan.hp.hentaiasmr` | 长视频 | `1.0.2` | `plugins/hp-hentaiasmr.ycplugin` | 音声 / ASMR 站点，支持浏览、搜索、多音轨目录与字幕播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| HentaiHaven | `com.yingchuan.hp.hentaihaven` | 长视频 | `1.0.4` | `plugins/hp-hentaihaven.ycplugin` | 游客可搜索和播放公开动画。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| HQPorner | `com.yingchuan.video.hqporner` | 长视频 | `1.0.3` | `plugins/video-hqporner.ycplugin` | 游客可播放多画质视频。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| Iwara | `com.yingchuan.hp.iwara` | 长视频 | `1.0.4` | `plugins/hp-iwara.ycplugin` | 游客可按分级搜索和播放视频。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| iXXX | `com.yingchuan.hp.ixxx` | 长视频 | `1.0.5` | `plugins/hp-ixxx.ycplugin` | 游客可搜索和播放公开视频。登录入口用于网页验证，非会员可自动沿用原站已确认的年龄状态。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Jable | `com.yingchuan.video.jable` | 长视频 | `1.0.5` | `plugins/video-jable.ycplugin` | 游客可播放公开视频并匹配字幕。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| JASMR | `com.yingchuan.hp.jasmr` | 长视频 | `1.0.4` | `plugins/hp-jasmr.ycplugin` | 游客可搜索和收听公开音声。非会员登录后可请求限登录音轨。会员抢先听须有原站授权，仍标记为锁定的音轨无法播放。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| JavCT | `com.yingchuan.video.javct` | 长视频 | `1.0.2` | `plugins/video-javct.ycplugin` | JavCT 直连视频插件：支持有码/无码/中文字幕/素人分类、搜索、多线路嵌入解包与 SubtitleCat 中文字幕自动匹配。 |
| JAVGG | `com.yingchuan.video.javgg` | 长视频 | `1.0.10` | `plugins/video-javgg.ycplugin` | 游客可搜索、播放和匹配字幕。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| KoreanBJ.club 录播 | `com.yingchuan.hp.koreanbj-recording` | 长视频 | `1.0.4` | `plugins/hp-koreanbj-recording.ycplugin` | 游客可浏览热门录播。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Literotica Audio | `com.yingchuan.hp.literotica-audio` | 长视频 | `1.0.2` | `plugins/hp-literotica-audio.ycplugin` | Literotica 英文有声故事站，支持分类、搜索与音频在线播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| MissAV | `com.yingchuan.video.missav` | 长视频 | `1.0.8` | `plugins/video-missav.ycplugin` | 游客可播放公开视频并匹配字幕。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| myfans.jp | `com.yingchuan.hp.myfans` | 长视频 | `1.0.5` | `plugins/hp-myfans.ycplugin` | 游客可看公开图文和试看视频。非会员登录后可请求账号已获授权的内容。会员须订阅相应创作者或单独购买，原站只返回试看时仍为试看。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| PlayAV | `com.yingchuan.video.playav` | 长视频 | `1.0.2` | `plugins/video-playav.ycplugin` | PlayAV 直连视频插件：支持日本有码/无码/国产/欧美/动漫分类、搜索、HLS 播放与 SubtitleCat 中文字幕自动匹配。 |
| PopkonTV 录播 | `com.yingchuan.hp.popkontv-recording` | 长视频 | `1.0.3` | `plugins/hp-popkontv-recording.ycplugin` | 韩国主播录播，支持推荐、分页与 MP4 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Pornhub | `com.yingchuan.video.pornhub` | 长视频 | `1.0.2` | `plugins/video-pornhub.ycplugin` | Pornhub · HLS 1080P/720P/480P（需代理） |
| RedTube | `com.yingchuan.video.redtube` | 长视频 | `1.0.1` | `plugins/video-redtube.ycplugin` | RedTube · HLS + MP4 多画质（需代理） |
| Rule34Video | `com.yingchuan.hp.rule34video` | 长视频 | `1.0.3` | `plugins/hp-rule34video.ycplugin` | 同人动画与游戏角色短片，支持评分榜、搜索和多清晰度 MP4 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SinParty | `com.yingchuan.hp.sinparty` | 长视频 | `1.0.2` | `plugins/hp-sinparty.ycplugin` | 公开直播列表，支持热门房间浏览与 HLS 直播流播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SOOP | `com.yingchuan.hp.soop` | 长视频 | `1.0.6` | `plugins/hp-soop.ycplugin` | 游客可看公开直播。非会员登录后可按原站认证状态访问直播间。会员仍需对应主播的订阅权限，受分级限制的房间暂不支持。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SOOP 录播 | `com.yingchuan.hp.soop-recording` | 长视频 | `1.0.4` | `plugins/hp-soop-recording.ycplugin` | 游客可看公开录播。非会员登录后可请求原站认可认证状态的公开录播。会员专享、订阅及按次付费录播暂不支持。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SpankBang | `com.yingchuan.hp.spankbang` | 长视频 | `1.0.4` | `plugins/hp-spankbang.ycplugin` | 游客可搜索和播放公开视频。非会员登录后自动沿用原站已确认的年龄状态。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Stripchat 亚洲直播 | `com.yingchuan.hp.stripchat-asia` | 长视频 | `1.0.4` | `plugins/hp-stripchat-asia.ycplugin` | 亚洲区公开直播列表，支持在线 HLS 直播流播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SupJav | `com.yingchuan.hp.supjav` | 长视频 | `1.0.5` | `plugins/hp-supjav.ycplugin` | 游客可搜索和使用多线路及字幕。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Thumbzilla | `com.yingchuan.hp.thumbzilla` | 长视频 | `1.0.3` | `plugins/hp-thumbzilla.ycplugin` | 成人视频，支持热门、搜索和多清晰度 MP4 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| TubeSafari | `com.yingchuan.hp.tubesafari` | 长视频 | `1.0.5` | `plugins/hp-tubesafari.ycplugin` | 综合成人视频搜索，常见来源优先原生播放，其他来源使用网页播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| xHamster | `com.yingchuan.hp.xhamster` | 长视频 | `1.0.4` | `plugins/hp-xhamster.ycplugin` | 游客可搜索和播放公开影片。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| XloveCam | `com.yingchuan.hp.xlovecam` | 长视频 | `1.0.5` | `plugins/hp-xlovecam.ycplugin` | 公开直播间 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| XNXX | `com.yingchuan.video.xnxx` | 长视频 | `1.0.1` | `plugins/video-xnxx.ycplugin` | XNXX · HLS 自适应 + MP4（需代理） |
| XVideos | `com.yingchuan.video.xvideos` | 长视频 | `1.0.1` | `plugins/video-xvideos.ycplugin` | XVideos · HLS 自适应 + MP4（需代理） |
| YouPorn | `com.yingchuan.video.youporn` | 长视频 | `1.0.1` | `plugins/video-youporn.ycplugin` | YouPorn · HLS + MP4 多画质（需代理） |
| 探花视频 | `com.yingchuan.video.thdh` | 长视频 | `1.0.5` | `plugins/video-thdh.ycplugin` | 游客可浏览目录和原站公开影片。非会员登录后可请求限登录的播放页。会员影片需原站授权，插件仅播放页面实际提供的可用线路。自动复用本站有效会话。 |
| 每日大赛 | `com.yingchuan.hp.feedmrds` | 长视频 | `1.0.2` | `plugins/hp-feedmrds.ycplugin` | 吃瓜爆料资讯流，支持自动域名解析、正文图文 AES 解密与内嵌多视频播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 看剧AI · 午夜剧场 | `com.yingchuan.video.kanju.adult` | 长视频 | `1.0.6` | `plugins/video-kanju-adult.ycplugin` | 游客需先登录。非会员登录并在原站完成年龄确认后，可在账号权限内浏览和播放。会员也受专区授权和词元余额限制，打开新片单可能消耗词元。支持动态片单、筛选和搜索。可复用网页会话或用已保存的本人账号自动登录。本人可在设置中授权自动同步年龄确认。 |
| 肉视频 | `com.yingchuan.hp.rouvideo` | 长视频 | `1.0.3` | `plugins/hp-rouvideo.ycplugin` | 成人视频库，支持分类、搜索与原生 HLS 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 黑料网 | `com.yingchuan.hp.feedheiliao` | 长视频 | `1.0.2` | `plugins/hp-feedheiliao.ycplugin` | 吃瓜爆料资讯流，支持自动域名解析、正文图文 AES 解密与内嵌多视频播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 91短剧 | `com.yingchuan.hp.drama91` | 短剧 | `1.0.4` | `plugins/hp-drama91.ycplugin` | 游客可浏览分类和公开短剧。非会员登录后可请求需要账号的分集。会员或付费分集仅在原站向当前账号开放时可播。支持推荐、搜索和分集播放。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Fansly | `com.yingchuan.hp.fansly` | 短剧 | `1.0.3` | `plugins/hp-fansly.ycplugin` | 游客可搜索和看公开短视频。非会员登录后，原站确认会话才可请求限登录作品。会员须订阅对应创作者，单独付费作品需另购。若网页登录未同步有效会话，仅显示公开内容。自动校验已保存的原站会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Fyptt | `com.yingchuan.hp.fyptt` | 短剧 | `1.0.3` | `plugins/hp-fyptt.ycplugin` | 竖屏短视频，支持连续播放和搜索 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| PopkonTV 短视频 | `com.yingchuan.hp.popkontv-shortvideo` | 短剧 | `1.0.3` | `plugins/hp-popkontv-shortvideo.ycplugin` | 韩国主播短视频，支持推荐、分页与 MP4 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Pornhub Shorties | `com.yingchuan.hp.shorties` | 短剧 | `1.0.4` | `plugins/hp-shorties.ycplugin` | 竖屏短视频推荐，上下滑动连续播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| RedGifs | `com.yingchuan.hp.redgifs` | 短剧 | `1.0.3` | `plugins/hp-redgifs.ycplugin` | 短视频热门、搜索与 MP4 播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SOOP 短视频 | `com.yingchuan.hp.soop-shortvideo` | 短剧 | `1.0.4` | `plugins/hp-soop-shortvideo.ycplugin` | 游客可看公开短视频。非会员登录后可请求原站认可认证状态的公开作品。会员专享、订阅及按次付费短视频暂不支持。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| SWAG 短视频 | `com.yingchuan.hp.swag-shortvideo` | 短剧 | `1.0.4` | `plugins/hp-swag-shortvideo.ycplugin` | 游客可看免费短视频。非会员与会员均只能浏览公开免费内容，插件不提供登录或付费解锁。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Tik.porn | `com.yingchuan.hp.tikporn` | 短剧 | `1.0.4` | `plugins/hp-tikporn.ycplugin` | 游客可搜索和连续播放短视频。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 肉视频短剧 | `com.yingchuan.hp.rouvideo-drama` | 短剧 | `1.0.3` | `plugins/hp-rouvideo-drama.ycplugin` | AI短剧，支持推荐、搜索和分集播放 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 超短剧 | `com.yingchuan.shortdrama.shanekids` | 短剧 | `1.0.3` | `plugins/shortdrama-shanekids.ycplugin` | 超短剧 · 18+ AI色情与擦边短剧聚合站：explore/标签/搜索/详情/播放。POST /api/play 取链，从分片反推公开 CDN 目录免鉴权播放。 |
| 黄果短剧 | `com.yingchuan.huangguo` | 短剧 | `1.1.9` | `plugins/shortdrama-huangguo.ycplugin` | 黄果 AI 短剧：AI 站 + 视频站 + App 源三路子源，含成人内容，请确认已满 18 岁 |
| 黄豆短剧 | `com.yingchuan.hp.huangdou` | 短剧 | `1.0.4` | `plugins/hp-huangdou.ycplugin` | 游客可看排行和公开短剧。非会员登录后可请求需要账号的分集。会员或付费分集仅在原站向当前账号开放时可播。支持分类、搜索和分集播放。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 18comic 禁漫 | `com.yingchuan.comic.jm18comic` | 漫画 | `1.0.3` | `plugins/comic-jm18comic.ycplugin` | 游客可读公开章节。非会员登录后可请求限登录章节。会员专属章节仍需原站授权，网页验证仅用于访问站点。支持多镜像。自动复用本站有效会话。 |
| CosplayTele | `com.yingchuan.hp.cosplaytele` | 漫画 | `1.0.4` | `plugins/hp-cosplaytele.ycplugin` | CosplayTele（源自 Hentai-Park，含 18+ 内容） ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Danbooru | `com.yingchuan.hp.danbooru` | 漫画 | `1.0.2` | `plugins/hp-danbooru.ycplugin` | 二次元图片图集，保留站内安全、擦边与 R18 分级 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| E-Hentai | `com.yingchuan.hp.ehentai` | 漫画 | `1.0.5` | `plugins/hp-ehentai.ycplugin` | 游客可浏览公开画廊。非会员登录后可读取账号获准的画廊。会员仍受站点配额与访问范围限制，其他域名的访问资格需另行确认。自动校验已保存的原站会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Gelbooru | `com.yingchuan.hp.gelbooru` | 漫画 | `1.0.2` | `plugins/hp-gelbooru.ycplugin` | 成人美图画廊，支持评分排序、搜索与原图 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Komikindo | `com.yingchuan.comic.komikindo` | 漫画 | `1.0.2` | `plugins/comic-komikindo.ycplugin` | 游客可搜索、阅读公开漫画。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 |
| Manga18fx | `com.yingchuan.comic.manga18fx` | 漫画 | `1.0.1` | `plugins/comic-manga18fx.ycplugin` | Manga18fx 英文成人韩漫（Manhwa）。不需要登录。 |
| nhentai | `com.yingchuan.hp.nhentai` | 漫画 | `1.0.3` | `plugins/hp-nhentai.ycplugin` | 海量同人志，官方 API，支持标签语法与语言过滤 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| NudeCosplay | `com.yingchuan.hp.nudecosplay` | 漫画 | `1.0.4` | `plugins/hp-nudecosplay.ycplugin` | NudeCosplay（源自 Hentai-Park，含 18+ 内容） ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| PixiBB | `com.yingchuan.hp.pixibb` | 漫画 | `1.0.6` | `plugins/hp-pixibb.ycplugin` | 游客可查看公开投稿。登录入口用于网页验证，非会员通过验证后可继续访问公开内容。插件未接入会员专属功能。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| pixivFANBOX | `com.yingchuan.hp.fanbox` | 漫画 | `1.0.4` | `plugins/hp-fanbox.ycplugin` | 游客可按创作者 ID 查看公开投稿和封面。非会员登录后可请求账号可见的投稿。会员须赞助对应作者及档位，插件只显示原站开放的图片。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| PornPics | `com.yingchuan.hp.pornpics` | 漫画 | `1.0.3` | `plugins/hp-pornpics.ycplugin` | 国际写真图集，支持评分榜、热门、搜索与整套原图阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| yande.re | `com.yingchuan.hp.yandere` | 漫画 | `1.0.2` | `plugins/hp-yandere.ycplugin` | 成人插画图库，支持评分排序、搜索与原图 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 哔咔漫画 | `com.yingchuan.hp.pica` | 漫画 | `1.0.2` | `plugins/hp-pica.ycplugin` | 游客需先在插件设置中填写本人账号，或沿用本机已有的专用账号。非会员自动登录后可搜索、浏览排行和阅读授权漫画。会员也受原站阅读权限限制。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 漫蛙漫画 | `com.yingchuan.comic.manwa` | 漫画 | `1.0.4` | `plugins/comic-manwa.ycplugin` | 游客可浏览榜单和公开章节。非会员登录后可读账号获准的章节。会员专属或单独购买的章节需对应授权，镜像间不共享登录状态。支持分类、搜索和章节阅读。自动复用本站有效会话。 |
| SMBC | `com.yingchuan.comic.smbc` | 漫画 | `1.0.1` | `plugins/comic-smbc.ycplugin` | 按官方 RSS 浏览近期英文单页漫画，内容分级未确认，归入混合订阅。 |
| 秀人网 | `com.yingchuan.hp.xiuren` | 漫画 | `1.0.2` | `plugins/hp-xiuren.ycplugin` | 高清写真图集站，支持热门排行、分类筛选、搜索与多页原图浏览 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 绅士漫画 | `com.yingchuan.hp.wnacg` | 漫画 | `1.0.3` | `plugins/hp-wnacg.ycplugin` | 汉化漫画与图集，支持多话合集和自动切换线路 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 69成人小说网 | `com.yingchuan.hp.story69` | 小说 | `1.0.1` | `plugins/hp-story69.ycplugin` | 繁体中文小说站，支持最新列表、分类筛选与正文阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| CA情色小说 | `com.yingchuan.hp.canovel` | 小说 | `1.0.1` | `plugins/hp-canovel.ycplugin` | 中文长篇与短篇小说，支持分类、搜索、分页合并与正文阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Literotica | `com.yingchuan.hp.literotica` | 小说 | `1.0.1` | `plugins/hp-literotica.ycplugin` | 英文情色小说社区，支持排行、分类、搜索与多页正文阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| Lush Stories | `com.yingchuan.hp.lushstories` | 小说 | `1.0.1` | `plugins/hp-lushstories.ycplugin` | 英文原创短篇小说站，支持推荐、最新、分类、搜索与正文阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| StoriesOnline | `com.yingchuan.hp.storiesonline` | 小说 | `1.0.3` | `plugins/hp-storiesonline.ycplugin` | 游客可看目录和公开正文。非会员登录后可读账号开放的章节。会员专属小说和阅读额度由原站核定。支持排行、搜索和多章节阅读。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 禁忌书屋 | `com.yingchuan.hp.cool18` | 小说 | `1.0.4` | `plugins/hp-cool18.ycplugin` | 游客可搜索和阅读公开小说。非会员登录后可请求限登录正文。会员或付费章节需有对应阅读权限。自动复用本站有效会话。 ｜ 来源：github.com/twobirdsfly/Hentai-Park |
| 色文网 | `com.yingchuan.hp.book18` | 小说 | `1.0.1` | `plugins/hp-book18.ycplugin` | 中文长篇与短篇小说，支持推荐、搜索、目录和正文阅读 ｜ 来源：github.com/twobirdsfly/Hentai-Park |

> 含 `18+` 标记的插件与采集站导入后默认隐藏，需在客户端开启显示成人/隐藏内容后展示；部分海外或受 Cloudflare 保护的站点需配合代理环境、导入浏览器会话或配置自建网关使用。分类订阅、推荐订阅和独立扩展中的每个插件包的 `manifest.integrity.files` SHA-256 哈希均由 [scripts/check_plugins.py](scripts/check_plugins.py) 离线校验。

### 来源仓库与原作者致谢（Attribution）

本仓库尊重每一位开源社区与插件作者的劳动成果。直接收录自上游仓库、未做代码改动的插件完整保留原作者署名（`manifest.author`）；仅由映川团队原创开发或做过代码修改/增强的插件标注为 `YingChuan`：

| 来源 / 作者 | 仓库链接 | 收录范围与说明 |
| --- | --- | --- |
| **twobirdsfly / Hentai-Park** | https://github.com/twobirdsfly/Hentai-Park | `plugins/hp-*.ycplugin`（共 64 个 `com.yingchuan.hp.*` 插件）：基于 `Hentai-Park` 开源项目的站点解析规则适配封装为 `yc1` 格式（覆盖长视频、直播/录播、音声/ASMR、吃瓜图文视频流、短剧、漫画/写真/创作者与中英文小说），完整保留原作者及仓库链接。 |
| **my-name-is-alan / idj-plugins（iDuanJu / i短剧 / YG）** | https://github.com/my-name-is-alan/idj-plugins | 直接收录且未改动源码的插件保留原作者署名：`iDuanJu`（黄果短剧、超短剧、看剧AI、看剧AI·午夜剧场、探花视频、番茄小说、网易云/汽水/QQ音乐、MangaDex、包子漫画）、`i短剧`（Eporner、Pornhub、RedTube、XNXX、XVideos、YouPorn、Manga18fx）、`YG`（634影视）。 |
| **linlemon519** | https://github.com/linlemon519/idj-plugins | `shortdrama-subvod.ycplugin`（SUB影视）、`shortdrama-duanjutv.ycplugin`（短剧TV）、`shortdrama-duanjujui.ycplugin`（短剧剧），完整保留原作者署名。 |
| **s949492225（syiyi）** | https://github.com/s949492225/91porn | `plugins/video-91porn.ycplugin`（`com.yingchuan.video.91porn`）：91Porn 视频源插件源码与维护版本，完整保留原作者署名。 |
| **s949492225（911爆料）** | https://github.com/s949492225/911bl | `plugins/video-911bl.ycplugin`（`com.yingchuan.video.911bl`）：911爆料独立插件，完整保留原作者署名。 |
| **YingChuan 社区维护（原创 / 深度修改）** | https://github.com/yingchuan-media/yingchuan-sources | 映川原创插件（B站、YouTube、YouTube Music、影视、虎牙/斗鱼/网易CC直播、七猫免费小说、哔哩轻小说、维基文库、古腾堡书库、AV01、JAVGG、PlayAV、FCJav、JavCT、夸克/UC/百度/阿里/115网盘）及经过代码增强修改的插件（红果短剧、全平台音乐、酷狗音乐、MissAV、Jable、Hanime1、HQPorner、18comic 禁漫、Komikindo、漫蛙漫画）。 |
| **Jmiao11 / bili-music** | https://github.com/Jmiao11/bili-music | B站音乐插件参考该项目的视频音轨播放、音乐榜和新歌速递接口，按映川 yc1 音乐协议独立实现。 |

## 旧版内置站源兼容配置

程序端 `v2`（`0.1.5-v2`）已改为纯净空壳，不再内置影视、影视2、奈飞等站源。[builtins/native-v1.json](builtins/native-v1.json) 仅保留用于兼容支持内置站源规则更新的旧版客户端（`version: 1`，维护看剧AI、荐片H5、奈飞工厂的公开 HTTPS 入口与解析标识白名单，不包含媒体地址、登录资料或可执行代码），不计入上方分类订阅数量，也不应作为普通 `yc1` 订阅导入。

维护时运行 `python -B scripts/check_builtins.py` 与订阅检查；健康报告生成的候选目录原样携带该文件，检测与归档仅处理分类订阅中的 MacCMS 采集站。

## 维护规则

- 固定使用影视（含动漫）、短剧、小说、音乐、漫画、未知六类订阅。连续失败的站源统一保存在 [不可用站源归档](archive/unavailable.json)，归档文件不参与订阅导入。成人来源与内容范围待确认的来源统一归入未知类（`adult: true`）。
- 新增项按稳定键及规范化接口地址与独立详情配置去重，追加到对应订阅 `cms` 的未标记项末尾。各状态内部保留原有相对顺序。
- URL 去重只统一主机大小写、默认端口、末尾斜线和 `ac=list`，保留其他查询参数、转义路径、协议和独立详情配置，不按名称合并。
- 显示名保留站名、真实数字及英文大小写，不添加“成人 ”前缀、装饰符号、测速延迟与批次标签。目录不可用统一标记为 `【不可用】站名` 并排至末尾，同名不同接口仍按原名报告。
- 所有发布配置默认启用，健康检查失败不自动禁用；已安装的个人停用选择由客户端保留。
- 不查看、下载或处理站源图片；不提交账号、Cookie、密钥、个人配置或媒体，不绕过 TLS、登录、付费、DRM 或访问拒绝。

原有内容更新、迁类或协议变化应有明确任务依据。健康检测只修改名称前缀和发布归档状态。完整约束见 [AGENTS.md](AGENTS.md)。

## 开源协议

本仓库 `v2` 分支采用 [MIT License](LICENSE) 开源。改编或引用自第三方开源项目的插件（详见上方「来源仓库与原作者致谢」），仍完整保留原作者署名与上游仓库链接，并遵循各自原有开源许可约定；本仓库仅维护公开配置、检测脚本与插件代码，不存储或分发任何受版权保护的第三方音视频、图片或文本内容。

## 离线校验

```sh
python -B scripts/check_plugins.py
python -B scripts/check_builtins.py
python -B scripts/check_subscriptions.py
python -B -m unittest discover -s scripts -p "test_*.py"
node --test scripts/test_feeds.mjs scripts/test_feed_coverage.mjs
```

校验范围包括全部 `yc1` 插件包（SHA-256 完整性、manifest 域名白名单与权限边界）、六份 `yc1` 分类订阅 JSON（`name`、`plugins`、`cms`）、旧版内置兼容配置与归档文件、字段及 `adult` 分类一致性、动态分类数量、256 项单订阅上限、稳定键及接口去重、名称与公开地址规范；同时拒绝旧版 `api_site` / `adapter` / `native` / `disabled` 字段。所有单元测试均采用合成夹具离线执行，不访问真实站源。

### 导出与校验市场目录

在 `builtins/market.toml` 维护市场的公共资源与展示顺序。修改后运行 `python3 -B -m unittest discover -s scripts -p 'test_market_catalog.py'`，使用 Python 3.11 或更高版本。

- `live` 与 `vod` 分别提供直播列表和点播配置。每项填写名称、说明与公开 HTTPS 地址。网页频道另标注 `format = "webview"`，仅由支持网页频道的客户端展示。目录不含频道内容、脚本、账号或临时凭据。
- 点播可选 `mirror` 提供受同一地址校验约束的备用入口。直播和点播可用 `status` 指向上游 JSON 检测摘要。上游统计单独展示，不修改本地检测记录或授权。
- 在本地运行 `python3 -B scripts/review_cms.py <配置文件> ...` 比较 TVBox 采集站与现有订阅和归档。可重复添加 `--probe 站名` 抽查未收录地址的目录、搜索和详情。工具不会写订阅或请求封面和媒体。
- `recommended` 用插件 ID 关联首次引导、首页和推荐源入口。下载地址和版本均取自已校验的插件条目。`featured` 按顺序列出发现页的精选 ID。两组都只能引用已收录的非成人插件。
- 更新 `v2` 上的这些输入会触发目录发布。客户端刷新官方市场后读取新目录，使用者自行决定是否添加或安装。

在 `v2` 分支的仓库根目录运行以下命令。先提交 `builtins/market.toml`、`plugins/`、`extensions/` 和 `subscriptions/` 中的改动，并把输出文件放在仓库外。示例使用系统临时目录。

```sh
python3 -B scripts/market_catalog.py --output /tmp/official-market.json
python3 -B scripts/market_catalog.py --check /tmp/official-market.json
```

`--output` 导出通过校验的插件和扩展元数据，以及可选的 `resources` 字段。`author` 仅包含插件声明的作者名，不导出联系方式。`sourceCommit` 记录最近一次改动上述目录输入的 Git 提交。`--check` 重新生成目录并与指定文件逐字节比对，内容不一致时返回错误。

市场目录不含插件脚本或 CMS 采集站，请勿将其作为 `yc1` 通用订阅发布。RSS 阅读和工具扩展也收录在市场目录中，仍需单独导入。

## 在线健康检测

[手动运行与结果](https://github.com/yingchuan-media/yingchuan-sources/actions/workflows/source-health.yml)。计划每天 **06:17（UTC+8）**运行，GitHub 可能排队延迟。仅默认分支运行可更新下方自动区；其他分支手动运行只提供摘要和 artifact，不写回默认分支。

| 项目 | 检查范围 |
| --- | --- |
| 目录 | 每站第一页的第一条有效记录，校验实际身份与非空列表 |
| 封面 | 最多三个不同媒体，仅检查 HEAD 状态和响应头，不读取图片正文 |
| 搜索 | 抽样片名与媒体身份匹配，本地有界搜索明确标注 |
| 播放 | 与封面使用同一批媒体，各取一条线路的一集作有界首帧验证；不支持或需授权时标为未验证 |
| 延迟 | 当前运行节点的单次请求耗时，包含 DNS、TLS 与读取；不是用户设备延迟或吞吐量 |

FFmpeg 下载与二进制身份均固定校验。检测 job 生成候选文件，默认分支的发布 job 将 README、订阅和归档作为同一笔提交写回。归档保存来源键、原分类、配置与失败日期，检测报告只保留站源及检查结果。

封面和播放分别统计通过、失败和未验证的样本数；有一个样本通过，该列即通过，其他样本结果仍保留。没有通过且存在未验证样本时，该列为未验证；所有抽到的样本均失败时，该列仅表示抽样失败。目录通过后自动去掉 `【不可用】` 前缀；封面、搜索和播放结果只写入报告，不改变站名或归档状态。目录失败及需客户端复验的目录仍按原规则标记；检测环境触发浏览器验证不加前缀、不计入归档。

以 UTC+8 的检查日计，目录连续 7 天被判定不可用后，从原订阅移出并进入 [不可用站源归档](archive/unavailable.json)。同日重复检查只算一天，漏检、恢复、转为待复验或站源配置变化会重新计数。归档后可根据原分类和稳定键人工恢复。

<!-- source-health:start -->

检测时间：本版配置尚未执行在线检测；共 103 项，四项通过 0 项，含失败 0 项。

解码工具：尚未执行。延迟为运行节点的目录请求耗时（含 DNS、TLS 与正文），不代表本地延迟。

✅ 通过 · ❌ 失败 · ⚪ 未验证。封面和播放各抽查最多三个不同媒体；至少一个通过即通过，并保留各结果数量。封面仅检查 HEAD。每个播放样本只查一条线路的一集及一个有界片段；首帧通过不保证整片、其他线路、音轨或设备可播。

### 影视（65 项）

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
| 吉吉资源 · caiji.jjzyapi.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 魔都动漫 · caiji.moduapi.cc | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 魔都动漫资源采集网 · yszzq-181 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】都司资源 · tvbox-97e66eee0051b4370190faa1 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】飘零资源 · p2100.net | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】步步高资源 · api&#95;27 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |

### 短剧（0 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |

### 小说（0 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |

### 音乐（0 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |

### 漫画（0 项）

| 站点 / 稳定键 | 目录 | 封面 | 搜索 | 能否播放 | 目录延迟 |
| --- | --- | --- | --- | --- | ---: |

### 未知（38 项）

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
| CK资源 · api&#95;4 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 火速资源 · tvbox-dfff5f69688040087c4fa032 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 艾旦影视 · lovedan.net | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】黄色资源 · huangseziy | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】看看资源 · f-1.cc | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |
| 【不可用】SouavZY · souavzyw.com | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | ⚪ 待检测 | — |

<!-- source-health:end -->
