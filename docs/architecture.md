# 架构

本文定大方向：分层、模块边界、数据流、持久化、测试方式和演进路线。组件拆分和每个阶段的实现步骤见 `docs/components.md`。选型理由见 ADR-0006。

不做最小可用版本（MVP）。每个阶段直接按 `docs/ui/round2/hybrid.html` 的完整形态交付一块功能，做完就不再返工外观。

## 1. 分层

```
ui/        页面和组件。只读 store，只调 actions
store/     应用状态（zustand）。actions 编排 core 和 platform
core/      纯 TS 业务逻辑。不依赖 React，也不依赖 Tauri
platform/  后端接口层。tauri 实现 + fake 实现（浏览器里跑）
src-tauri/ Rust：进程、依赖、文件系统、窗口生命周期、SQLite 迁移
```

依赖方向只能向下：`ui → store → core / platform`。`core` 和 `platform` 互不依赖。

| 层 | 放什么 | 现有代码 |
| --- | --- | --- |
| core | 参数构建、输出解析、调度池、任务状态机、列表同步逻辑、规格组合校验、预设合并 | `src/core/args/*`、`src/core/runner/*`、`src/core/deps.ts` |
| platform | `invoke` 封装、数据库仓储（repository）、文件和窗口操作 | `src/platform/tauri/{runner,deps}.ts` |
| store | 各功能切片（slice）和跨切片的 actions | 无 |
| ui | 外壳、页面、共享组件、动画 | 无 |

现有文件已在阶段 1 搬到新目录，只移动不改逻辑。类型放在 `src/shared/`，分层由 `src/core/layering.test.ts` 检查。

## 2. 硬边界

- **业务留在 TS，Rust 保持薄（ADR-0001）。** Rust 只新增路径、全部取消、回收站、archive 读写和 SQLite 迁移注册（清单见 `docs/components.md` §4.3）。打开文件、拦截关窗、通知、选文件夹都用现成的 Tauri 插件或 JS API。凡是「判断」都放 TS。
- **参数数组是唯一来源（ADR-0002）。** 预览、spawn 和历史记录里存的命令，都来自同一次 `buildArgs` 调用。
- **依赖隔离（ADR-0003）。** 只有 `platform` 层知道 bin 路径。安装依赖前，store 先 `pause()` 两个池，等 `running === 0` 再装。
- **ui 不直接调 platform。** 所有副作用都走 store 的 actions，这样 fake 后端和单测才能覆盖完整流程。

## 3. 数据流

### 3.1 下载任务

```
粘贴 → store.queue.add(url)
     → core 校验、去重 → 生成 Task（queued）
     → 预取池 enqueue `${id}:prefetch` → 元数据写进 Task.meta
     → 下载池 enqueue `${id}` → onEvent → parseLine → 进度写进 progress 切片
     → onSettled → core 判定结果 → Task 进 done / failed / cancelled → done 和 failed 写入 history
```

- 任务状态机在 `core/task.ts`。状态有 `queued`、`awaiting-format`、`running`、`done`、`failed`、`cancelled`。`running` 下面再分阶段：`download-video`、`download-audio`、`postprocess:<name>`。
- 进度高频更新（每秒多次），所以单独放一个 store，每 100ms 合并写一次。只有卡片里显示数字的叶子组件订阅它。
- 取消下载会连带取消它的预取。预取失败只影响显示（design §5.1）。

### 3.2 队列不跨重启

（2026-12-14 用户改定，原来是「不跨重启，关窗时写 `interrupted`」）没结束的任务存进 `queue_tasks` 表（迁移 003），存的是 Task 和用来重建参数的 JobCtx。队列一变，store 在 300ms 后只写变了的行。重启或者 webview 重载后，启动流程先 `cancel_all`，等旧进程都退出，再读回这些任务，用同一份参数重新入队，接着 temp 目录里的 `.part` 续传，并提示「接着下载上次没完成的 N 个任务」。

- 存哪些：排队中、下载中、等自动续传、等用户决定（重名、下载过、缺片段、选规格）的任务。已经结束的卡片不恢复，只在历史里。直播不恢复，因为它没法续传，重跑就是一段新录制。
- 恢复后的任务用新 id，因为读库期间用户可能已经粘贴了新任务。
- 关窗：有没完成的任务或正在同步的列表就先问。确认后先暂停两个池，正在录的直播先停止并等它存好（最多 30 秒），写完队列，再忽略被杀进程的退出事件。不这样的话，这些事件会把任务判成取消并删掉 temp 目录。
- 不写 `interrupted`：任务下次会接着下，结束时再按结果写历史。
- 缺依赖进引导页时不恢复，等用户点「开始使用」离开引导页再恢复。

中间文件放在 `<输出目录>\.dlp-studio\<链接 hash>`（`-P temp:`，`docs/spikes/stage3-io.md`「-P temp」）。`.dlp-studio` 设了隐藏属性，所以输出目录里只出现成品。完成和取消时删掉 temp 目录，失败的任务留着给「重试」续传。

启动时先调一次 `cancel_all`，结束上次 webview 遗留的进程（比如开发时 HMR 之后）。

### 3.3 列表同步

