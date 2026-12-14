# 阶段 3 的 IO 参数和直播停止（2026-12-13）

yt-dlp 2026.12.12（onedir），ffmpeg N-129923。素材全部用 ffmpeg `testsrc` 加 `sine` 现场生成，本地 HTTP 服务提供：12 秒点播 HLS（第 3 片 404）、音视频分开的 DASH、10 秒 MP4、300 秒滑动窗口的直播 HLS（没有 `#EXT-X-ENDLIST`）、前几次请求返回 503 的路由。参数用 App 的隔离参数加上最终版 `IO_ARGS`（`src/core/args/build.ts`），每个场景的完整输出都逐行喂给 `parseLine` 核对过。

## 结论

| # | 问题 | 结果 |
| --- | --- | --- |
| 1 | `--print "video:DLPMETA\|…"` 能不能用 | 能。在 `[info] … Downloading 1 format(s)` 之后、下载开始之前输出一行。没有的字段直接从 JSON 里省略，不是 `null`。`.{…}` 里面不能再嵌套 `{…}`，嵌套了整行变成 `NA`，所以 `requested_formats` 单独用一条 `video:DLPFMTS\|…` 输出。单一格式时它是 `[]` |
| 2 | `--progress-template` 里能不能用 `%(info.format_id)s` 区分流 | 能。合并下载时视频流和音频流各自带自己的 id（DASH 上是 `0` 和 `1`）。`%(info.vcodec)s` 不可靠：点播 HLS 的播放列表没有 `CODECS`，输出 `NA`。所以用 `DLP\|` 行的 format_id 去 `DLPFMTS` 里查 vcodec 和 acodec |
| 3 | 默认跳过之后再跑一次，要不要 `--force-overwrites` | 要。原样再跑输出 `[download] <path> has already been downloaded`，退出码 0，不下载。加了 `--force-overwrites` 先输出 `Deleting existing file`，再重新下载。它隐含 `--no-continue`，所以只能用在「重新下载」，不能用在中止后的自动续传 |
| 4 | 文件已经存在时 after_move 还打不打印 | 打印。顺序是 `has already been downloaded`，一条 `status: finished` 的 `DLP\|` 行，`MoveFiles`，然后是 `DLPFILE\|` |
| 5 | 重试和跳过的提示（`--no-quiet` 之后） | 分片：`[download] Got error: HTTP Error 404: Not Found. Retrying fragment 3 (1/3)...`，跳过：`[download] fragment not found; Skipping fragment 3 ...`。整个文件：`[download] Got error: HTTP Error 503: Service Unavailable. Retrying (1/5)...`，发生在 `Destination` 之前。`--retry-sleep` 每次重试后输出 `Sleeping 1.00 seconds ...`，没有前缀 |
| 6 | 提取阶段遇到 503 | generic 提取器请求网页时不重试，直接 `ERROR: [generic] clip: Unable to download webpage: HTTP Error 503`，退出码 1 |
| 7 | generic 点播 HLS 的时长 | `DLPMETA` 里有 `duration`（12），yt-dlp 自己累加了 EXTINF。App 不用再自己算 |
| 8 | 中止模式 | 和 2026.12.06 一样：单独一行 `ERROR: `，下一行 `Giving up after 1 retries`，再一行 `ERROR: fragment 3 not found, unable to continue`，留下 `.part` 和 `.ytdl` |
| 9 | `-J --no-playlist` 加 `-f`（2026-12-13，本地 DASH 和单个 MP4） | `-J` 按 `-f` 选格式（#10 证明 `-f` 生效）。合并时输出 `requested_formats`，`format_id` 是 `0+1`，`_type` 是 `video`。单文件时没有 `requested_formats`，`format_id` 是 `mp4`。generic 的 DASH 和 MP4 都没有 `filesize`、`filesize_approx`、`duration` |
| 10 | `-f` 选不到格式 | `-f best` 用在只有 DASH 的素材上时，`-J` 退出码 1，`ERROR: [generic] manifest: Requested format is not available. Use --list-formats for a list of available formats`。所以预取带预设的 `-f` 时，「先选规格」的预取要去掉 `-f`（`Job.prefetch.anyFormat`），不然选规格的弹层拿不到格式列表 |

## 直播

