# 阶段 6：预设开关的真实行为（2026-12-25）

yt-dlp 2026.12.12。素材全部是 ffmpeg 生成的 30 秒短片，用自造的 info JSON（`--load-info-json`）加本地 HTTP 服务器给出字幕、章节、封面和假的 SponsorBlock 接口，所以每种情况都能单独控制。

## 字幕

| # | 情况 | 结果 |
| --- | --- | --- |
| S1 | `--embed-subs --write-auto-subs`，英文既有人工字幕也有自动字幕 | **嵌进去的是自动字幕，人工的没了** |
| S2 | S1 再加 `--write-subs` | 人工优先，自动补缺。但 `.vtt` 文件留在成品旁边。再加 `--compat-options no-keep-subs` 就不留 |
| S3 | 某个字幕 404 | 整个视频失败，退出码 1。加 `-i` 后只是警告，视频正常，退出码 0 |
| S4 | 视频没有列出的语言 | 忽略，没有警告 |
| S5 | 音乐（`-x`）带字幕参数 | 嵌不进去，在 MP3 旁边留下一个 `.vtt` |

## 封面

| # | 情况 | 结果 |
| --- | --- | --- |
| C1 | MP4、MKV、MP3、Opus，封面是 JPG 或 WebP | 都成功 |
| C2 | WebM | `ERROR: Postprocessing: Supported filetypes…`，退出码 1，成品留在 temp。合并没指定容器时 yt-dlp 会自己换 MKV，单文件的 WebM 不会 |
| C3 | C2 加 `--remux-video "mp4>mp4/mkv>mkv/m4a>m4a/mov>mov/mkv"` | WebM 转封装成 MKV，封面在。原本就是 MP4 / MKV 的不动 |
| C4 | 封面 404 | 只提示没有封面，退出码 0 |
| C5 | 强制转码（`--recode-video mp4`） | 转码先跑，封面、字幕、元数据都在 |

## 章节和去片段

| # | 情况 | 结果 |
| --- | --- | --- |
| K1 | `--split-chapters` | 章节文件直接写到输出目录，不在 temp 里，删 temp 不会丢。完整的那个文件也在，`DLPFILE` 只打印它 |
| K2 | 主模板带 `%(uploader)s/` | 章节文件**落在输出目录的最外层**，因为它们不用主 `-o`。用 `-o "chapter:%(uploader)s/…"` 就跟着走 |
| K3 | 没有章节的视频 | 提示一句，退出码 0 |
| K4 | `--sponsorblock-remove` 去掉 7 秒 | 成品 23 秒，字幕和章节跟着对齐。`-J` 的时长还是 30 秒，拿它比会误判成「不完整」。只有 YouTube 有数据 |

## 文件名

| # | 情况 | 结果 |
| --- | --- | --- |
| F1 | 270 个汉字的标题，加 `%(title).200s` 和子文件夹 | 正常。总路径 305 个字符也能写 |
| F2 | 同一个标题，不截断 | `[Errno 22] Invalid argument`，**下载失败**。NTFS 的单个文件名上限是 255 个字符 |

## 结论（已写进 `core/args/build.ts`）

- 开「包含自动字幕」时输出 `--write-subs --write-auto-subs --compat-options no-keep-subs`。
- 开「嵌入字幕」的单个下载加 `-i`。列表本来就有。
- 音乐不输出字幕参数。
- 视频开「封面」时加 C3 的转封装规则。用户在规格弹层里选了 WebM，就保留 WebM，不嵌封面。
- 「按章节拆分」带上和主模板相同的子文件夹，标题截到 100 字，章节名截到 80 字。
- 下载后检查时长时，YouTube 加 SponsorBlock 的任务不和 `-J` 的时长比。
- 失效边界：`-i` 也会让后处理的错误不中断流程，成品会移到输出目录，但退出码仍然是 1，所以任务照样判失败。
