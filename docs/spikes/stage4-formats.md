# 阶段 4 的格式列表和下载组合（2026-12-25）

yt-dlp 2026.12.12（onedir），App 的隔离参数。素材是两个 CC-BY 视频（Big Buck Bunny、Sintel，Blender Foundation）和本地 ffmpeg 生成的两档 m3u8（640×360、1280×720，8 秒）。

## `-J --no-playlist` 的 `formats`

| # | 问题 | 结果 |
| --- | --- | --- |
| 1 | 排序 | 从差到好。先是 storyboard，再是纯音频，再是带画面的。同分辨率先比帧率，再比编码（H.264 < VP9 < AV1）。最后一条视频和最后一条音频就是 yt-dlp 默认选的（`401+258`、`400+251`）。所以倒过来就能用，不用自己写排序 |
| 2 | 重复 | 同一档同一编码常有两条：`m3u8_native`（没有大小）排在前，`https`（有 `filesize`）排在后。留最后一条，拿到的正好是有大小的 |
| 3 | 帧率 | 同一档会同时有 30 和 60 帧（720p 五条里两条 30、三条 60），要分开显示 |
| 4 | 宽银幕 | Sintel 是 1920×818，网站标 1080p。按短边算会变成 818p，所以按 `max(短边, 长边×9/16)` 归到标准档位，误差 3% 以内。2048×872 归不到，显示 1152p |
| 5 | DRC 音轨 | id 带 `-drc`，`format_note` 带 `DRC`。码率和原版差 1 kbps 以内，但不一定相等，靠码率去重会漏，要按 `format_note` 去掉 |
| 6 | 没有 codec 的音轨 | `233`、`234` 是 m3u8 音频，`vcodec` 是 `none`，`acodec` 是 null，没有码率和大小。有别的音轨时丢掉 |
| 7 | vcodec 和 acodec 都是 null | 两种来源：没写 `CODECS` 的 m3u8（音视频合一），和 IAMF 音频 `773`。有纯视频流时合一格式不列，`773` 也就不会混进来 |
| 8 | 其他编码 | 音频有 AC-3、E-AC-3（384 kbps），老视频有 VP8 |
| 9 | 多档 m3u8 | 没有 `filesize` 和 `filesize_approx`，有 `tbr`（来自 `BANDWIDTH`）和 `duration`，能估体积 |
| 10 | 单个 m3u8 | 只有一个格式，宽高、编码、码率全空 |
| 11 | 大小 | `-J` 的完整输出约 700 KB，所以只存挑过的流，不存原始 JSON |

## 下载组合

素材 635 秒，Opus 源 65 kbps。

| 参数 | 结果 |
| --- | --- |
| AV1 + Opus，`--merge-output-format` mkv / mp4 / webm | 都成功，不转码 |
| VP9 + Opus，mp4 / webm | 都成功，不转码 |
| VP9 + AAC，webm | 下载完才失败：`Postprocessing: Conversion failed!`，退出码 1。界面必须禁用 |
| `-f <opus> -x` | `.opus`，不转码 |
| `-f <aac> -x` | `.m4a`，不转码 |
| Opus → m4a，`--audio-quality 0` | 18.0 MB（源 4.8 MB），约 240 kbps |
| Opus → mp3，`--audio-quality 0` | 17.5 MB，约 230 kbps |
| Opus → flac | 100.3 MB，约 1300 kbps。mock 写的「源体积 × 5」差了四倍 |
| AAC（49 kbps）→ opus，`--audio-quality 0` | 7.2 MB，约 95 kbps |
| Opus → opus | 不重新编码，体积不变 |
| 合一格式 `-f <id>` | 成功，`requested_formats` 是 `[]`，走 `FixupM3u8` |
| `-f` 里的 id 不存在 | 退出码 1，`Requested format is not available`，不会换成别的格式 |

转码后的体积和源没有固定比例，所以用「上面的码率 × 时长」估算。

## 真实 App（`drive-real.cjs format`）

| 场景 | 结果 |
| --- | --- |
| 手选 144p AV1 + Opus | `-f 394+249 --merge-output-format mkv`，ffprobe 是 av1 + opus，matroska |
| 只要音频，保留原始编码 | `-f 249 -x`，`.opus` 存进音乐目录 |
| 只要音频，5.1 AAC 转 Opus | 成功，10 分钟的音频转码约 18 秒 |
| 排队中的任务改成 360p（本地两档 m3u8） | 实际参数和改完时卡片显示的完全一致，输出 360p |
| 等规格时关掉 App，重启再选 | 弹层照常打开，下载成功 |

Big Buck Bunny 最好的 AAC 是 `258`，5.1 声道、388 kbps。原来「车机兼容」的推荐和两个车机预设都会选到它。用户定了视频优先双声道、音乐转 MP3。用 `--load-info-json` 查过新的选择器：

| 元数据 | `video-compat` | `music-compat` |
| --- | --- | --- |
| Big Buck Bunny | `299+140`（双声道） | `258`，转 MP3 时变成双声道 |
| 去掉所有双声道音轨 | `299+258` | `258` |
| 声道数全部未知 | `299+258` | `258` |

ffmpeg 能把 MP3 装进 MP4，但音轨标记是 `.mp3`，不是标准的 `mp4a`，所以视频不用 MP3。

## 没验证

- HDR 和多语言音轨：两个素材都没有。HDR 按 `dynamic_range` 不是 `SDR` 判断。多语言只留和最佳音轨同语言的，依据是 yt-dlp 默认排序先比 `lang`。
- H.265、VP8 的合并。界面里 VP8 和未知编码只允许 MKV。
