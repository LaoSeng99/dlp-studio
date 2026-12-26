<div align="center">

![dlp-studio：yt-dlp 的桌面界面](docs/images/hero.webp)

<img src="docs/images/themes.webp" width="49%" alt="支持深色、浅色，也可以跟随 Windows"> <img src="docs/images/preset-to-command.webp" width="49%" alt="选一个预设，就能看到对应的命令">

[![CI](https://github.com/LaoSeng99/dlp-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/LaoSeng99/dlp-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/LaoSeng99/dlp-studio?color=ff6a3d)](https://github.com/LaoSeng99/dlp-studio/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-8f7bff)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-4a5568)

**[下载](https://github.com/LaoSeng99/dlp-studio/releases/latest)** · [功能](#功能) · [工作方式](#工作方式) · [English](README.md)

</div>

dlp-studio 是一个免费、开源的 Windows 应用，给 [yt-dlp](https://github.com/yt-dlp/yt-dlp) 配上清楚的界面。它会自己装好需要的工具，帮你整理下载，并且一直显示实际执行的命令。

![粘贴三个链接，等它们下载完成](docs/images/demo.webp)

> [!NOTE]
> 这个项目的代码全部由 AI 编写，用的是 [Claude Code](https://github.com/anthropics/claude-code)。

## 功能

| | |
| --- | --- |
| **粘贴就下载** | 预设覆盖常见的需求：要音乐还是视频，要最高画质还是老车机也能播的文件。 |
| **自己选规格** | 分别选视频、音频和封装格式，不能搭配的组合会禁用。 |
| **列表** | 把频道和播放列表放在一起同步，只下载你还没有的。 |
| **失败了知道怎么办** | 中断的下载可以接着下，缺了片段会告诉你，每种错误都用平实的话说明。 |
| **直播** | 可以等预定的直播开始，也可以中途停止录制并保留文件。 |
| **什么都不藏** | 命令预览和实际执行用的是同一个参数数组。 |

有三种皮肤，界面有英文和简体中文。

<table>
<tr>
<td width="50%"><img src="docs/images/formats.webp" alt="选视频、音频和封装格式"><br><sub><b>选规格。</b>每一项都写了适合什么场合。</sub></td>
<td width="50%"><img src="docs/images/lists.webp" alt="正在同步的频道列表"><br><sub><b>同步列表。</b>一个频道失败不影响其他频道。</sub></td>
</tr>
<tr>
<td><img src="docs/images/command.webp" alt="列表执行的命令"><br><sub><b>查看命令。</b>也可以复制出来自己运行。</sub></td>
<td><img src="docs/images/presets.webp" alt="编辑预设，旁边显示对应的参数"><br><sub><b>自己做预设。</b>每个开关都显示对应的参数。</sub></td>
</tr>
</table>

## 小而轻

| | |
| --- | --- |
| 安装包 | 3 MB |
| 安装后 | App 本身 8 MB，另外 yt-dlp、FFmpeg 和 deno 约 325 MB |
| 启动 | 打开后约 0.7 秒就能用 |
| 空闲时的内存 | 约 100 MB，其中 App 自己的进程占 4 MB，其余是 WebView2 |
| 空闲时的 CPU | 不到 1% |

它用 [Tauri 2](https://tauri.app) 和 Rust 做成，直接使用 Windows 自带的 WebView2，不用再打包一个浏览器。启动和停止进程的部分是原生代码。以上数字用 v0.1.0 测得，环境是 Windows 11、Ryzen 7 5700X、32 GB 内存。

## 安装

需要 64 位的 Windows 10 或 11。

1. 在 [Releases](https://github.com/LaoSeng99/dlp-studio/releases/latest) 下载 `x64-setup.exe` 文件。
2. 运行它。只装给当前用户，不需要管理员权限。
3. 第一次启动时，App 会从 GitHub 下载 yt-dlp、FFmpeg 和 deno，一共约 160 MB，并逐个校验。

安装包**没有代码签名**，所以 Windows SmartScreen 可能会提示发布者未知。想确认文件没有问题，可以和发布页上的 `SHA256SUMS.txt` 对比：

```powershell
Get-FileHash .\dlp-studio_*_x64-setup.exe
```

## 隐私

没有账号，没有服务器，也不收集使用数据。App 只会访问：

- 你要下载的网站
- GitHub，用来安装组件和检查新版本
- SponsorBlock，只在你打开这个选项时

历史、列表和设置都存在 `%LOCALAPPDATA%\dlp-studio`。卸载 App 不会删除这个文件夹，不需要了可以自己删。

## 工作方式

```mermaid
flowchart LR
  UI[React 界面] -->|参数数组| Rust[Rust, Tauri 2]
  UI --> DB[(SQLite)]
  Rust --> Y[yt-dlp]
  Y --> F[FFmpeg]
  Y --> D[deno]
```

- **只有一个参数数组。** 一个 TypeScript 纯函数把预设变成 `string[]`。预览显示这个数组，Rust 原样执行它。
- **工具互相隔离。** App 用绝对路径运行自己下载的那一份，并带上 `--ignore-config`，不会碰你已经装好的 yt-dlp 和 FFmpeg。
- **取消得干净。** 每个任务都在一个 Windows Job Object 里运行，取消时 yt-dlp 启动的 FFmpeg 也会一起停止。
- **分层。** `core` 是纯逻辑，`store` 管状态，`ui` 负责显示，只有 `platform` 会调用 Tauri。有测试检查这些边界。

## 开发过程

界面前后做了十轮 mockup，背后的决定都记在 [`docs/`](docs) 里。

![早期的三个方向，和它们最后变成的样子](docs/images/rounds.webp)

## 开发

需要 Node.js 24、Rust（MSVC 工具链）和 Visual Studio 的 C++ 生成工具。

```powershell
npm install
npm run tauri dev      # 运行 App
npm run dev:fake       # 在浏览器里运行界面，后端是假的
npm test               # 单元测试
npm run tauri build    # 打安装包
```

## 反馈

欢迎提 [issue](https://github.com/LaoSeng99/dlp-studio/issues) 和 pull request，说明在 [CONTRIBUTING.md](CONTRIBUTING.md)（英文）。

## 致谢

- [yt-dlp](https://github.com/yt-dlp/yt-dlp)：真正负责下载
- [FFmpeg](https://ffmpeg.org) 和 [deno](https://github.com/denoland/deno)：yt-dlp 要用到它们
- [Tauri](https://github.com/tauri-apps/tauri) 和 [React](https://github.com/facebook/react)：App 的基础
- Anthropic 的 [Claude Code](https://github.com/anthropics/claude-code)：编写了代码、测试和大部分文档

## 法律说明

dlp-studio 只是一个界面。它生成 yt-dlp 命令，执行命令，再显示进度。它不支持有 DRM 保护的内容。

请只下载你有权下载的内容。你需要自己遵守所在国家的法律和网站的服务条款。本项目和 yt-dlp、FFmpeg、Anthropic 以及任何网站都没有关联。

截图里的视频名是知识共享（CC）授权的影片或虚构的例子，缩略图是画出来的示意图。

## 许可证

[MIT](LICENSE)。yt-dlp、FFmpeg 和 deno 在运行时下载，各自使用自己的许可证，不随本项目分发。
