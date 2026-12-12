# 开发环境搭建

给新机器（人或 AI）接手用。项目规则看根目录 `CLAUDE.md`，进度看 `docs/roadmap.md` 和 `git log`。

## 前置

只支持 Windows 10/11 x64。

| 组件 | 已验证版本 | 说明 |
| --- | --- | --- |
| Visual Studio Build Tools | 2019 / VS 2026 Community | 勾选「使用 C++ 的桌面开发」（MSVC + Windows SDK），Rust 的 msvc 工具链要用 |
| Rust | 1.100.1，`stable-x86_64-pc-windows-msvc` | `rustup` 安装，edition 2024 |
| Node.js | 24.19.0（npm 11.17.0） | 用 nvm-windows 装也可以 |
| WebView2 Runtime | 158.0.4370.61 | Windows 11 预装 |
| Tauri CLI | 2.13.0 | 在 devDependencies 里，`npm install` 会装 |
| gh | 2.100.0 | 可选，查 release 用 |

## 第一次

```powershell
git clone <repo> ; cd dlp-studio
npm install
npm run tauri info        # 环境检查，应全绿
```

如果 shell 启动早于 Rust 安装，找不到 cargo：`$env:Path = "$HOME\.cargo\bin;$env:Path"`。

## 常用命令

```powershell
npm run tauri dev                      # 开发模式，首次编译约 3 分钟
npm test                               # vitest：参数构建器、输出解析
npx tsc --noEmit                       # 类型检查
cd src-tauri; cargo test --lib         # Rust 单测：运行器、依赖下载器
npm run mocks                          # UI mock：http://127.0.0.1:5178/round2/hybrid.html
npm run dev:fake                       # 浏览器里跑 fake 后端：http://localhost:1420/
npm run e2e                            # Playwright 视觉测试，用系统 Edge，自动起 dev:fake 和 mocks
npx playwright test shell.compare      # 只出 app / mock 并排图到 e2e\visual\out\，不做断言
```

Rust 单测会 spawn 系统自带的 `cmd.exe`、`powershell.exe`、`ping.exe`，测进程树和 Job Object。

## 依赖（yt-dlp / ffmpeg / deno）

App 只用 `%LOCALAPPDATA%\dlp-studio\bin\{yt-dlp,ffmpeg,deno}\` 下的版本（ADR-0003），不用系统 PATH 里的。首次启动引导页做好之前，用真实安装测试把依赖装进去：

```powershell
cd src-tauri
$env:DLP_TEST_ROOT = "$env:LOCALAPPDATA\dlp-studio\bin"
cargo test --lib real_install -- --ignored    # 下载约 160MB，需联网
```

不设 `DLP_TEST_ROOT` 就装到临时目录，只做测试。项目规则 5（先 `--help` 再用参数）用的是 `bin\yt-dlp\yt-dlp.exe --help`。

## UI mock 和 Playwright

- `docs/ui/round2/hybrid.html` 是选定的界面方向，`docs/ui/style.md` 是风格和动画规范。
- Playwright 不让打开 `file://`，要先 `npm run mocks`。地址加 `?r=N` 才会强制重载，只改 hash 不会重载。
- headless 下动画比实际慢，计时断言不可靠。用 `getAnimations()` 暂停后读状态，或者截冻结帧。
- Playwright 会在根目录生成 `.playwright-mcp/`，已经 gitignore。

## 坑

- 端口报 `EACCES` 不是被占用，是 Windows 保留了那段端口（Hyper-V / WSL 常见）。查看：`netsh interface ipv4 show excludedportrange protocol=tcp`，换一个不在范围内的端口：`node scripts/serve-mocks.mjs <port>`。
- commit 有 hook：subject 一行，body 最多 3 行，新增注释块不超过 3 行。