| # | 情况 | 结果 |
| --- | --- | --- |
| A | 不加 `--downloader ffmpeg` | yt-dlp 识别出 `is_live`（`DLPMETA` 里是 `true`，标题自动拼上日期时间），自动改用 ffmpeg 下载器，不出现原生下载器的那条 WARNING |
| B | 录制中的进度 | 没有 `DLP\|` 行，只在结束时有一条 `finished`。进度只有 ffmpeg 在 stderr 的 `frame=… size= 256KiB time=00:00:18.00 …`，**行与行之间只有 CR**。runner 原来只按 LF 切行，会把这些行粘在一起，直到下一个 LF 才发出来 |
| C | `--hls-use-mpegts` | 录制中 ffmpeg 总是往 `.part` 里写 MPEG-TS，加不加都一样。加了只是跳过结束后的 `FixupM3u8`，结果是扩展名 `.mp4`、内容 MPEG-TS 的文件。不加就转成真正的 MP4 |
| D | `AttachConsole(子进程) + GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0)` | 能正常收尾。ffmpeg `Exiting normally, received signal 2`，yt-dlp `[ffmpeg] Interrupted by user`，然后照常 `FixupM3u8`、`MoveFiles`、`DLPFILE\|`，退出码 0，没有残留进程，文件完整可播 |
| E | 改发 `CTRL_BREAK_EVENT` | yt-dlp 退出码 `0xC000013A`，没机会收尾。ffmpeg 收尾了，留下可播的 `.part`，但没改名，也没有 `DLPFILE\|`。发送方自己也被杀掉：`SetConsoleCtrlHandler(NULL, TRUE)` 只挡 Ctrl+C，不挡 Ctrl+Break |
| F | 关掉进程树（等同于关 Job Object） | 留下 `.part`（MPEG-TS），可播，但最后约 4 秒在缓冲区里，丢了 |
| G | 父进程先 `SetConsoleCtrlHandler(NULL, TRUE)` 再 spawn | 子进程继承「忽略 Ctrl+C」，D 的做法完全无效 |

前提：runner 用 `CREATE_NO_WINDOW` spawn，每个子进程有自己的隐藏控制台，所以 Ctrl+C 只会发到这一个任务的进程树。

## 由此产生的改动

- `IO_ARGS` 定稿：`DLP|%(info.format_id)s|%(progress)j`，新增 `DLPMETA`、`DLPFMTS`、`--no-quiet`、`--retry-sleep http:exp=1:8`、`--retry-sleep fragment:exp=1:8`。默认重试 10 次时，单个分片最多等大约 1 分钟才放弃。
- `parse.ts` 新增 `meta`、`formats`、`retry`（带 `reason`）、`fragment-skip`、`already-downloaded`、`ffmpeg-progress`。`progress` 加 `formatId` 和 `totalApprox`（分片下载只有 `total_bytes_estimate`）。
- runner 的 `read_lines` 把单独的 CR 也当作行结束，CRLF 只算一次。
- 直播「停止并保存」用 D 的做法。发送方必须先忽略 Ctrl+C，否则会被自己发的信号杀掉。因为 G，发送放在另一个短命进程里做（`dlp-studio.exe --send-ctrl-c <pid>`），App 主进程的控制台状态始终不变。

## -P temp（2026-12-14，yt-dlp 2026.12.12）

本地 ffmpeg 生成的 HLS，参数 `-P <home> -P temp:<home>\.dlp-studio\<key> -o '%(title)s.%(ext)s'`。`-o` 必须是相对路径，否则 `-P` 会被忽略（`--help`）。

| # | 做法 | 结果 |
| --- | --- | --- |
| A | 跳过模式加 `--keep-fragments`，seg002 返回 404 | `.part-FragN` 留在 temp 目录，成品移到 home。`after_move:filepath` 打印的是 home 里的路径 |
| B | 下到一半杀掉进程，再用同一份参数跑 | `.part` 和 `.ytdl` 在 temp 里，第二次续传成功。之后 temp 目录变成空目录留着，yt-dlp 不删 |
| C | 视频和音频分开的两路流，下到一半杀掉 | 第二次跑时，已下完的 `.f793.mp4` 报 has already been downloaded，音频接着 `.part` 续传，在 temp 里合并后移到 home |
| D | A 之后删掉成品，恢复 seg002，再跑一次 | 只请求了 seg002，成品时长完整（12.03 秒）。所以补片段在 temp 模式下照样能用 |

由此产生的改动：单个下载都带 `-P temp:`，目录名是整条链接的 hash（`core/urls.ts` 的 `tempKey`）。完成时删掉 temp 目录，取消时也删，失败的任务留着给「重试」续传。补片段改成到 temp 里找片段（`files.rs` 的 `discard_gap_output`）。

## 没验证

- 加了 `-N` 并发分片后的重试输出。
- 直播用 ffmpeg 下载器、分片扩展名是 `.image` 时，`extension_picky` 的问题（`retry-fragments.md` 里只验证了点播）。
- 从 GUI 进程（没有控制台）发 Ctrl+C。这次的发送方是控制台程序，先 `FreeConsole` 再 attach，理论上一样，要在 Rust 实现时用 cargo test 验证。
