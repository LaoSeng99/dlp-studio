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

`tauri dev` 开着时 1420 已被占用，Playwright 会复用那个不是 fake 的服务器，测试全部超时。这时先设 `$env:E2E_PORT='1430'` 再跑 e2e，fake 服务器会起在 1430。

Rust 单测会 spawn 系统自带的 `cmd.exe`、`powershell.exe`、`ping.exe`，测进程树和 Job Object。

## 依赖（yt-dlp / ffmpeg / deno）

App 只用 `%LOCALAPPDATA%\dlp-studio\bin\{yt-dlp,ffmpeg,deno}\` 下的版本（ADR-0003），不用系统 PATH 里的。首次启动引导页做好之前，用真实安装测试把依赖装进去：

```powershell
cd src-tauri
$env:DLP_TEST_ROOT = "$env:LOCALAPPDATA\dlp-studio\bin"
cargo test --lib real_install -- --ignored    # 下载约 160MB，需联网
```

不设 `DLP_TEST_ROOT` 就装到临时目录，只做测试。项目规则 5（先 `--help` 再用参数）用的是 `bin\yt-dlp\yt-dlp.exe --help`。

## 真实 App 端到端

每个阶段结束前用真实 yt-dlp 跑一次。先让 WebView2 开 CDP 端口再启动，然后用 `scripts/drive-real.cjs` 驱动窗口：

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9222"
npm run tauri dev                       # 另开一个终端跑下面的
node scripts/drive-real.cjs setup       # 记录三张依赖卡的状态变化，最后点「开始使用」
node scripts/drive-real.cjs update      # 跳到组件卡，检查更新，有新版就更新
node scripts/drive-real.cjs pick        # 用系统对话框改视频目录，再改回原值
node scripts/drive-real.cjs m3u8 [masters,named,gap,disguised,token,live]   # 本地生成的直链 HLS 场景，结果写 out/real/m3u8-report.json，全跑约 7 分钟
node scripts/drive-real.cjs paste       # ffmpeg 生成测试片、本地限速服务，系统剪贴板 + 真 Ctrl+V 下载到临时目录，再恢复剪贴板和视频目录
node scripts/drive-real.cjs persist [split,cancel]   # 隐藏 temp 目录、下到一半 reload 后续传、打开和位置、取消后删掉 temp，结果写 out/real/persist-report.json
node scripts/drive-real.cjs sysclose    # 下载中发系统关窗（同 Alt+F4），查工具进程残留，自己重启 tauri dev 看续传，再试标题栏关闭。结果写 out/real/sysclose-report.json，结束后 App 留在后台
node scripts/drive-real.cjs cc [A,B,C] [url]   # 真实平台的 CC 视频：A 合并时取消，B 车机兼容下完，C 最高画质下到 40% 系统关窗再续传。结果写 out/real/cc-report.json。历史里有完成记录会弹「下载过」，脚本选重新下载，这时 C 测不到续传
node scripts/drive-real.cjs format [A,B,C,D,E]   # 规格选择：A AV1+Opus 装 MKV，B 只要音频，C 改排队中的任务，D 等规格时关掉再重启，E 音乐车机预设出 MP3。结果写 out/real/format-report.json，D 之后 App 留在后台
node scripts/drive-real.cjs lists [A,B,C,D,E] [url]   # 列表同步：A 同步、404、重新下载，B 缺片段，C 同名视频，D 停止、续传、reload、删除列表，E 真实的 CC 播放列表。只用自己建的列表，跑完删掉。结果写 out/real/lists-report.json
node scripts/drive-real.cjs history [A,B,C,D,E]   # 历史：A 三种删除（真的进回收站，跑完取出）、各自再同步一次，B 列表里缺片段的视频重试，C 手动下载断开后重试续传，D 断开后删掉失败记录，中间文件也清掉，E 勾选四条连文件一起删，其中一个文件被占用。只用自己建的数据，跑完删掉。结果写 out/real/history-report.json
node scripts/drive-real.cjs presets [url]     # 在预设页建一个预设，用它下载真实的 CC 视频，再删掉预设。结果写 out/real/presets-report.json
node scripts/drive-real.cjs platforms         # 平台页的名单和直接跑 --list-extractors 对比
node scripts/drive-real.cjs exit [A,B]        # 退出确认：A 最小化时关窗，再选继续下载，B 录直播时保存并退出，然后自己重启 tauri dev。结果写 out/real/exit-report.json，B 之后 App 留在后台
node scripts/drive-real.cjs playlist [url]    # 先粘贴播放列表自己的链接，看「新建列表」自动填好。再用带 list= 的真实链接，从规格弹层建列表，同步一两个视频后停下，再删掉。结果写 out/real/playlist-report.json
node scripts/drive-real.cjs album [url]       # 真实的合集页：下载和预取各识别一次，建成列表再删掉，「全部下到这里」开始后取消。结果写 out/real/album-report.json
node scripts/drive-real.cjs lang            # 语言：跟随系统、当场切换、reload 后还在，本地 404 制造一条失败，看它在两种语言下的文字。结果写 out/real/lang-report.json
node scripts/drive-real.cjs shot <名字>  # 截一张图
```

- 截图存在 `e2e\visual\out\real\`。
- 跑之前队列要是空的。上一次失败的运行会留下等命名或等决定的卡片，挡住 `paste`、`persist` 和 `format`。
- 9222 端口被别的浏览器占用时，换一个端口启动 App，再设 `$env:CDP_PORT` 为同一个值跑脚本。
- `setup` 要先关掉 App，把 `%LOCALAPPDATA%\dlp-studio\bin` 改名，App 才会进引导页。
- `update` 要先关掉 App，把 `bin\versions.json` 里 yt-dlp 的 `digest` 改成别的值，App 才会认为有新版本。App 只在启动时读这个文件。
- `pick` 调用 `scripts/pick-folder.ps1`。这个对话框在 UIA 里挂在 Tauri 窗口下面，里面的控件只能用 Win32 消息操作。
- 除了 `lang`，脚本先把语言设成简体中文，跑完改回原来的值，因为它靠中文按钮文字找元素。
- 脚本会写真实的 `data.db` 和 `bin`，不是 fake。

## UI mock 和 Playwright

- `docs/ui/round2/hybrid.html` 是选定的界面方向，`docs/ui/style.md` 是风格和动画规范。
- Playwright 不让打开 `file://`，要先 `npm run mocks`。地址加 `?r=N` 才会强制重载，只改 hash 不会重载。
- headless 下动画比实际慢，计时断言不可靠。用 `getAnimations()` 暂停后读状态，或者截冻结帧。
- Playwright 会在根目录生成 `.playwright-mcp/`，已经 gitignore。

## 坑

- 端口报 `EACCES` 不是被占用，是 Windows 保留了那段端口（Hyper-V / WSL 常见）。查看：`netsh interface ipv4 show excludedportrange protocol=tcp`，换一个不在范围内的端口：`node scripts/serve-mocks.mjs <port>`。
- commit 有 hook：subject 一行，body 最多 3 行，新增注释块不超过 3 行。
