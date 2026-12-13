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

- 设置项「自动跳过无法下载的片段」（默认打开）：普通下载直接用跳过模式，`--fragment-retries 10`，加 `--keep-fragments`（直播不加）。
- 跳过过片段且文件能打开或打不开时，任务进入 `awaiting-gap`，不写历史。用户选「重下缺的片段」（删成品、同参数重跑），或者选「就这样，完成」（删片段、写历史）。
- 粘贴时先查历史库，同一个来源下载过就进入 `awaiting-dup`，默认跳过。

## 真实 App 验证

`node scripts/drive-real.cjs m3u8 gapfill,dup`，结果见下面「运行记录」。

## 运行记录

（待补）
