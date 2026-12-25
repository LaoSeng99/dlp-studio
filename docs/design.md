# dlp-studio 设计文档

yt-dlp 的本地图形前端。纯本地，无自有服务器，无账号。

## 1. 用户场景

| # | 场景 | 现在的命令 |
| --- | --- | --- |
| S1 | 一个频道列表，自动下载列表内所有频道的全部视频，最高规格，按上传者分文件夹 | `yt-dlp -a list.txt -o "%(uploader)s/%(title)s.%(ext)s"` |
| S2 | 找到一个视频，下载最高规格的音频或 MV | 手动拼 `-f` |
| S3 | 只下载车机能播的格式（H.264 / AAC） | 手动拼 `-f` 和容器 |

## 2. 功能清单

| 功能 | 说明 |
| --- | --- |
| F1 粘贴即下载 | 在 App 内粘贴 URL，用默认预设（视频·车机兼容，见 §4）直接入队 |
| F2 粘贴后逐个选择 | 粘贴后先解析（`-J`），列出格式让用户选预设或具体格式 |
| F3 用户列表 | 可建多个列表，每个列表有自己的 URL 集合、预设、输出目录、archive |
| F4 下载历史 | 可查看、可删除（删除语义见 §7） |
| F5 预设 | 内置场景预设（§4），可复制后自定义 |
| F6 参数可视化与预览 | 每个选项旁显示对应的 CLI 参数，底部实时显示完整命令（ADR-0002） |
| F7 依赖管理 | 首次启动自动下载 yt-dlp / ffmpeg / deno，与系统隔离（ADR-0003） |
| F8 更新提醒 | yt-dlp 有新版本时提醒，一键更新。App 自身更新提醒放后期 |
| F9 支持的平台 | 从 `yt-dlp --list-extractors` 动态生成，可搜索，只显示文字（ADR-0004） |
| F11 直播和流 | 直播：等待预定开播（`--wait-for-video`）、录制中显示已录时长和大小、「停止并保存」。直播不占下载名额。点播的流地址（`.m3u8` / `.mpd`，有 `#EXT-X-ENDLIST`）按普通视频处理，有百分比。直播卡片按 round3 H1 |
| F10 分阶段进度 | 下载视频 / 下载音频有百分比。合并、写元数据等后处理阶段 yt-dlp 只报开始和结束，用不确定进度动画（见 `docs/spikes/m0.md`） |

## 3. 架构

```
React UI ──invoke/event──> Rust 后端 ──spawn──> yt-dlp.exe ──> ffmpeg.exe / deno.exe
                              │
                              └── SQLite（列表、历史、设置）+ archive 文件
```

- 参数构建在前端 TS（纯函数，便于预览和测试）。Rust 只负责按数组 spawn、逐行转发 stdout/stderr、管理进程生命周期。
- 进程树：yt-dlp 会再启动 ffmpeg。取消或退出时要杀整棵进程树（每个任务一个 Windows Job Object，取消 = 关闭 job handle），否则 ffmpeg 会成为孤儿进程。
- 数据库：SQLite。archive 文件放 `%LOCALAPPDATA%\dlp-studio\archives\<list-id>.txt`。

## 4. 内置预设

所有预设都自动附加 ADR-0003 的隔离参数。下面只列场景参数。

默认预设是「视频·车机兼容」，F1 粘贴即下载用它入队。

| 预设 | 参数 | 备注 |
| --- | --- | --- |
| 音乐·车机兼容 | `-f "bestaudio[acodec^=mp3]/bestaudio/best" -x --audio-format mp3 --audio-quality 0` | MP3 在车机上兼容性最好（用户 2026-12-25 定），代价是一次有损转码。有原生 MP3 就不转 |
| 音乐·最高音质 | `-f "bestaudio/best" -x` | 不指定 `--audio-format`，保留原始编码（通常 Opus） |
| 视频·车机兼容 | `-f "bestvideo[vcodec^=avc1][height<=1080]+(bestaudio[acodec^=mp4a][audio_channels<=?2]/bestaudio[acodec^=mp4a])/best[ext=mp4]" --merge-output-format mp4` | H.264 + AAC，≤1080p。优先双声道，只有 5.1 时才用 5.1。不用 MP3，因为 MP4 里的 MP3 音轨标记不标准 |
| 视频·最高画质 | `-f "bestvideo+bestaudio/best" --merge-output-format mkv` | MKV 能装任何编码组合（VP9 / AV1 / Opus），永远不需要转码 |
| 视频·强制转码 | `--recode-video mp4` | 慢，兼容性最好 |
| 频道全量（S1） | `-o "%(uploader)s/%(title)s [%(id)s].%(ext)s" -i --download-archive <list archive> --abort-on-unavailable-fragments --match-filters "!is_live & live_status!=?is_upcoming"` | 叠加在任一预设上。文件名带 id，否则同名的第二个视频会被 yt-dlp 当成已下载，还写进 archive（用户 2026-12-25 定） |

