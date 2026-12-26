# Roadmap

阶段 A 和 B 可以并行。C 开始前两者都要完成。

## A. UI 风格探索（已完成）

- [x] 出 3 个差异明显的风格变体（`docs/ui/round1/`），选定 V2 的导航 + V3 的卡片
- [x] 混搭版 mock（`docs/ui/round2/hybrid.html`）：主队列、规格弹层、列表、预设、设置、首次启动
- [x] 默认皮肤：跟随系统（系统浅色用暖色，深色用深色），深色、暖色、中性可手动选
- [x] 历史、支持平台、新建列表（同一个 `hybrid.html`）
- [x] 动画清单：入队、分阶段进度、完成、错误、页面切换（切页用变体 C，移除和换区用 B）
- 产出：`docs/ui/round2/hybrid.html`、`docs/ui/style.md`（风格说明和动画清单）

## B. M0 技术验证（spike）

已完成，结论见 `docs/spikes/m0.md`。

- [x] 装 Rust 工具链，跑通 Tauri 2 + React 模板
- [x] 隔离参数
- [x] `--progress-template` 下载 / 后处理字段，JSON 输出
- [x] `--print after_move:filepath`
- [x] `--impersonate`（官方 exe 内置 curl_cffi）
- [x] ffmpeg 来源与校验方式
- [x] deno 与 `--js-runtimes`
- [x] Job Object 杀进程树
- [x] 额外发现：编码、PATH 泄漏、onefile 三层进程树、onedir 快 4 倍

## C. 核心引擎（已完成）

不做最小可用界面，界面直接按完整形态分阶段搭（见 D 之后各节和 `docs/architecture.md` §6）。

- [x] 依赖管理后端：首次下载、校验、版本记录、替换更新
- [x] 试 `gpl-shared` 版 ffmpeg（体积减半）
- [x] 参数构建器（TS 纯函数）+ 单元测试
- [x] 任务运行器：spawn、逐行解析、事件推送、取消
- [x] 调度池：并发上限（下载 2、预取 3）
- [x] 内置预设（默认：视频·车机兼容）

每个阶段的逐步实现计划在 `docs/components.md`。每个阶段结束前都要用真实 yt-dlp 跑一次端到端。

## C2. 开发前：round3 mock 定稿

开发前先把缺的界面都做成 HTML mock，由用户挑定（`docs/ui/round3/index.html`）。

- [x] 10 个决策点、29 个变体的 HTML 和截图（`docs/ui/round3/shots/`）
- [x] 用户挑定：A3 B1 C1 D1 E1 F2 G2 H1 I2 J1
- [x] 把选中的方案合并进 `hybrid.html`，同步 `style.md` 和 `components.md`

## D. 阶段 1：地基

- [x] 验证 ADR-0006 的两个待验证项（`tauri-plugin-sql` 自定义路径、Motion 在 WebView2 的重排帧率）
- [x] 目录重组成 `ui / store / core / platform`
- [x] platform 双实现（tauri + fake），`npm run dev:fake` 能在浏览器里跑
- [x] SQLite 迁移和设置读写
- [x] 外壳：导航、皮肤、切页动画、提示

## E. 阶段 2：依赖、首次启动和设置页

- [x] 首次启动引导页（F7）
- [x] 设置页整页，含组件卡（版本、更新）
- [x] yt-dlp 更新提醒（F8），安装前暂停两个调度池

## F. 阶段 3：下载队列

- [x] 补 mock：下载页的预设下拉（强制转码、自定义预设），round3 A3
- [x] 粘贴入队、去重、预取（F1）
- [x] 媒体卡片和分阶段进度（F10），FLIP 和退出动画
- [x] 命令预览面板（F6）
- [x] 结束的任务写入历史
- [x] 完成后的打开、在文件夹中显示、通知、导航徽章
- [x] 没结束的任务跨重启保留，启动后自动续传（不再写 `interrupted`）
- [x] 中间文件放进隐藏的 temp 目录，完成或取消时删掉

## G. 阶段 4：规格选择

- [x] 粘贴后先选规格（F2）
- [x] 规格弹层：推荐组合、自己搭配、组合校验

## H. 阶段 5：列表

- [x] 补 mock：重命名、删除列表，移除频道
- [x] 列表 CRUD、新建列表弹层（F3）
- [x] 同步、检查更新、重新下载，每个列表一个 archive

## I. 阶段 6：历史、预设、平台

- [x] 历史页和删除选项（F4）
- [x] 预设编辑器和实时命令预览（F5、F6）
- [x] 支持平台页（F9）

## J. 阶段 7：打磨

- [x] 空状态、错误状态、离线状态
- [x] 减少动画（`prefers-reduced-motion`）
- [x] 补 mock：退出确认、队列空状态、F2 遇到带 `list=` 的链接时的询问
- [x] 下载中退出时确认，录直播时先保存
- [x] 带 `list=` 的链接可以建成列表
- [x] 重试全部失败的卡片，历史显示真实大小，删失败记录时清中间文件
- [x] 历史 5000 条时滚动不卡
- [x] 历史批量删除和一键清理
- [x] 其他网站的合集先问再下载

## J2. 多语言

设计见 ADR-0007，步骤见 `docs/components.md` §6。

- [x] i18next 基础、`Msg` 类型、语言设置
- [x] core 返回 `Msg`，历史存 `Msg`
- [x] store 的提示和系统通知
- [x] 界面逐页改
- [x] 英文文案和截图
- [x] 防止漏译的测试，真实 App 验证

## K. 阶段 8：发布

- [x] NSIS 安装包（不做 MSI）：安装、首次启动、下载、覆盖安装、卸载都实测过，数据目录不受影响
- [ ] 没有 WebView2 的电脑上安装（还没有环境测）
- [ ] 换掉 Tauri 的默认图标
- [x] App 自身的更新提醒
- [ ] GitHub Actions 构建与发布（workflow 已写，要 push 后才能跑）
- [x] README 中英文（遵守 ADR-0004）、截图用 CC 内容
- [x] 公开前检查：git 历史、图片、个人信息
- [ ] 仓库改成公开，发 `v0.1.0`
- [ ] 评估适不适合在 LinkedIn 上分享

## 后期候选

- cookies 支持（Firefox 优先）
- aria2c
- 定时同步列表
- macOS / Linux 构建
