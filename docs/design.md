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
| F1 粘贴即下载 | 在 App 内粘贴 URL，用默认预设直接入队 |
| F2 粘贴后逐个选择 | 粘贴后先解析（`-J`），列出格式让用户选预设或具体格式 |
| F3 用户列表 | 可建多个列表，每个列表有自己的 URL 集合、预设、输出目录、archive |
| F4 下载历史 | 可查看、可删除（删除语义见 §7） |
| F5 预设 | 内置场景预设（§4），可复制后自定义 |
| F6 参数可视化与预览 | 每个选项旁显示对应的 CLI 参数，底部实时显示完整命令（ADR-0002） |
| F7 依赖管理 | 首次启动自动下载 yt-dlp / ffmpeg / deno，与系统隔离（ADR-0003） |
| F8 更新提醒 | yt-dlp 有新版本时提醒，一键更新。App 自身更新提醒放后期 |
| F9 支持的平台 | 从 `yt-dlp --list-extractors` 动态生成，可搜索，只显示文字（ADR-0004） |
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

| 预设 | 参数 | 备注 |
| --- | --- | --- |
| 音乐·车机兼容 | `-f "bestaudio[ext=m4a]/bestaudio" -x --audio-format m4a --audio-quality 0` | 优先拿原生 AAC 流，避免 Opus→AAC 的有损转码。拿不到才转码 |
| 音乐·最高音质 | `-f "bestaudio/best" -x` | 不指定 `--audio-format`，保留原始编码（通常 Opus） |
| 视频·车机兼容 | `-f "bestvideo[vcodec^=avc1][height<=1080]+bestaudio[acodec^=mp4a]/best[ext=mp4]" --merge-output-format mp4` | H.264 + AAC，≤1080p |
| 视频·最高画质 | `-f "bestvideo+bestaudio/best" --merge-output-format mkv` | MKV 能装任何编码组合（VP9 / AV1 / Opus），永远不需要转码 |
| 视频·强制转码 | `--recode-video mp4` | 慢，兼容性最好 |
| 频道全量（S1） | `-o "%(uploader)s/%(title)s.%(ext)s" -i --download-archive <list archive>` | 叠加在任一视频预设上 |

可叠加的开关：

| 开关 | 参数 | 依赖 |
| --- | --- | --- |
| 嵌入元数据 / 封面 / 章节 | `--embed-metadata --embed-thumbnail --embed-chapters` | ffmpeg |
| 嵌入字幕 | `--embed-subs --sub-langs <langs>` | MKV / MP4 |
| SponsorBlock 去片段 | `--sponsorblock-remove default --force-keyframes-at-cuts` | ffmpeg，网络访问 SponsorBlock API |
| 并发分片 | `-N <n>` | 无 |
| 限速 | `--limit-rate <rate>` | 无 |
| 浏览器伪装 | `--impersonate chrome:windows` | curl_cffi，exe 是否内置待 M0 验证 |
| 直播 | `--hls-use-mpegts` | 无 |

说明：yt-dlp 默认不写字幕，加了 `--ignore-config` 后 `--no-write-subs --no-write-auto-subs` 是多余的，所以预设里不放。
aria2c 外部下载器不进 v1（多一个依赖），先用 `-N`。

## 5. 主要流程

### 5.1 粘贴即下载（F1）
粘贴 → URL 校验 → 用默认预设入队 → 开始下载。不弹窗，只出现队列卡片动画。

### 5.2 粘贴后选择（F2）
粘贴 → `yt-dlp -J <url>` 解析（显示骨架屏）→ 展示标题、封面、时长、可用格式 → 选预设或具体格式 → 入队。

### 5.3 列表同步（F3 / S1）
选列表 → 「同步」→ 对列表内每个 URL 跑一次带该列表 archive 的下载 → 只下载新视频。

### 5.4 首次启动（F7）
检测 bin 目录 → 缺失则进入引导页 → 分别下载并显示进度 → 校验 → 进入主界面。

## 6. 数据模型（初稿）

- `lists(id, name, preset_id, output_dir, created_at)`
- `list_items(id, list_id, url, label, position)`
- `presets(id, name, builtin, args_json)`
- `history(id, url, title, uploader, file_path, preset_id, list_id?, status, started_at, finished_at, size_bytes)`
- `settings(key, value)`

最终文件路径用 `--print "after_move:DLPFILE|%(filepath)s"` 获取（M0 已验证）。

## 7. 边界情况与默认值

| 情况 | 默认 | 状态 |
| --- | --- | --- |
| 删除一条历史 | 只删记录，文件和 archive 都不动。另提供「同时删文件」「同时从 archive 移除（下次会重新下载）」两个选项 | 待确认 |
| 粘贴的 watch URL 带 `list=` 参数 | F1 只下单个视频（`--no-playlist`）。F2 询问下单个还是整个列表 | 待确认 |
| 同一 URL 重复入队 | 提示并去重 | 默认 |
| 剪贴板 | 只在 App 内粘贴时读取，v1 不做全局剪贴板监听（隐私） | 默认 |
| 下载中退出 App | 询问。确认后杀进程树，保留 `.part` 文件，下次可续传 | 默认 |
| 下载中更新 yt-dlp | 禁止，队列空闲后才允许 | 默认 |
| 同时下载数 | 默认 2，可设置 | 默认 |
| Windows 文件名 | 依赖 yt-dlp 在 Windows 自动启用的 `--windows-filenames`。超长路径待 M0 验证 | 待验证 |
| 列表里某个视频失败 | `-i` 跳过继续，失败项记入历史，可单独重试 | 默认 |
| 被要求登录 / 机器人验证 | v1 只显示清楚的错误。cookies 支持放后期（Chrome 新版的 cookie 加密会让 `--cookies-from-browser chrome` 失败，Firefox 通常可用，待验证） | 后期 |

## 8. 不做的事（v1）

- 账号、云同步、自有服务器
- 全局剪贴板监听
- aria2c
- DRM 内容
- 内置播放器