每个频道先跑一个 `-J --flat-playlist` 任务列出视频，再跑一个 `kind: 'list'` 下载任务。两个都进同一个下载池（design §5.3），没有新视频就不跑第二个。同步进度按列表聚合，由 `core/listSync.ts` 从各频道任务的状态算出来，不单独存。

- 一个频道的下载是一个进程，里面有很多视频。`syncLine` 按 `Downloading item` 行切开，每结束一个视频就写一条历史。
- 每个频道有自己的 temp 目录 `.dlp-studio\<8 位 hex>`。停止或有失败时保留，全部成功后删掉。
- 运行状态不存库，重启后频道回到空闲。存库的只有上次检查到的数字和图片地址。

## 4. 持久化

- SQLite 用 `tauri-plugin-sql`。迁移脚本在 Rust 侧注册，查询写在 TS 的仓储层（`platform/sql/repos/*`），只依赖 `SqlExecutor`。表结构以 design §6 为起点。
- 迁移一旦在某台机器上执行过就不能再改。sqlx 会校验 checksum，对不上就拒绝打开数据库。所以 v1 发布后改表结构一律新增 `00N_*.sql`。fake 用 glob 读同一个目录，Rust 的测试会检查每个文件都注册了。
- 数据库文件放在 `%LOCALAPPDATA%\dlp-studio\data.db`，和 bin、archives 同一个根目录。
- 预设的 `opts_json` 读出来时先跟 `defaultOptions()` 合并、逐项校验，再交给 `buildArgs`。以后加新开关，旧数据不用迁移，一行坏数据也不会让 `buildArgs` 抛错。
- 失败的历史记录带 `job_json`（迁移 005），内容是队列的 `JobCtx`。重试从它重建任务，不重放 `args_json`，所以重试的任务也能续传、存队列。旧记录没有这一列，用链接加预设重下。
- 设置也存 SQLite 的 `settings(key, value)` 表，value 是 JSON。store 启动时读一次，改动时写回。读出来的值由 `core/settings.ts` 逐项校验，缺失或不合法就用默认值。
- archive 文件归 yt-dlp 管，App 只在四种情况下改它：「重新下载」之后补写成功的视频、列表里的单个视频重试成功后补写、删除列表时删掉整个文件、历史页「下次同步重新下载」删掉一行（design §7）。单个视频重试不传 `--download-archive`，因为 yt-dlp 会把缺片段的文件也记成已下载。

## 5. 测试和预览

| 层 | 怎么测 |
| --- | --- |
| core | vitest 单测，跟现在一样 |
| store | vitest，注入 fake platform，测完整流程（粘贴 → 完成 → 历史） |
| ui | 浏览器里跑 `npm run dev` + fake 后端，用 Playwright 截图对照 mock |
| Rust | `cargo test`，跟现在一样 |
| 端到端 | `npm run tauri dev` 用真实 yt-dlp 跑，素材只用 CC 授权内容（ADR-0004） |

fake 后端是 `platform` 的第二套实现。它吐出真实格式的进度行和 `-J` 结果，模拟依赖安装，数据库用 sql.js 跑同一份迁移 SQL。用 `npm run dev:fake`（`vite --mode fake`）切换。其他模式的构建会把 fake 分支整段裁掉。这样 UI 的大部分工作不用开 Tauri 窗口，也能截图验收。

## 6. 演进路线

阶段按依赖顺序排，每个阶段都是一段能用、外观已定稿的完整功能。具体待办在 `docs/roadmap.md`。

1. **地基**：目录重组、外壳（导航、皮肤、切页动画）、store、platform 双实现、SQLite 和设置
2. **依赖、首次启动和设置页**：引导页、设置页（含组件卡）、更新提醒
3. **下载队列**：粘贴入队、预取、卡片和分阶段进度、命令预览、写历史
4. **规格选择**：粘贴后先选规格、规格弹层
5. **列表**：列表 CRUD、同步、检查更新、重新下载
6. **历史、预设、平台**：其余三个页面
7. **打磨**：空状态、错误、离线、减少动画、退出确认
8. **发布**：安装包、CI、README

## 7. 失效边界

- fake 后端和真实后端会慢慢不一致。每个阶段结束前，必须用真实 yt-dlp 跑一次端到端。
- zustand 的按 id 订阅在几十个任务时没问题。历史每次只读 100 条，滚到 5000 条时（2026-12-25，fake 模式的 dev build 实测）最差一帧 21 ms，再读一页约 0.5 秒。靠两件事：每 50 行一块加 `content-visibility: auto`（不加时最差 56–76 ms，逐行加也有 55 ms），行用 `memo`，读新的一页时旧行不重新渲染。更多的条数没有测过，变慢时再上虚拟列表。
- 队列每 300ms 才写一次。App 被强制结束时，最后 300ms 里的变化会丢掉，最坏的情况是一个刚粘贴的任务没恢复。
- 失败的任务留着 temp 目录。如果卡片被清掉，以后也没再粘贴同一个链接，这个隐藏目录就一直留着，现在没有清理入口。
- 被关窗打断的直播录制，`.part` 留在隐藏的 temp 目录里，用户找不到。
