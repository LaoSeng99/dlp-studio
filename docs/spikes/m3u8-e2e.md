# 直链 m3u8 真实端到端（2026-12-13）

真实 `tauri dev` 窗口，用 `node scripts/drive-real.cjs m3u8 [场景,…]` 驱动。素材全部由 bin 里的 ffmpeg 现场生成（`testsrc2` / `smptebars` / `testsrc` 加 `sine`），本地 HTTP 服务提供，没有第三方内容。预设是视频·车机兼容，保存目录临时改到 `%TEMP%`，跑完恢复。自动续传的间隔用 `__dlp.retryDelays` 调成 1.5 秒，yt-dlp 自己的分片重试（10 次，`--retry-sleep fragment:exp=1:8`）照常。

## 结果

| # | 场景 | 结果 |
| --- | --- | --- |
| 1 | 两个不同内容、都叫 `master.m3u8` 的直链，都用默认名 | `master-d93cf16c.mp4`（12.03 秒）和 `master-4816818d.mp4`（8.03 秒），不再撞名。各跑了一次 ffprobe |
| 2 | 命名窗口输入 `命名测试: 片头` | 文件 `命名测试_ 片头.mp4`，冒号被替换。8.03 秒 |
| 3 | 第 2 个分片（`seg001.ts`）返回 404 | 每次中止要等 yt-dlp 重试 10 次，约 64 秒。3 轮自动续传后换成跳过模式，329 秒时完成，标成「缺 1 个片段」。FixupM3u8 重新封装后时间戳是连续的，ffprobe 时长仍是 12.03 秒，所以只能靠 `skippedFragments` 判断缺片段，靠时长判断不出来 |
| 4 | 分片改名为 `~tplv-origin.image`，每片前面加一张 PNG | yt-dlp 默认的原生下载器加 FixupM3u8 直接处理好了（mp4，12.03 秒），检查通过，没有触发 App 的重新封装。和 `disguised-hls.md` #1 一致 |
| 5 | 播放列表带 `t=old` 时返回 403 | 判为 `denied`，不自动重试。在 J1 弹层换成 `t=new` 并填来源页，参数里多了 `--add-headers Referer:https://player.example/`，文件名还是第一次的 `master-d1d1ea22.mp4`（hash 只算主机和路径），下载完成 |
| 6 | 滑动窗口直播（ffmpeg `-hls_list_size 6`，没有 ENDLIST） | DLPMETA 判为直播，计数是 `running 0 · live 1`，不占下载名额。录了约 8 秒后点「停止并保存」，yt-dlp 正常收尾，文件 `master 2026-12-13 18_30-660ff1ef.mp4`（yt-dlp 会给直播标题加日期时间），9.96 秒，可以打开 |

跑完以后 `Get-Process yt-dlp, ffmpeg, ffprobe` 没有残留进程（生成直播的 ffmpeg 已排除）。截图在 `e2e/visual/out/real/m3u8-*.png`（不进 git）。

## 由此产生的改动

- 卡片标题优先用用户起的名字。直链的标题几乎都是 `master`，四张卡片根本分不清。
- 测试服务器的 403 只拦播放列表本身。真实的签名 CDN 换新播放列表时，分片的 token 也会一起换。

## 没验证

- App 的重新封装（`ffmpeg -f mpegts … -c copy`）只在 fake 和 `disguised-hls.md` #6 的命令行上验证过。真实流程里 yt-dlp 的 FixupM3u8 先把问题修好了，没有走到这一步。
- 换 token 以后接着已下载的 `.part` 续传：这次 403 发生在播放列表阶段，还没有 `.part`。续传本身在 `retry-fragments.md` #1 用命令行验证过。

## 之后：缩短 yt-dlp 自己的分片重试

第 3 个场景暴露的体验问题：yt-dlp 自己要先重试约 1 分钟才中止。`IO_ARGS` 改成 `--fragment-retries 3` 加 `--retry-sleep fragment:exp=1:4`（等 1、2、4 秒）以后重跑：第一次中止从约 63 秒降到 7.1 秒，整个流程（3 轮续传加跳过模式）从 325 秒降到 45 秒，结果不变。代价是短暂的网络抖动超过 7 秒也会中止一次，由 App 的自动续传接着下（同一份参数，`.part` 不丢）。跳过模式下也只重试 3 次，所以抖动更容易被当成缺片段跳过，最后标成「不完整」。

## 重跑：round6 之后（2026-12-13，`62e6bec`）

round6 加了「自动跳过无法下载的片段」（默认打开），命名窗口也改成点「用默认名」。脚本跟着改过，`node scripts/drive-real.cjs m3u8` 全部重跑。这时单个下载的片段重试已经改回 3 次，跳过模式也一样。

| # | 场景 | 结果 |
| --- | --- | --- |
| 1 | 两个 `master.m3u8`，点「用默认名」 | `master-d93cf16c.mp4`（12.03 秒）和 `master-4816818d.mp4`（8.03 秒），和第一次相同 |
| 2 | 输入 `命名测试: 片头` | `命名测试_ 片头.mp4`，8.03 秒 |
| 3 | 先关掉自动跳过，`seg001.ts` 返回 404 | 中止 3 轮后换成跳过模式，进入「等你决定」，点「就这样，完成」。约 45 秒完成，标「缺 1 个片段」，12.03 秒 |
| 4 | 伪装成 `.image` 的分片 | 完成，12.03 秒 |
| 5 | 过期 token | 先判为 `denied`，换链接并填来源页后完成，参数带 `Referer:https://player.example/` |
| 6 | 直播，停止并保存 | 完成，14.00 秒 |
| 7 | gapfill：seg002、seg004 返回 404 | 约 15 秒进入「等你决定」（重试 10 次时是 74 秒）。补片段时只请求了 seg002 一次、seg004 四次，约 7 秒后还缺 `[5]`。点「就这样，完成」后 Frag 全部删掉 |
| 8 | dup | 「跳过」不加卡片、不启动 yt-dlp。「重新下载」带 `--force-overwrites` |

全部 94 秒跑完，结束时没有残留进程。
