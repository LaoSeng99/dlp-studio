# dlp-studio

A desktop app for [yt-dlp](https://github.com/yt-dlp/yt-dlp) on Windows. Paste a link, pick a preset, and see the exact command it runs.

[简体中文](README.zh-CN.md)

![Downloads page with three videos in progress](docs/images/queue.png)

## Features

- **Paste to download.** Presets cover the common cases: music or video, best quality or a file that plays in an old car stereo.
- **Pick the format yourself.** Choose the video stream, audio stream and container. Each option says what it is good for, and combinations that don't work are disabled.
- **Lists.** Group channels and playlists, then sync them. Only videos you don't have yet are downloaded.
- **Failures you can act on.** Interrupted downloads resume, missing fragments are reported, and each error says what to do next.
- **Live streams.** Wait for a scheduled stream, or stop a recording and keep the file.
- **The command is always visible.** The preview and the process use the same argument array.
- English and Simplified Chinese.

| Pick a format | Sync a list | See the command |
| --- | --- | --- |
| ![Format picker](docs/images/formats.png) | ![List page](docs/images/lists.png) | ![Command preview](docs/images/command.png) |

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

```text
React UI  ->  Rust (Tauri 2)  ->  yt-dlp  ->  FFmpeg / deno
                   |
                SQLite
```

- **One argument array.** A pure TypeScript function turns a preset into a `string[]`. The preview shows that array and Rust runs it unchanged.
- **Isolated tools.** The app runs its own copies by absolute path with `--ignore-config`, so it never touches the yt-dlp or FFmpeg you already have.
- **Clean cancellation.** Each task runs in a Windows Job Object, so cancelling also stops the FFmpeg process that yt-dlp started.
- **Layers.** `core` is pure logic, `store` holds state, `ui` renders, and `platform` is the only part that talks to Tauri. A test enforces the boundaries.

The design documents are in [`docs/`](docs), in Chinese.

## Development

You need Node.js 24, Rust (MSVC toolchain) and the Visual Studio C++ build tools.

```powershell
npm install
npm run tauri dev      # run the app
npm run dev:fake       # run the UI in a browser with a fake backend
npm test               # unit tests
npm run tauri build    # build the installer
```

## Legal

dlp-studio is a front end. It builds yt-dlp commands, runs them and shows the progress. It does not support DRM-protected content.

Download only what you have the right to download. You are responsible for following the laws of your country and the terms of the sites you use. This project is not affiliated with yt-dlp, FFmpeg or any website.

The videos named in the screenshots are Creative Commons films or made-up examples, and the thumbnails are drawings.

## License

[MIT](LICENSE). yt-dlp, FFmpeg and deno are downloaded at runtime under their own licenses and are not distributed with this project.
