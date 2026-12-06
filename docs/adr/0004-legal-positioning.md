# ADR-0004: 法律定位与硬规则

- 状态：Accepted（2026-12-06）
- 非法律意见，只是根据公开案例划的边界。

## 背景

- 2020：RIAA 用 DMCA 让 GitHub 下架 youtube-dl，通知点名了测试用例里的唱片公司歌曲。GitHub 后来认定代码不违反反规避条款，恢复了仓库。
- 2024-11：德国汉堡高等法院驳回 Uberspace 上诉，认定 youtube-dl 绕过技术保护措施，托管其官网的主机商担责。
  https://torrentfreak.com/court-rejects-appeal-of-youtube-dl-hosting-provider-uberspace-241127/

结论：「低调不宣传」和「核心是 yt-dlp」都不构成保护。现实的最坏情况是 repo 被 DMCA 下架。

## 硬规则

1. README、截图、测试、示例里不出现有版权的音乐 / MV / 影视内容。示例用 Creative Commons 或公有领域视频。
2. 名称、图标、界面不使用 YouTube 或其他平台的商标与 logo。支持的平台只用文字列出，来源是 `yt-dlp --list-extractors`。
3. 不支持 DRM 内容，不加任何绕过 DRM 的功能。
4. 文案定位为「yt-dlp 的图形前端」，不写「下载 YouTube 音乐 / 视频」之类的宣传语。
5. README 写明：用户自行负责遵守所在地法律和平台条款。

## 失效边界

这些规则降低的是被投诉的概率，不能消除。对方要投诉时，以上做法只影响结果是否站得住。