可叠加的开关：

| 开关 | 参数 | 依赖 |
| --- | --- | --- |
| 嵌入元数据 / 封面 / 章节 | `--embed-metadata --embed-thumbnail --embed-chapters` | ffmpeg |
| 嵌入字幕 | `--embed-subs --sub-langs <langs>` | MKV / MP4 |
| 包含自动生成的字幕 | `--write-auto-subs` | 只在开了嵌入字幕时生效 |
| SponsorBlock 去片段 | `--sponsorblock-remove default --force-keyframes-at-cuts` | ffmpeg，网络访问 SponsorBlock API |
| 按章节拆成多个文件 | `--split-chapters` | ffmpeg |
| 并发分片 | `-N <n>` | 无 |
| 限速 | `--limit-rate <rate>` | 无 |
| 浏览器伪装 | `--impersonate chrome:windows` | curl_cffi，官方 exe 已内置（M0 验证） |
| 直播 | `--hls-use-mpegts` | 只对直播任务生效。点播用了会跳过重新封装，时间戳不连续的源会变成几十小时的坏文件（`docs/spikes/disguised-hls.md`） |

说明：yt-dlp 默认不写字幕，加了 `--ignore-config` 后 `--no-write-subs --no-write-auto-subs` 是多余的，所以预设里不放。
aria2c 外部下载器不进 v1（多一个依赖），先用 `-N`。

## 5. 主要流程

### 5.1 粘贴即下载（F1）
粘贴 → URL 校验 → 用当前预设入队，卡片先显示占位图和 URL → 有空位就开始下载。不弹窗。

入队同时在后台跑 `yt-dlp -J --no-playlist <url>` 预取，独立并发池（默认 3），不占下载名额：
- 元数据回来先更新标题、时长、大小，预览图单独加载，好了再淡入。
- 预取只影响显示，失败不拦下载、不把任务标成出错。任务结果只看下载本身。
- 下载进程也用 `--print "video:..."` 输出标题和 `thumbnail`，谁先到用谁。

### 5.2 粘贴后选择（F2）
F1 的输入栏有「粘贴后先选规格」开关。打开后新任务停在「等你选规格」，不自动开始。
规格弹层直接用预取到的 `formats`，不再解析一次：
- 「推荐组合」：车机兼容 / 最高画质 / 体积最小 / 只要音频。
- 「自己搭配」：视频流 + 音频流 + 封装（只要音频时换成输出格式），每项带一句说明（体积、兼容、音质）。
- 不合法组合禁用（WebM 只装 VP9/AV1 + Opus），可疑组合给警告（MP4 + Opus、有损转 FLAC）。
- 排队中的任务也能改规格。弹层打开期间这个任务不会被调度。
- 只有音视频合一格式的链接，合一格式列进视频流，标「自带音轨」，不用另选音频和封装。
- 选「只要音频」存到音乐目录，选视频存到视频目录，和粘贴时的预设无关。
- 没有可选的规格（直播、只有一个格式、预取失败）时按预设下载并提示。

### 5.3 列表同步（F3 / S1）
列表记录一组频道或播放列表。选列表 → 「同步全部」或单个频道「同步」→ 每个频道跑一次带该列表 archive 的下载（`-i --download-archive`）→ 只下载 archive 里没有的视频。
- 「检查更新」只列出新视频数量，不下载。
- 「重新下载」复选框只对下一次同步有效，同步完自动取消勾选。勾上时这次不传 `--download-archive`，也不加 `--force-overwrites`：硬盘上还在的文件跳过，只补下被删掉的。yt-dlp 这次不会记录，所以 App 自己把成功的补进 archive。有频道被中途停止时保留勾选。
- 一个频道失败不影响其他频道。
- 每个频道跑两个 yt-dlp 进程：先用 `-J --flat-playlist` 列出视频，算出有多少个新视频，再带 archive 下载。没有新视频就不跑第二个。两个都和普通下载共用「同时下载」名额。

