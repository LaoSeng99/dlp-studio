# ADR-0003: 依赖首次启动时下载，并与系统已装版本隔离

- 状态：Accepted（2026-12-06）

## 决策

- yt-dlp、ffmpeg（含 ffprobe）、deno 在首次启动时下载到 `%LOCALAPPDATA%\dlp-studio\bin`，校验 checksum，不打进安装包。
- 调用永远用绝对路径，不查 PATH。
- 每次调用 yt-dlp 固定带：
  - `--ignore-config`：不读用户自己的 yt-dlp 配置
  - `--ffmpeg-location <bin>`
  - `--js-runtimes deno:<bin\deno.exe>`
  - `--cache-dir <app cache>`
  - 待 M0 验证：`--no-plugin-dirs`
- yt-dlp 更新用它自带的 `-U` / `--update-to`（只对 standalone exe 有效），队列空闲时才允许更新（Windows 下运行中的 exe 被锁）。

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
- 待定：ffmpeg 用 yt-dlp/FFmpeg-Builds（带 yt-dlp 集成补丁）还是 BtbN 的 GPL 构建。M0 决定。
