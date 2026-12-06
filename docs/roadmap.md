# Roadmap

阶段 A 和 B 可以并行。C 开始前两者都要完成。

## A. UI 风格探索（下一个 session）

- [ ] 收集 2–3 个视觉参考，写一句验收标准
- [ ] 出 3 个差异明显的风格变体（HTML mock + 截图）并挑一个
- [ ] 关键界面 mock：主队列、粘贴选择弹层、列表管理、历史、预设与参数预览、首次启动引导、支持平台
- [ ] 动画清单：入队、分阶段进度、完成、错误、页面切换
- 产出：`docs/ui/` 下的 mock HTML 和风格说明

## B. M0 技术验证（spike）

- [ ] 装 Rust 工具链（rustup + MSVC Build Tools），跑通 Tauri 2 + React 模板
- [ ] 逐个 `--help` 验证 ADR-0003 的隔离参数，包括 `--no-plugin-dirs`
- [ ] `--progress-template`：下载和后处理阶段各能拿到哪些字段，能否输出 JSON
- [ ] `--print after_move:filepath` 拿最终路径
- [ ] 官方 `yt-dlp.exe` 是否内置 curl_cffi（`--impersonate` 能否直接用）
- [ ] ffmpeg 选 yt-dlp/FFmpeg-Builds 还是 BtbN GPL 构建，确定下载 URL 和校验方式
- [ ] deno 的下载与 `--js-runtimes` 调用
- [ ] Windows Job Object 杀进程树
- 产出：`docs/spikes/m0.md`，记录每项的结论和命令输出

## C. M1 核心引擎

- [ ] 依赖管理：首次下载、校验、版本检测、引导页
- [ ] 参数构建器（TS 纯函数）+ 单元测试
- [ ] 任务运行器：spawn、逐行解析、事件推送、取消、并发上限
- [ ] 内置预设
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