### 5.4 预设与设置
- 预设页：每个开关旁显示对应参数，底部实时显示完整命令（F6）。内置预设只读，复制后可改。开关清单见 §4，命名模板另加「标题最多 200 字符」（`%(title).200s`）。
- 设置页：同时下载数、预取并发数、视频和音乐两个默认保存位置、完成通知、皮肤、组件版本、是否预取。
- `--limit-rate` 和 `-N` 都按单个进程生效，界面要写明「同时下 N 个时总带宽最多 N 倍」。

### 5.5 首次启动（F7）
检测 bin 目录 → 缺失则进入引导页 → 分别下载并显示进度 → 校验 → 进入主界面。

## 6. 数据模型（初稿）

- `lists(id, name, preset_id, output_dir, created_at)`
- `list_items(id, list_id, url, label, position)`
- `presets(id, name, builtin, base, opts_json)`：存场景 id 和开关，参数由 `src/core/args/build.ts` 现算
- `history(id, url, title, uploader, file_path, preset_id, list_id?, status, started_at, finished_at, size_bytes)`
- `settings(key, value)`

最终文件路径用 `--print "after_move:DLPFILE|%(filepath)s"` 获取（M0 已验证）。

## 7. 边界情况与默认值

| 情况 | 默认 | 状态 |
| --- | --- | --- |
| 删除一条历史 | 只删记录，文件和 archive 都不动。另提供「同时删文件」（移到回收站）「同时从 archive 移除（下次会重新下载）」两个选项。archive 选项只对列表来源的成功记录出现，失败记录没有删文件选项 | 默认 |
| 新建列表 | 名字必填且不能和已有列表重名。保存位置默认是设置里的视频目录加 `\<名字>`（音乐预设用音乐目录）。两个目录的初始值是系统的「视频」和「音乐」文件夹，手动改过就不再跟着名字变。频道每行一个，非 `http(s)://` 的行忽略并提示 | 默认 |
| 粘贴的 watch URL 带 `list=` 参数 | F1 只下单个视频（`--no-playlist`）。F2 在规格弹层顶部问下单个还是整个列表（round3 F2） | 默认 |
| 同一 URL 重复入队 | 提示并去重 | 默认 |
| 同一个来源下载过（历史里有完成记录） | 按链接的 host + path 判断。直链忽略查询参数（换了签名还算同一个），网页链接保留查询参数（`watch?v=` 就是视频本身，2026-12-16 改）。预取拿到非 Generic 提取器的 id 后再按 id 判断一次。弹窗问，默认跳过（任务移除，不写历史），也可以「重新下载」（加 `--force-overwrites`）。不用 yt-dlp 的 archive：直链的 id 都叫 `master`，会误判（`docs/spikes/archive-and-gaps.md`）。删掉历史记录以后就能再下载 | 已定（2026-12-13） |
| 「重新下载」的任务下到一半关掉 App | 重启后从 0 开始下。`--force-overwrites` 隐含 `--no-continue`，而去掉它的话，目标位置的旧文件会让 yt-dlp 直接判定「已下载」。已知限制，不处理 | 已定（2026-12-16） |
| 剪贴板 | 只在 App 内粘贴时读取，v1 不做全局剪贴板监听（隐私） | 默认 |
| 下载中退出 App | 询问（阶段 7）。确认后杀进程树，没结束的任务存进数据库，下次启动自动接着下（architecture §3.2） | 已定 |
| 中间文件 | `.part`、`.ytdl`、片段、没合并的音视频流都放在输出目录下隐藏的 `.dlp-studio\<hash>`，输出目录里只出现成品。完成或取消时删掉，失败时留着给重试续传 | 已定 |
| 下载中更新 yt-dlp | 禁止，队列空闲后才允许 | 默认 |
| 同时下载数 | 默认 2，可设置 | 默认 |
| Windows 文件名 | 依赖 yt-dlp 在 Windows 自动启用的 `--windows-filenames`。超长路径待 M0 验证 | 待验证 |
| 列表里某个视频失败 | `-i` 跳过继续，失败项记入历史，不进 archive，下次同步再试。同一个视频在历史里只留一条失败记录 | 默认 |
| 列表里某个视频缺片段 | 算失败，不留残缺的成品。`.part` 留在 temp，下次同步接着下 | 已定（2026-12-25） |
| 列表里正在直播或预定的直播 | 跳过，不进 archive。否则一个长直播会一直占着下载名额。结束后的回放由下次同步下载 | 已定（2026-12-25） |
| 同步中停止、关掉 App | 已完成的视频保留，频道回到空闲。重启后不自动续，再点同步时靠 archive 和 temp 接上 | 已定（2026-12-25） |
| 删除列表 | 正在同步就先停下来。删掉列表、archive 和 temp，视频文件和历史不动 | 默认 |
| 移除频道 | archive 不动，加回来不会重下。正在同步的频道要先停止 | 默认 |
| 重复的频道 | 同一个列表里提示并忽略。不同列表可以有同一个频道，各有各的 archive | 默认 |
| 改列表的名字、保存位置、预设 | 改名不移动文件夹。改保存位置和预设只影响之后下载的视频，下过的不会重下 | 默认 |
| 列表完成通知 | 整个列表都停下来后通知一次，只在有新增时 | 默认 |
| 片段下载不到（HLS / DASH） | 设置「自动跳过无法下载的片段」默认打开：片段重试 3 次（约 7 秒）还下不到就跳过，并用 `--keep-fragments` 留下已下好的片段。关掉时普通下载加 `--abort-on-unavailable-fragments`，片段重试 3 次，中止后自动续传 3 轮（30 秒、2 分钟、5 分钟），再改用跳过模式。跳过过片段的任务下载完先用 ffprobe 检查，然后停在「等你决定」：「重下缺的片段」删掉成品、同参数重跑，只请求缺的片段；「就这样，完成」删掉片段，能打开就判完成并标「不完整」，打不开就判失败。直播始终跳过，不留片段，结束后检查。详见 `docs/spikes/retry-fragments.md`、`docs/spikes/archive-and-gaps.md` | 已定（2026-12-13） |
| 分片扩展名不是媒体格式（`.image` 等） | m3u8 用 yt-dlp 默认的原生下载器，它不检查扩展名。只有直播必须用 ffmpeg 下载器时，加 `--downloader-args "ffmpeg_i:-extension_picky 0"` | 默认 |
| 链接被拒绝（401 / 403 / 410） | 可能是 token 过期、换了网络（有的签名绑定 IP），或者需要 Referer。不自动重试。网页链接点「重试」时 yt-dlp 会重新解析，拿到新 token。直链显示「换新链接续传」：粘贴新链接后沿用原来的文件名，接着 `.part` 下载（已验证）。需要请求头的界面待 round3 J 项 | 默认 |
| 直链的文件名 | 通用提取器拿路径里的文件名当标题，很多直链都叫 `master`。直链的文件名用「标题 + 主机和路径的短哈希（不含查询参数）」：换 token 时文件名不变，能续传；不同视频不会撞名 | 默认 |
| 链接里的 token | token 等于临时凭证。卡片、历史、命令预览只在显示时把查询参数的值缩成 `…`，悬停看全文，复制时复制全文。参数数组本身不变（硬规则 1）。历史里保存完整链接，用于重试 | 默认 |
| 分片伪装成图片（`.image` 扩展名、前面拼了图片文件头）、分片间时间戳重置或跳变 | 不另写下载引擎。原生下载器加 yt-dlp 默认的 FixupM3u8 就能处理（已验证）。点播永远不传 `--hls-use-mpegts`、`--fixup never`、`--downloader ffmpeg`。下载后检查发现容器是 mpegts，或者时长超过预期 1.5 倍，就自动用 ffmpeg `-c copy` 重新封装一次，再检查 | 默认 |
| 播放列表里插了广告片段 | v1 不处理，广告会一起下载进文件。前后片段的编码或分辨率不同时，可能导致合并失败或播放异常，按普通失败处理 | 后期 |
| 网络抖动、重试 | 用 yt-dlp 自带的重试（默认 10 次），加 `--retry-sleep` 指数退避。卡片显示「重试中 2/10」，不算出错。重试用完才算失败 | 默认 |
| 失败后重试 | 用同一份参数重新入队。中止留下的 `.part` 和 `.ytdl` 会续传（已验证，见 `docs/spikes/retry-fragments.md`）。App 不自动重试整个任务 | 默认 |
| 被要求登录 / 机器人验证 | v1 只显示清楚的错误。cookies 支持放后期（Chrome 新版的 cookie 加密会让 `--cookies-from-browser chrome` 失败，Firefox 通常可用，待验证） | 后期 |

## 8. 不做的事（v1）

- 账号、云同步、自有服务器
- 全局剪贴板监听
- aria2c
- DRM 内容
- 内置播放器
