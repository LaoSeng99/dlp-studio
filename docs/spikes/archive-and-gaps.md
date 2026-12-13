# archive 判重与只补缺失片段（2026-12-13）

yt-dlp 2026.12.12（onedir）。素材是 ffmpeg `testsrc2` 现场生成的 HLS，每段 2 秒，共 6 段，用本地 HTTP 服务提供，可以随时让指定片段返回 404。参数用 App 的隔离参数，加 `--print`、`--no-quiet`、`--retry-sleep fragment:0`、`--fragment-retries 1`。

## archive 能不能用来判重

| # | 情况 | 结果 |
| --- | --- | --- |
| A1 | 直链 `/a/master.m3u8` 加 `--download-archive arc.txt` | 下载成功，archive 写入 `generic master` |
| A2 | 同一个链接再跑一次 | `[download] master: master has already been recorded in the archive`，退出码 0，不打印 DLPMETA 和 DLPFILE |
| A3 | 另一个视频 `/b/master.m3u8` | **被误判为下载过**，输出和 A2 一样 |

通用提取器的 id 取自路径的文件名，所有 `master.m3u8` 的 id 都是 `master`。所以直链不能靠 yt-dlp 的 archive 判重。用户定：单个下载的判重只查历史库（链接的 host + path，加上非 Generic 提取器的 id），不用 archive 文件。

## 只补缺失的片段

| # | 情况 | 结果 |
| --- | --- | --- |
| S1 | 跳过模式加 `--keep-fragments`，seg002、seg004 返回 404 | 退出码 0，生成 `v.mp4`，同时留下 `v.mp4.part-Frag1/2/4/6`（片段编号从 1 开始，Frag3 对应 seg002） |
| S2 | 片段恢复，参数不变再跑一次 | `v.mp4 has already been downloaded`，不发任何请求 |
| S3 | 删掉 `v.mp4`，保留 Frag，参数不变再跑 | 已有的片段打印 `…part-FragN has already been downloaded`，**只请求 seg002 和 seg004**，拼出完整文件 |
| S4、S5 | 同 S1、S3，加 `-N 4` | 同样只请求缺的片段 |
| G2 | 同 S3，但片段仍然 404 | 照样跳过，重新拼出带缺口的文件，退出码 0。重试只针对缺的那一段 |
| F2 | 改用 `--force-overwrites --keep-fragments` | 6 段全部重新下载。它隐含 `--no-continue`，不复用片段，所以补片段不能用它 |
| M1 | 音视频分开的 HLS（`-f bestvideo+bestaudio`，ffmpeg 合并），视频 seg002、音频 seg004 返回 404 | 片段名带格式：`v.f500.mp4.part-FragN`、`v.faud-en.mp4.part-FragN`。合并后中间文件被删掉，片段保留 |
| M2 | 删掉 `v.mp4` 后再跑 | 两路都只请求缺的片段（`/v/seg002`、`/a/seg004`），再合并一次 |
| R1、R2 | 中止模式：先中止，恢复后续传 | 续传从缺的那一段往后顺序下载（seg002 到 seg005），不能只补中间的空洞 |

## 结论

- 跳过模式带 `--keep-fragments`。要补缺失片段时，先删掉带缺口的成品，再用同样的参数跑一遍。
- yt-dlp 跑完一定会先拼出成品，没有「停在合并之前」的参数，所以做不到「先不合并」。片段留着，成品可以随时删掉重建，效果一样。代价是用户做决定之前，磁盘大约占两倍。
- 成品和片段的对应关系：成品去掉扩展名得到 stem，片段名是 `<stem>.<ext>.part-FragN`，合并格式是 `<stem>.f<format_id>.<ext>.part-FragN`。Rust 的 `files.rs` 按这个规则认片段。
- 失效边界：同一个目录里另有一个同名、扩展名不同的下载（`v.mp4` 和 `v.mkv`）时，它的片段也会被认成这个文件的。format id 里带 `.` 时，片段认不出来，删不掉。

## 由此产生的设计变化

- 设置项「自动跳过无法下载的片段」（默认打开）：普通下载直接用跳过模式，`--fragment-retries 3`，加 `--keep-fragments`（直播不加）。
- 跳过过片段且文件能打开或打不开时，任务进入 `awaiting-gap`，不写历史。用户选「重下缺的片段」（删成品、同参数重跑），或者选「就这样，完成」（删片段、写历史）。
- 粘贴时先查历史库，同一个来源下载过就进入 `awaiting-dup`，默认跳过。

## 真实 App 验证

`node scripts/drive-real.cjs m3u8 gapfill,dup`，结果见下面「运行记录」。

## 运行记录

2026-12-13，`tauri dev` 加 CDP，预设「视频·车机兼容」（`-N` 为 1）。gapfill 的素材是 12 秒、每段 2 秒，共 6 段。

| 场景 | 过程 | 结果 |
| --- | --- | --- |
| gapfill 第一轮 | seg002、seg004 返回 404 | 第 74 秒进入 `awaiting-gap`，跳过片段 `[3, 5]`，`Total fragments` 为 6，留下 4 个 Frag |
| gapfill 补一次 | 恢复 seg002 后点「重下缺的片段」 | 服务器只收到 seg002 一次、seg004 十一次，没有请求别的片段。约 35 秒后再次进入 `awaiting-gap`，`gapRound` 为 1，还缺 `[5]` |
| gapfill 完成 | 点「就这样，完成」 | 状态变成 done，标「缺 1 个片段」。ffprobe 报 12.03 秒，因为 TS 时间戳保留了空洞，所以没有「约 N 秒」。Frag 全部删掉 |
| dup 跳过 | 同一个 m3u8 换了 `?t=` 再贴 | 弹出「这个视频下载过了」，显示上次的文件。点「跳过」以后没有新增卡片，也没有启动 yt-dlp |
| dup 重新下载 | 再贴一次，点「重新下载」 | 接着弹出命名窗口，下载完成，参数里有 `--force-overwrites` |

结束时没有残留的 yt-dlp、ffmpeg、ffprobe 进程。

等待时长：缺片段时，每个缺的片段要重试 10 次，间隔按 `fragment:exp=1:4` 增长，单个片段大约 35 秒才放弃，而且多个缺片段在 `-N 1` 下是串行的。缺 9 段就要五分钟左右才会进入「等你决定」。

用户 2026-12-13 决定：单个下载的跳过模式改回重试 3 次（1、2、4 秒），单个片段约 7 秒放弃。代价是超过 7 秒的抖动也会被当成缺片段，之后可以用「重下缺的片段」补。列表同步不留片段、没法补，所以仍然重试 10 次。
