# 阶段 5 的列表同步（2026-12-25）

yt-dlp 2026.12.12（onedir），App 的隔离参数。素材是真实的 Blender Studio 频道（只列举，没有下载），和本地 HTTP 服务器上的 RSS 加 ffmpeg 生成的短视频。

## `-J --flat-playlist`

| # | 问题 | 结果 |
| --- | --- | --- |
| L1 | 频道根地址 `/@name` | 4 秒。`entries` 是嵌套的三个 `playlist`：Videos 140、Live 61、Shorts 98。解析要递归展开 |
| L2 | `/@name/videos` | 2 秒，`entries` 直接是视频，`title` 是「Blender Studio - Videos」 |
| L3 | 条目字段 | YouTube 有 `id`、`ie_key`（`Youtube`）、`title`、`url`、`live_status`（根地址里是 null 或 `was_live`）。RSS 的 `id` 和 `ie_key` 都是 null，所以算不出新视频数 |
| L4 | 图片 | 顶层 `thumbnails` 里同时有横幅（1060×175 起，`banner_uncropped`）和头像（900×900，`avatar_uncropped`） |
| L5 | 频道不存在 | 退出码 1，stdout 是 `null`，stderr 是 `ERROR: [youtube:tab] @…: Unable to download API page: HTTP Error 404: Not Found` |
| L6 | 空列表 | 退出码 0，`entries: []` |

## 带 archive 下载（`-i`）

| # | 情况 | 结果 |
| --- | --- | --- |
| S1 | archive 的行格式 | `generic one` 加 CRLF，即提取器名小写、空格、id |
| S2 | 每个视频开始前 | 打印 `[download] Downloading item N of M`，失败和跳过的也有。用它切分每个视频的结果。嵌套的列表每组都从 1 数起 |
| S3 | 已记录的视频 | 只有 `[download] one: One has already been recorded in the archive`，不打印 `video:` 和 `after_move:` |
| S4 | 一个视频 404 | `ERROR: [generic] missing: …`，后面的继续。**整个进程退出码是 1**，所以退出码 1 不等于频道失败 |
| S5 | 不带 archive 重跑，删掉一个文件 | 只补下删掉的，其余 `has already been downloaded`，照样打印 `after_move:` |
| S6 | 文件在硬盘上，archive 里没有 | 跳过下载，并补写进 archive |
| S7 | 两个视频标题相同，模板只有 `%(title)s` | 第二个报 `has already been downloaded`，不下载，**还写进 archive**，以后也不会再下 |
| S8 | S7 的模板加 `[%(id)s]` | 两个文件都在 |
| S9 | 片段 404，跳过模式 | 残缺文件写进 archive |
| S10 | 片段 404，`--abort-on-unavailable-fragments` | 不进 archive，`.part` 和 `.ytdl` 留在 temp，后面的视频继续，退出码 1 |
| S11 | `--match-filters "!is_live & live_status!=?is_upcoming"` | 直播打印 `… does not pass filter (…), skipping ..`，不进 archive，退出码 0 |
| S12 | `-P temp:` 加带子目录的模板 | temp 里建同样的 `<上传者>\` 子目录，下完移走 |

S7 在真实数据上的影响：Blender Studio 的 299 个视频里，有 15 个只用了 3 个标题，会丢 12 个。

## 结论

- 文件名用 `%(uploader)s/%(title)s [%(id)s].%(ext)s`，列表任务带中止参数（用户 2026-12-25 定）。
- 正在直播和预定的直播跳过，否则一个长直播会一直占着下载名额。
- 失效边界：新视频数靠 `ie_key` 和 `id` 拼出 archive 行来估。提取器下载时换了名字或 id 的网站会估错，但下不下仍由 yt-dlp 按 archive 决定。

## 真实 App（`drive-real.cjs lists`）

| 场景 | 结果 |
| --- | --- |
| A 四个视频，一个 404 | 新增 3 个，失败 1 个。再同步没有新增。404 恢复后补上 1 个。删掉一个文件后勾「重新下载」，只下那一个，勾选自动取消 |
| B 一个视频缺片段 | 不进 archive，`.part` 保留。片段恢复后只请求 seg001 和 seg002 |
| C 两个视频同名 | 两个文件都在 |
| D 下载中停止 | 81 ms，没有残留进程。再同步从第 3,150,999 字节接着下。同步中 reload 后频道回到空闲，没有残留进程。同步中删除列表：archive 和 temp 没了，已完成的文件还在 |
| E 真实的 CC BY 4.0 播放列表，7 首 | 全部转成 MP3。第二次同步 1.4 秒，没有新增 |

两个坑：

- 通用提取器拿文件名当视频 id。RSS 里几个不同目录的 `master.m3u8` 会算成同一个视频，只下一个。
- plugin-sql 把 JS 的布尔值绑成 JSON 文本，`CHECK (redownload_next IN (0, 1))` 会拒绝。sql.js 会转成 0/1，所以 fake 测不出来。现在统一由 `sqlParams` 转换。

没有验证：预定直播（`is_upcoming`）没有素材，只验证了正在直播的情况。
