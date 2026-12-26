<div align="center">

![dlp-studio: a desktop app for yt-dlp](docs/images/hero.webp)

<img src="docs/images/themes.webp" width="49%" alt="Dark or light, or same as Windows"> <img src="docs/images/preset-to-command.webp" width="49%" alt="Pick a preset, see the command">

[![CI](https://github.com/LaoSeng99/dlp-studio/actions/workflows/ci.yml/badge.svg)](https://github.com/LaoSeng99/dlp-studio/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/LaoSeng99/dlp-studio?color=ff6a3d)](https://github.com/LaoSeng99/dlp-studio/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-8f7bff)](LICENSE)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-4a5568)

**[Download](https://github.com/LaoSeng99/dlp-studio/releases/latest)** · [Features](#features) · [How it works](#how-it-works) · [简体中文](README.zh-CN.md)

</div>

dlp-studio is a free, open-source Windows app that puts a clear interface on top of [yt-dlp](https://github.com/yt-dlp/yt-dlp). It sets up its own tools, keeps your downloads organised, and always shows you the exact command it runs.

![Pasting three links and watching them finish](docs/images/demo.webp)

> [!NOTE]
> The code in this project is written entirely by AI, with [Claude Code](https://github.com/anthropics/claude-code).

## Features

| | |
| --- | --- |
| **Paste to download** | Presets cover the common cases: music or video, best quality or a file that plays in an old car stereo. |
| **Pick the format yourself** | Choose the video, audio and container. Combinations that don't work are disabled. |
| **Lists** | Group channels and playlists, then sync them. Only what you don't have yet is downloaded. |
| **Failures you can act on** | Interrupted downloads resume, missing pieces are reported, and each error is explained in plain words. |
| **Live streams** | Wait for a scheduled stream, or stop a recording and keep the file. |
| **Nothing hidden** | The command preview and the process use the same argument array. |

Three themes, in English and Simplified Chinese.

<table>
<tr>
<td width="50%"><img src="docs/images/formats.webp" alt="Choosing the video, audio and container"><br><sub><b>Pick a format.</b> Each option says what it is good for.</sub></td>
<td width="50%"><img src="docs/images/lists.webp" alt="A list of channels being synced"><br><sub><b>Sync a list.</b> One channel failing doesn't stop the others.</sub></td>
</tr>
<tr>
<td><img src="docs/images/command.webp" alt="The commands run for a list"><br><sub><b>See the command.</b> Copy it and run it yourself if you like.</sub></td>
<td><img src="docs/images/presets.webp" alt="Editing a preset, with the matching yt-dlp arguments"><br><sub><b>Make your own preset.</b> Every switch shows its argument.</sub></td>
</tr>
</table>

## Small and light

| | |
| --- | --- |
| Installer | 3 MB |
| Installed app | 8 MB, plus about 325 MB for yt-dlp, FFmpeg and deno |
| Ready to use | about 0.7 seconds after launch |
| Memory when idle | about 100 MB, of which the app's own process uses 4 MB and WebView2 the rest |
| CPU when idle | less than 1% |

Built on [Tauri 2](https://tauri.app) and Rust, it uses the WebView2 that comes with Windows instead of shipping its own browser. The parts that start and stop processes are native code. Measured with v0.1.0 on Windows 11, Ryzen 7 5700X, 32 GB RAM.

## Install

Windows 10 or 11, 64-bit.

1. Download the `x64-setup.exe` file from [Releases](https://github.com/LaoSeng99/dlp-studio/releases/latest).
2. Run it. It installs for the current user and doesn't need administrator rights.
3. On first start, the app downloads yt-dlp, FFmpeg and deno from their GitHub releases, about 160 MB, and verifies each checksum.

The installer is **not code-signed**, so Windows SmartScreen may warn about an unknown publisher. To check your download, compare its hash with `SHA256SUMS.txt` on the release page:

```powershell
Get-FileHash .\dlp-studio_*_x64-setup.exe
```

## Privacy

There is no account, server or telemetry. The app contacts:

- the sites you download from
- GitHub, to install components and check for new versions
- SponsorBlock, only if you turn that option on

Your history, lists and settings stay in `%LOCALAPPDATA%\dlp-studio`. Uninstalling the app leaves that folder in place. Delete it yourself if you no longer need it.

## How it works

```mermaid
flowchart LR
  UI[React UI] -->|string array| Rust[Rust, Tauri 2]
  UI --> DB[(SQLite)]
  Rust --> Y[yt-dlp]
  Y --> F[FFmpeg]
  Y --> D[deno]
```

- **One argument array.** A pure TypeScript function turns a preset into a `string[]`. The preview shows that array and Rust runs it unchanged.
- **Isolated tools.** The app runs its own copies by absolute path with `--ignore-config`, so it never touches the yt-dlp or FFmpeg you already have.
- **Clean cancellation.** Each task runs in a Windows Job Object, so cancelling also stops the FFmpeg process that yt-dlp started.
- **Layers.** `core` is pure logic, `store` holds state, `ui` renders, and `platform` is the only part that talks to Tauri. A test enforces the boundaries.

## How it was made

The interface went through ten rounds of mockups along the way, and the decisions behind it are written down in [`docs/`](docs) (in Chinese).

![Three early directions and the app they turned into](docs/images/rounds.webp)

## Development

You need Node.js 24, Rust (MSVC toolchain) and the Visual Studio C++ build tools.

```powershell
npm install
npm run tauri dev      # run the app
npm run dev:fake       # run the UI in a browser with a fake backend
npm test               # unit tests
npm run tauri build    # build the installer
```

## Feedback

[Issues](https://github.com/LaoSeng99/dlp-studio/issues) and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Thanks to

- [yt-dlp](https://github.com/yt-dlp/yt-dlp), which does the actual downloading
- [FFmpeg](https://ffmpeg.org) and [deno](https://github.com/denoland/deno), which yt-dlp relies on
- [Tauri](https://github.com/tauri-apps/tauri) and [React](https://github.com/facebook/react), which the app is built on
- [Claude Code](https://github.com/anthropics/claude-code) by Anthropic, which wrote the code, the tests and most of the docs

## Legal

dlp-studio is a front end. It builds yt-dlp commands, runs them and shows the progress. It does not support DRM-protected content.

Download only what you have the right to download. You are responsible for following the laws of your country and the terms of the sites you use. This project is not affiliated with yt-dlp, FFmpeg, Anthropic or any website.

The videos named in the screenshots are Creative Commons films or made-up examples, and the thumbnails are drawings.

## License

[MIT](LICENSE). yt-dlp, FFmpeg and deno are downloaded at runtime under their own licenses and are not distributed with this project.
