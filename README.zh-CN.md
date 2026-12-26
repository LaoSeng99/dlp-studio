# dlp-studio

[yt-dlp](https://github.com/yt-dlp/yt-dlp) 的 Windows 桌面界面。粘贴链接，选一个预设，还能看到它实际执行的命令。

[English](README.md)

![下载页，三个视频正在处理](docs/images/queue.png)

## 功能

- **粘贴就下载。** 预设覆盖常见的需求：要音乐还是视频，要最高画质还是老车机也能播的文件。
- **自己选规格。** 可以分别选视频流、音频流和封装格式。每一项都写了适合什么场合，不能搭配的组合会禁用。
- **列表。** 把频道和播放列表放在一起同步，只下载你还没有的视频。
- **失败了知道怎么办。** 中断的下载可以接着下，缺了片段会告诉你，每种错误都写明下一步。
- **直播。** 可以等预定的直播开始，也可以中途停止录制并保留文件。
- **命令一直看得到。** 预览和实际执行用的是同一个参数数组。
- 界面有英文和简体中文。

| 选规格 | 同步列表 | 查看命令 |
| --- | --- | --- |
| ![选规格的窗口](docs/images/formats.png) | ![列表页](docs/images/lists.png) | ![命令预览](docs/images/command.png) |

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

```text
React 界面  ->  Rust (Tauri 2)  ->  yt-dlp  ->  FFmpeg / deno
                     |
                  SQLite
```

- **只有一个参数数组。** 一个 TypeScript 纯函数把预设变成 `string[]`。预览显示这个数组，Rust 原样执行它。
- **工具互相隔离。** App 用绝对路径运行自己下载的那一份，并带上 `--ignore-config`，不会碰你已经装好的 yt-dlp 和 FFmpeg。
- **取消得干净。** 每个任务都在一个 Windows Job Object 里运行，取消时 yt-dlp 启动的 FFmpeg 也会一起停止。
- **分层。** `core` 是纯逻辑，`store` 管状态，`ui` 负责显示，只有 `platform` 会调用 Tauri。有测试检查这些边界。

设计文档在 [`docs/`](docs)。

## 开发

需要 Node.js 24、Rust（MSVC 工具链）和 Visual Studio 的 C++ 生成工具。

```powershell
npm install
npm run tauri dev      # 运行 App
npm run dev:fake       # 在浏览器里运行界面，后端是假的
npm test               # 单元测试
npm run tauri build    # 打安装包
```

## 法律说明

dlp-studio 只是一个界面。它生成 yt-dlp 命令，执行命令，再显示进度。它不支持有 DRM 保护的内容。

请只下载你有权下载的内容。你需要自己遵守所在国家的法律和网站的服务条款。本项目和 yt-dlp、FFmpeg 以及任何网站都没有关联。

截图里的视频名是知识共享（CC）授权的影片或虚构的例子，缩略图是画出来的示意图。

## 许可证

[MIT](LICENSE)。yt-dlp、FFmpeg 和 deno 在运行时下载，各自使用自己的许可证，不随本项目分发。
