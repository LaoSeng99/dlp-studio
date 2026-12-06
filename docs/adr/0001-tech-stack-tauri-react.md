# ADR-0001: Tauri 2 + React，而不是 WPF / Electron / GPUI

- 状态：Accepted（2026-12-06）

## 背景

目标是 yt-dlp 的本地图形前端，要求 modern UI、交互强、动画 fancy。原始设想是 .NET 10 + WPF。

## 决策

- 外壳：Tauri 2（Rust 后端，系统 WebView2 渲染）
- 前端：React + TypeScript，动画用 Motion（原 framer-motion），必要时加 GSAP / View Transitions API
- 后端 Rust 只做：子进程管理、stdout 解析、文件与数据库、依赖下载

## 被否掉的选项

| 选项 | 否掉的原因 |
| --- | --- |
| WPF (.NET 10) | Storyboard 能做动画，但做到「fancy」成本高，现代组件生态小，AI 生成 XAML 质量不如 Web |
| WinUI 3 / Avalonia | Composition 动画能力强，但组件和参考设计远少于 Web，WinUI 只限 Windows |
| Electron | 最成熟，但打包 Chromium，安装包和内存明显更重 |
| Rust + GPUI | Discord 2026-11 宣布转向它，但组件少、文档少、AI 不熟，对个人项目风险过高 |

## 依据

- Open Video Downloader v3 同样是 yt-dlp GUI，已从 Electron 重写为 Tauri + Vue 3 + Rust（先例，但它是 AGPL，只参考设计不复制代码）。
- 依赖在运行时下载（ADR-0003），所以不用 Tauri sidecar（它管的是打包进安装包的 exe），由 Rust 按绝对路径 spawn。

## 失效边界

- 依赖系统 WebView2。WebView2 被卸载或版本过旧时界面会异常，安装器需要检测或引导安装。
- 需要写 Rust。如果后端逻辑膨胀到复杂业务，学习成本会上升，所以业务尽量留在前端 TS，Rust 保持薄。
