# 阶段 7 spike：报错原文和播放列表查询

yt-dlp 2026.12.12，2026-12-25。「触发」是在本机真的跑出来的，「源码」是从 yt-dlp 的源码里读到的，没有触发过。

## 报错原文

| 情况 | 原文 | 来源 |
| --- | --- | --- |
| 没有写权限 | `Unable to create directory: [WinError 5] Access is denied: '…'` | 触发 |
| 文件夹的位置上是一个文件 | `Unable to create directory: [WinError 183] Cannot create a file when that file already exists` | 触发 |
| 盘符不存在 | `Unable to create directory: [WinError 3] The system cannot find the path specified: 'Q:\\'` | 触发 |
| `.part` 被别的程序锁住 | `unable to open for writing: [Errno 13] Permission denied: '….part'` | 触发 |
| 成品被别的程序锁住（要覆盖时） | `Unable to download video: [WinError 32] The process cannot access the file because it is being used by another process: '…'` | 触发 |
| 磁盘满 | `unable to write data: [Errno 28] No space left on device` | 源码 `downloader/http.py:277` |
| 请求太频繁 | `HTTP Error 429: Too Many Requests` | 触发 |
| Cloudflare 拦截 | `Got HTTP Error 403 caused by Cloudflare anti-bot challenge; try again with  --extractor-args "generic:impersonate"` | 触发 |
| 证书有问题 | `[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed` | 触发 |
| 直播还没开始 | `This live event will begin in 3 days.` | 触发，两个真实的预告 |
| DRM | `This video is DRM protected` | 源码 |
| 怀疑是机器人 | `Sign in to confirm you're not a bot`，后面跟着 cookies 提示。撇号可能是弯的 | 源码 |
| 年龄限制 | `Sign in to confirm your age`，后面跟着 cookies 提示 | 源码 |
| YouTube 要验证码 | `YouTube is requiring a captcha challenge before playback` | 源码 |
| YouTube 限流 | `This content isn't available, try again later … has been rate-limited by YouTube for up to an hour` | 源码 |

由此定下的规则顺序：

- 机器人验证要排在「需要登录」前面。两者都带 cookies 提示，排在后面就永远匹配不到。
- Cloudflare 要排在「链接被拒绝」前面，因为它的文字里也有 `HTTP Error 403`。
- `[WinError 32]` 带着 `Unable to download video`，不能把这句话当成网络问题。
- 断网时的四种报错（DNS、拒绝连接、超时、代理不通）原来的规则都能认出来。

## 播放列表查询

`-J --flat-playlist --playlist-items 0` 加在 `watch?v=…&list=…` 上：

| 链接 | 结果 | 用时 |
| --- | --- | --- |
| 普通播放列表 | `_type: playlist`，有 `title`、`playlist_count`、`uploader` | 约 2 秒 |
| 合辑（`RD…`）、稍后观看（`WL`）、不存在的 id | `_type: video` | 约 5 秒 |

`webpage_url` 是播放列表自己的链接（`https://www.youtube.com/playlist?list=…`），新建列表时用它，不用原来带 `v=` 的那个。

`--no-playlist --flat-playlist --playlist-items 1:3 --print id` 加在别的写法上：

| 链接 | 结果 |
| --- | --- |
| `/playlist?list=…`、`/watch?list=…`（没有 `v=`）、`music.youtube.com/playlist?list=…` | 列出整个列表，`--no-playlist` 无效 |
| `/playlist?v=…&list=…` | 只有这一个视频 |
| 频道页（`/@name`、`/@name/videos`、`/channel/…`） | 列出整个频道，`--no-playlist` 无效 |
| 网站首页（`youtube.com/`） | 转到推荐页，没登录时 0 个条目，退出码 0 |

## 其他网站的合集页

`-J --no-playlist --flat-playlist --playlist-items 1:3`，用时 1–5 秒。`--no-playlist` 对下表中 `_type: playlist` 的页面都无效。

| 页面 | `_type` | 条目 |
| --- | --- | --- |
| Bandcamp 专辑和艺人页、SoundCloud 合集、Vimeo 频道、Dailymotion、TED、Niconico、Mixcloud、media.ccc.de | `playlist` | 指向别的页面的链接（`url` 或 `url_transparent`） |
| 一条有多个视频的推文 | `playlist` | 内嵌的视频，没有 `_type` |
| archive.org 上有 23 个音轨的一页 | `playlist` | 内嵌的视频，没有 `_type` |
| Bilibili 分 P 视频 | `video` | 只有 p01 |

`playlist_count` 不一定有。没有查到结果的：Bilibili 空间页（412）、Twitch 合集（0 个条目）。

不加 `-J` 时（`--simulate --no-quiet`），日志都在 stdout，顺序如下：

```
[download] Downloading playlist: <名字>
[<来源>] Playlist <名字>: Downloading 22 items of 22
[download] Downloading item 1 of 22
[Bandcamp] Extracting URL: …        ← 条目是链接时才有这一行
[info] …: Downloading 1 format(s): …
```

内嵌的条目在 `item 1 of N` 之后直接是 `[info]`。所以 `item` 行后面紧跟 `Extracting URL` 就是合集，这时第 1 个文件还没开始下载。
