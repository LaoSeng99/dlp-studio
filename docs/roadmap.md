# Roadmap

阶段 A 和 B 可以并行。C 开始前两者都要完成。

## A. UI 风格探索（已完成）

- [x] 出 3 个差异明显的风格变体（`docs/ui/round1/`），选定 V2 的导航 + V3 的卡片
- [x] 混搭版 mock（`docs/ui/round2/hybrid.html`）：主队列、规格弹层、列表、预设、设置、首次启动
- [x] 默认皮肤：深色（暖色、中性保留为可选）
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

## C. M1 核心引擎

- [x] 依赖管理后端：首次下载、校验、版本记录、替换更新
- [ ] 首次启动引导页（跟最小界面一起做）
- [x] 试 `gpl-shared` 版 ffmpeg（体积减半）
- [x] 参数构建器（TS 纯函数）+ 单元测试
- [x] 任务运行器：spawn、逐行解析、事件推送、取消
- [x] 调度池：并发上限（下载 2、预取 3）
- [x] 内置预设（默认：视频·车机兼容）
- [ ] 最小可用界面：粘贴即下载 + 队列

## D. M2 完整工作流

- [ ] 粘贴后选择（`-J` 解析、格式列表）
- [ ] 用户列表 CRUD + 每列表 archive + 同步
- [ ] 下载历史 + 删除选项
- [ ] 预设编辑器 + 实时命令预览
- [ ] 支持平台页
- [ ] yt-dlp 更新提醒

## E. M3 UI 实装与打磨

- [ ] 按阶段 A 选定的风格实装全部界面和动画
- [ ] 空状态、错误状态、离线状态

## F. M4 发布

- [ ] NSIS / MSI 安装包，WebView2 检测
- [ ] GitHub Actions 构建与发布
- [ ] README（遵守 ADR-0004）、截图用 CC 内容
- [ ] App 自身的更新提醒

## 后期候选

- cookies 支持（Firefox 优先）
- aria2c
- 定时同步列表
- macOS / Linux 构建
