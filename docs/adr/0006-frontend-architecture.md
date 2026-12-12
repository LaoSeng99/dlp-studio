# ADR-0006: 前端分层和选型

- 状态：Accepted（2026-12-12）

## 决策

| 方面 | 选择 | 被否掉的选项 |
| --- | --- | --- |
| 分层 | `ui / store / core / platform`，依赖只能向下（见 `docs/architecture.md`） | 按页面分目录：业务逻辑会散进组件，单测要渲染 React |
| 状态 | zustand，按切片拆，组件用 selector 订阅。进度单独一个 store，每 100ms 合并写入 | React Context + useReducer：任何字段变化都让所有 consumer 重渲染，进度每秒多次更新扛不住。Redux Toolkit：对单人项目太重 |
| 动画 | Motion（`motion/react`）：`layout` 做 FLIP，`AnimatePresence` 做退出动画 | 自写影子元素（mock 的 `ghostOut()`）：要自己管 DOM 测量和清理，跟 React 的渲染时机容易打架 |
| 样式 | CSS Modules + 一个全局 `tokens.css`（皮肤变量） | Tailwind：mock 已经是一套成型的 CSS，翻译成 utility class 是纯成本。CSS-in-JS：运行时开销，且 React 19 下生态在收缩 |
| 路由 | 不用路由库，store 里一个 `view` 字段 | react-router：7 个页面、没有 URL、没有深链接，用不上 |
| 持久化 | `tauri-plugin-sql`（SQLite），查询写在 TS | Rust 侧 rusqlite + 每张表一组 command：业务会流到 Rust，违反 ADR-0001 |
| 后端接口 | `platform` 层有 tauri 和 fake 两套实现。fake 的数据库用 sql.js 跑同一份迁移 | 只用 `@tauri-apps/api/mocks` 的 `mockIPC`：只能在测试里用，浏览器预览还得另写一套 |

## 依据

- 进度更新频率高，必须做到「只有那张卡片重渲染」。zustand 的 selector 加浅比较可以做到，而且 Pool 的回调在 React 外面，zustand 的 `setState` 在 React 外面也能直接调用。
- style.md §5 把退出动画的选型留给了 M1。Motion 的 `AnimatePresence` 会把要移除的元素留在 DOM 里，等退出动画播完再删。这正好替代 mock 里的影子元素。

## 待验证（阶段 1 第一步）

- ~~`tauri-plugin-sql` 自定义路径~~ 已验证（2026-12-12，plugin-sql 2.7.0）：
  - 绝对路径可以用。插件用 `PathBuf::push` 把连接串拼到 `app_config_dir` 后面，push 绝对路径会整体替换（`wrapper.rs:365`）。
  - 迁移按 `load` 收到的连接串原文匹配（`commands.rs:35`），所以 `dbUrl` 只由 Rust 的 `app_paths` 产出。重启后 `_sqlx_migrations` 仍然只有一行。
  - `autoCreate` 默认是 true，这时插件会先建出空的 `%APPDATA%\com.dlpstudio.desktop`。所以改用 `load(dbUrl, { autoCreate: false })`，由 Rust 启动时先建好根目录和 0 字节的 `data.db`。实测之后没有再多出这个目录。
  - sqlx 不会创建父目录，根目录必须由 Rust 先建。
- Motion 的 `layout` 动画在 WebView2 里，几十张卡片同时重排时的帧率。

## 失效边界

- 如果以后要做多窗口，或者后台常驻下载（关掉窗口也继续下），状态就不能只放在 webview 里。那时要把队列移到 Rust，这个 ADR 要重写。
- `tauri-plugin-sql` 让前端可以执行任意 SQL。本地单用户 App 可以接受，因为 capability 只给主窗口。
