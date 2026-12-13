# 重试与片段缺失（2026-12-12）

yt-dlp 2026.12.06（onedir）。素材是 ffmpeg `testsrc` 现场生成的 6 段 HLS，用本地 HTTP 服务提供。播放列表里第 3 段指向一个不存在的文件（404）。参数用 App 的隔离参数和 IO 参数，加上 `--fragment-retries 2`。

## 结论

| # | 情况 | 结果 |
| --- | --- | --- |
| 1 | 带 `--print`（隐含 `--quiet`），默认跳过缺失片段 | 退出码 0，生成 `v.mp4`（154 KB，缺一段）。stdout 和 stderr 里**完全没有**重试或跳过的提示。App 会当成功处理 |
| 2 | 去掉 `--print`，或者在它后面加 `--no-quiet` | stdout 出现 `[download] Got error: HTTP Error 404: Not Found. Retrying fragment 3 (1/2)...` 和 `[download] fragment not found; Skipping fragment 3 ...`。`--print` 加 `--no-quiet` 时 `DLPFILE\|` 照常输出 |
| 3 | `--abort-on-unavailable-fragments` | 退出码 1。stderr 是 `ERROR: ` 单独一行，下一行接 `[download] Got error: HTTP Error 404: Not Found. Giving up after 2 retries`，再一行 `ERROR: fragment 3 not found, unable to continue`。留下 `v.mp4.part` 和 `v.mp4.ytdl` |
| 4 | 第 3 种情况之后修好片段，同样的参数再跑一次 | 续传。服务器日志显示只请求了 `seg002` 到 `seg005`，最终文件 185 KB 完整 |
| 5 | `--retry-sleep fragment:exp=1:4` | 两次重试之间分别等了 1 秒和 2 秒，stdout 有 `Sleeping 1.00 seconds ...` |
| 6 | `--quiet` 下 `DLPPP\|` 走 stderr，`--no-quiet` 下走 stdout | 解析不能只看 stdout |
| 7 | 通用提取器下载 m3u8 时 stderr 有 `WARNING: Live HLS streams are not supported by the native downloader. If this is a livestream, please add "--downloader ffmpeg --hls-use-mpegts"` | 即使是 VOD 也会出现，不能当错误。直播录制要用 ffmpeg 下载器，阶段 3 的直播 spike 要一起验证 |

## 缺片段的文件还能不能播

用 ffprobe 打开、用 `ffmpeg -v error -i <file> -f null -` 完整解码一遍。

| 分片格式 | 缺哪一片 | yt-dlp | 文件 |
| --- | --- | --- | --- |
| TS | 中间一片 | 退出码 0 | 能播，无解码错误。时长仍是 12 秒，少 50 帧（2 秒画面），播放时会跳 |
| fMP4 | 中间一片 | 退出码 0 | 能播，同上 |
| fMP4 | init 段（`#EXT-X-MAP`） | 退出码 0，`Skipping fragment 1`，照样输出 `DLPFILE\|` | **完全打不开**：`trun track id unknown, no tfhd was found`、`Invalid data found when processing input` |

yt-dlp 不知道 init 段是关键片段，照样跳过并报告成功。所以「跳过之后算完成」之前，App 必须自己用 ffprobe 检查文件。

## 分片扩展名不是媒体格式（例如 `.image`）

有些 m3u8 把分片放在图片 CDN 上，扩展名是 `.image` 一类。本地复现：

| 下载器 | 结果 |
| --- | --- |
| 原生（yt-dlp 对 m3u8 的默认） | 成功 |
| `--downloader m3u8:ffmpeg` | 失败：`URL … is not in allowed_segment_extensions`，`ERROR: ffmpeg exited with code 3199971767` |
| ffmpeg 加 `--downloader-args "ffmpeg_i:-extension_picky 0"` | 成功 |

`extension_picky 0` 不会放开本机文件。播放列表里一片写成 `file:///C:/Windows/win.ini` 时，ffmpeg 仍然拦下（`blocked for security reasons`）。但它是**静默跳过**这一片并返回 0，yt-dlp 不会打印 `Skipping fragment`。原生下载器遇到 `file://` 直接报错退出（`file:// URLs are disabled by default`）。

所以用 ffmpeg 下载器（直播）时，片段缺失只能靠下载后对比时长发现。

## 带签名 token 的链接

本地服务器模拟 CDN 的签名链接：查询参数 `t=expired` 返回 403，`/needref/` 路径要求 `Referer`。

| # | 情况 | 结果 |
| --- | --- | --- |
| 1 | `master.m3u8?t=OLD` 下到第 3 片中止，再用 `master.m3u8?t=NEW` 下载 | 续传。通用提取器的标题取自路径（`master`），文件名相同，第二次只请求了 `seg002` 到 `seg005` |
| 2 | `?t=expired` | 退出码 1，`ERROR: [generic] master: Unable to download webpage: HTTP Error 403: Forbidden (caused by <HTTPError 403: Forbidden>)` |
| 3 | 要求 Referer、没带 | 和 #2 一样的 403 |
| 4 | `--add-headers "Referer:https://player.example/"` | 成功，manifest 和每个分片的请求都带上了 Referer |

yt-dlp 2026.12.06 的 `--help` 里已经没有 `--referer`，请求头只能用 `--add-headers`。

推论（没有实测）：通用提取器下，不同视频的直链只要都叫 `master.m3u8`，就会得到同一个文件名，第二个会接着第一个的 `.part` 续传，内容会拼错。

重试和跳过的提示走的是 yt-dlp 的 `to_screen`，不是 `report_warning`，所以没有 `WARNING:` 前缀（源码 `downloader/common.py` 的 `report_retry`、`downloader/fragment.py` 的 `report_skip_fragment`）。

## 由此产生的设计变化

- `IO_ARGS` 在 `--print` 后面加 `--no-quiet`。
- 解析器新增两类行：`retry`（`Retrying( fragment N)? \((\d+)/(\d+)\)`）和 `fragment-skip`（`Skipping fragment (\d+)`）。
- `humanizeError` 要把单独一行的 `ERROR: ` 和下一行拼起来。
- 片段缺失的策略（用户 2026-12-12 定）：普通下载用 `--abort-on-unavailable-fragments`。中止后 App 自动重新入队续传，最多 3 次，分别等 30 秒、2 分钟、5 分钟。还是不行，就自动改用跳过模式再下一次。跳过之后用 ffprobe 检查：打不开就判失败，能打开就判完成并标「不完整」。
- 任何跳过过片段的任务，或者用 ffmpeg 下载器的任务，下载后都用 ffprobe 检查，并把时长和 `-J` 的 `duration` 对比。
- m3u8 不传 `--downloader ffmpeg`，用 yt-dlp 默认的原生下载器。直播必须用 ffmpeg 时，加 `--downloader-args "ffmpeg_i:-extension_picky 0"`。

## 没验证

- 默认跳过时，已经生成了完整文件名，再跑一次会不会直接跳过（需要 `--force-overwrites` 才能重新下）。已验证，会跳过，见 `stage3-io.md` #3。
- 整个文件的 HTTP 重试（非分片下载）的实际输出。已验证，见 `stage3-io.md` #5。
- 直播用 ffmpeg 下载器时的进度和错误输出。进度已验证，见 `stage3-io.md` 直播 B。错误输出还没测。
