# dlp-studio

yt-dlp 的本地图形前端。Tauri 2 + React + TypeScript，Rust 后端保持薄。

## Commands

```powershell
npm install
npm run tauri dev      # 开发模式
npm run tauri build    # 打包，输出在 src-tauri\target\release\bundle\
npm run tauri info     # 环境检查
```

如果 Claude Code 启动早于 Rust 安装，命令前加 `$env:Path = "$HOME\.cargo\bin;$env:Path"`。

## Hard rules

1. **参数数组是 single source of truth。** 界面预览和实际 spawn 用同一个 `string[]`，不允许在 Rust 侧偷偷追加用户看不到的参数（隔离参数除外，且预览里要显示）。见 ADR-0002。
2. **依赖隔离。** yt-dlp / ffmpeg / deno 只用 `%LOCALAPPDATA%\dlp-studio\bin` 下的绝对路径，永远带 `--ignore-config`，不查 PATH。见 ADR-0003。
3. **法律硬规则。** 不出现有版权内容的示例或截图，不用平台商标和 logo，不碰 DRM。见 ADR-0004。
4. **不复制 AGPL / GPL 代码**（例如 Open Video Downloader）。见 ADR-0005。
5. 用一个没在本 repo 验证过的 yt-dlp 参数之前，先跑 `yt-dlp --help` 确认。

## Gotchas

- yt-dlp 2025.11.12 起 YouTube 需要 deno，否则部分格式缺失。
- 取消下载必须用 Job Object 杀整棵进程树。只杀 yt-dlp 的 PID，ffmpeg 会继续跑。
- 不加 `--encoding utf-8`，stdout 是 cp1252，中文会变乱码。
- `--print` 隐含 `--quiet`，要同时加 `--progress --newline` 才有进度行，还要加 `--no-quiet`。不加的话片段缺失、重试的提示全被吞掉，残缺文件照样退出码 0。见 `docs/spikes/retry-fragments.md`。
- `sql:default` 只给 load、select、close。写库要另加 `sql:allow-execute`，fake 后端测不出这个。
- 已执行过的迁移不能改，sqlx 校验 checksum，改了就打不开库。改表结构就新增 `00N_*.sql`。换行也算，所以 `.gitattributes` 把它们固定成 LF。
- 运行中的 exe 文件不能删除或覆盖，但它所在的目录可以改名，所以替换目录拦不住更新。「队列空闲才更新」靠 `run_job` 和 `deps_install` 的互斥检查保证。

## Docs

- `docs/dev-setup.md`：新机器搭环境、装依赖、跑测试、看 mock
- `docs/design.md`：功能、预设、流程、数据模型、边界情况
- `docs/architecture.md`：分层（ui / store / core / platform）、数据流、演进阶段
- `docs/components.md`：组件拆分、store 设计、每个阶段的实现步骤
- `docs/roadmap.md`：阶段和待办
- `docs/adr/`：决策记录
