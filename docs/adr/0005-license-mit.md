# ADR-0005: 本仓库用 MIT

- 状态：Accepted（2026-12-06）

## 决策

本仓库代码用 MIT。依赖在运行时下载，不随仓库或安装包分发，所以 ffmpeg 的 GPL 不传染到本仓库。

## 约束

- 不能复制 AGPL / GPL 项目的代码，例如 Open Video Downloader（AGPL-3.0）。只参考设计和交互。
- 可以参考或借用 MIT / BSD 项目，例如 Parabolic（MIT）、YoutubeDLSharp（BSD-3），借用时保留原版权声明。
- yt-dlp 本身是 Unlicense，无约束。
