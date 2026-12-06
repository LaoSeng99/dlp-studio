# ADR-0003: 依赖首次启动时下载，并与系统已装版本隔离

- 状态：Accepted（2026-12-06）

## 决策

- yt-dlp、ffmpeg（含 ffprobe）、deno 在首次启动时下载到 `%LOCALAPPDATA%\dlp-studio\bin`，校验 checksum，不打进安装包。
- 调用永远用绝对路径，不查 PATH。
- 每次调用 yt-dlp 固定带（M0 已验证，见 `docs/spikes/m0.md`）：
  - `--ignore-config`：不读用户自己的 yt-dlp 配置
  - `--no-plugin-dirs`
  - `--ffmpeg-location <bin>`
  - `--no-js-runtimes --js-runtimes deno:<bin\deno.exe>`
  - `--cache-dir <app cache>`
  - `--encoding utf-8`：默认 cp1252 会把中文变乱码
- spawn 时：`CREATE_NO_WINDOW`，`PATH` 设成最小值（不设的话 yt-dlp 会读到系统 PATH 里的 ffmpeg / phantomjs），每个任务一个 Job Object（kill-on-close）。
- yt-dlp 用 onedir 版（`yt-dlp_win.zip`），启动比 onefile 快 4 倍，进程树也少一层。
- 来源：yt-dlp 官方 release、deno 官方 release、yt-dlp/FFmpeg-Builds `win64-gpl`（只取 ffmpeg.exe 和 ffprobe.exe）。
- 更新由 App 自己做：下载 → 校验 GitHub release asset 的 digest → 队列空闲时替换目录（Windows 下运行中的 exe 被锁）。不用 yt-dlp 的 `-U`。

## 为什么首次下载而不是打包

- 常用的 Windows ffmpeg 构建是 GPL 版（含 libx264/libx265）。打包分发 GPL 二进制要附授权并提供源码获取方式，运行时下载不算本项目分发。
- 安装包小，依赖可独立更新。

## 为什么需要 deno

yt-dlp 2025.11.12 起，YouTube 需要外部 JS 运行时，默认只启用 deno。没有时会报 "No supported JavaScript runtime could be found"，部分格式缺失。参考 https://github.com/yt-dlp/yt-dlp/issues/15012

## 网络边界

App 没有自己的服务器。但首次下载依赖和更新提醒要访问 GitHub Releases，所以不是完全离线。

## 失效边界

- 用户离线首次启动：无法使用，需要明确的引导界面和重试。
- 上游改了发布资产的文件名：下载器要按 release asset 名匹配，匹配失败要报清楚，不静默失败。
- 按 release asset 名下载，上游改名就会失败，失败要报清楚。
- Job Object 在 spawn 之后才 assign，子进程理论上可能先派生孙进程（实际风险低，见 m0.md）。
