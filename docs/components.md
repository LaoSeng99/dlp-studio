# 组件与实现计划

本文回答「怎么搭」。分层和阶段以 `docs/architecture.md` 为准，选型以 ADR-0006 为准。下文的「mock」都指 `docs/ui/round2/hybrid.html`。

初稿由前端视角的设计评审写成，§7 记录架构上的裁定和仍待用户决定的事。

## 0. 影响计划的现状

1. `src/runner/pool.ts` 把 `./run` 的 `runJob`、`cancelJob` 当默认依赖，`run.ts` 又 import 了 `../args/build`。搬进 core / platform 后会互相依赖，所以搬家时要改两处：Pool 的 `run`、`cancel` 改为必须注入。`platform` 的 runner 只收 `string[]`，`flatten` 由 store 调用。
2. `Job.single.formatOverride` 只替换 `-f`。规格弹层还要改 `--merge-output-format`，或者改成 `-x --audio-format`，所以要换成整段替换 scene（§5.5）。
3. `tauri-plugin-sql` 默认把相对路径拼在 `app_config_dir()` 后面。传绝对路径能不能整体替换掉，要在阶段 1 的 spike A 实测。迁移按连接串原文注册，所以 Rust 和 TS 必须用同一个字符串。
4. mock 的 `.card:hover` 用 `transform`（`hybrid.html:90`），会和 Motion `layout` 抢同一个属性。卡片要拆成两层：外层 `motion.div` 管 layout，内层 `.card` 管 hover。
5. mock 的「进行中」和「已结束」是两个 `.grid`。React 的 key 只在同一个父节点下有效，卡片换区会重新挂载。解法见 §2.3。
6. `src-tauri/tauri.conf.json` 还是模板配置（800×600、系统标题栏）。mock 是 1000×680、自绘标题栏，阶段 1 要改成 `decorations:false`。
7. 「打开文件」「在文件夹中显示」用已装的 `tauri-plugin-opener`（`openPath`、`revealItemInDir`）。拦截关窗用 JS 的 `getCurrentWindow().onCloseRequested`。这两件都不用写 Rust。

## 1. 目录结构

```
src/
  main.tsx                    选 platform、建 store、挂 <App/>
  shared/                     只放类型，core 和 platform 都能 import
    events.ts                 RunEvent、DepEvent、Dep、Release、Installed、DepStatus
    paths.ts                  AppPaths
  core/                       纯 TS，不 import react、@tauri-apps、platform
    args/                     ← src/args/*（阶段 4 把 formatOverride 换成 choice）
      display.ts              quoteArg、previewSegments、diffArgs（给 flash 用）
    runner/                   ← src/runner/parse.*、pool.*（Pool 去掉默认依赖）
    task.ts stage.ts outcome.ts urls.ts meta.ts formats.ts listSync.ts
    presetOptions.ts settings.ts deps.ts history.ts platforms.ts fmt.ts
    layering.test.ts          扫 import，守住分层
  platform/
    types.ts                  Platform 接口（§4）
    index.ts                  loadPlatform()：按 import.meta.env.MODE 动态 import
    sql/executor.ts           SqlExecutor（execute / select）
    sql/repos/{settings,presets,lists,history}.ts   两套实现共用
    tauri/                    runner（← src/runner/run.ts）、deps（← src/deps/api.ts）、db、shell、window、notify、dialog、archive、paths
    fake/                     clock、runner、scripts、fixtures、deps、db（sql.js）、archive、shell、window、notify、dialog、seed
  store/
    index.ts                  createAppStore(platform) → { app, progress, pools }
    context.tsx               StoreProvider、useApp、useProgress、useActions
    progress.ts               独立的进度 store，100ms 合并写入
    slices/{app,settings,deps,queue,picker,lists,history,presets,platforms,ui}.ts
    effects.ts                状态变化后的副作用（写历史、通知、清进度）
  ui/
    styles/{tokens,global,keyframes}.css
    motion/{easing.ts,Enter.tsx}
    App.tsx                   MotionConfig reducedMotion="user" + AppShell
    shell/ components/ pages/{queue,lists,history,presets,platforms,settings,setup}/
src-tauri/
  migrations/001_init.sql     Rust 用 include_str! 注册，fake 用 Vite ?raw 导入
e2e/visual/*.spec.ts          Playwright：app（fake）和 mock 并排截图
```

删除 `src/App.tsx`、`src/App.css`、`src/assets/react.svg` 和 Rust 的 `greet`。

新增依赖：`zustand`、`motion`、`@tauri-apps/plugin-sql`、`@tauri-apps/plugin-notification`、`@tauri-apps/plugin-dialog`。开发依赖：`sql.js`、`@playwright/test`。脚本：`"dev:fake": "vite --mode fake"`。不用 `.env.fake`，因为 `.gitignore` 排除了 `.env.*`，`loadPlatform()` 直接判断 `import.meta.env.MODE === 'fake'`。

## 2. 组件树

格式：组件 · mock 类名或函数 · 订阅或 props · 动画（style.md §3 的名字）。

### 2.1 外壳

| 组件 | mock | 订阅 / props | 动画 |
| --- | --- | --- | --- |
| App | — | — | `MotionConfig reducedMotion="user"`，满足 style.md §4 |
| AppShell | `.win[data-skin]` `.blob` | `resolvedSkin`、`view==='setup'` 时隐藏 Nav | 换皮肤 300ms |
| TitleBar | `.tb .logo .wc` | actions：minimize、toggleMaximize、requestClose | 无。整条 `data-tauri-drag-region` |
| Nav | `nav .ni`，`setView` | `view`、进行中计数、列表忙碌、依赖更新状态 | hover 过渡 |
| NavIndicator | `#navind`，`navInd()` | `view` | 导航指示条 380ms |
| PageHost | `main#v-*`，`pageEnter()` | `view`，`key={view}` 重挂载 | 旧页直接消失 |
| Enter | `pageEnter` 的块表 | `{i}` | 切页：420ms spring，间隔 35ms |
| CommandSheet | `.sheet .code .legend`，单个任务照 round7 C1 | `ui.sheet`：`{kind:'queue'}` 或 `{kind:'task', id}`。切页、任务离开队列时关闭 | 底部面板 350ms，减少动画时只淡入。预览里新出现的参数 `flash`（不含链接） |
| ModalHost | `#modal` | `ui.modal` | 由 Modal 负责 |
| Toast | `.toast` | `ui.toast` | 下落 10px + 淡入，1.7s 后消失 |

全局键盘：Esc 调 `ui.escape()`，依次关面板、弹层、菜单（mock 第 1122 行）。

### 2.2 下载队列（v-queue）

- **QueueTop** `.top .bar.glass`：UrlInput `#url`、两组 Pills（种类、规格）、GoButton `.go`
- **SubBar** `.subbar`：预设说明 `#pdesc`、Toggle「粘贴后先选规格」、CmdPill `#cmdbtn`
- **SyncBar** `.syncbar`：订阅 `aggregateList` 的结果，`fade`
- **QueueGrid** `.scroll .sec .grid`：两个数组各用一个 `useShallow` selector（`core/queue.ts` 的 `queueSections`）。不能一个 selector 返回 `{active, finished}`，因为 `useShallow` 只比一层，两个新数组每次都不相等，React 会无限重渲染
- 「下载」按钮在输入框为空时 disabled
- 「命令」按钮显示 `previewSegments`：和 `addFromText` 共用 `jobCtxFor`，输入框里没有链接时 url 段是 `<url>`。卡片底部的 `</>`（round7 C1）显示 `Task.segments` 加 `Task.toolRuns`。排队中的任务也有 segments：池里参数的每次变化都经过 `plan()`，发 `planned` 事件
- 显示和复制（`core/args/display.ts`）：显示时数据目录缩成 `…\dlp-studio`，链接的查询值和 `--add-headers` 的值缩成 `…`，悬停看全文。复制的是能直接粘进 PowerShell 的 `& '<exe 绝对路径>' …`，exe 路径照抄 `deps.rs` 的目录布局，两边一起改
- 空状态 `.qempty` 照 hybrid.html 的 E1 做。`?scenario=queue` 由 `src/dev/seed.ts` 摆出 mock 的队列，只在 fake 模式加载
  - **TaskCard** `.card.glass`（`React.memo`，订阅 `tasks[id]`）：入队 `rise`、移除滑出、换区 FLIP
    - **CardThumb** `.thumb .ph .loading .chip .dur .fetch`：扫光 `sh`、转圈 `spin`、封面 `fade`
      - **ProgressOverlay** `.big .lab .shimmer`：订阅进度 store 的 percent。下载阶段数字直接更新，后处理阶段扫光
      - **StatusBadge** `.badge`：完成 `pop`，错误不动
    - **CardInfo** `.info .t .sub`：元数据到达时标题淡入
    - **Timeline** `.tl .dot`，`timeline()`：当前节点 `pulse`
    - **CardFoot / CardStats**：速度和剩余时间，订阅进度 store，selector 只取两个字段

### 2.3 队列页的动画做法

- **一个网格放两个分区。** 分区标题作为网格子项，设 `grid-column:1/-1`。卡片从「进行中」到「已结束」只是同一父节点下换位置，`layout` 直接做 FLIP，`rise` 不会重播。
  - 网格的子元素必须是**一个**数组（标题、active、标题、finished）。写成两个 `.map()` 的话，React 会分开比对两个子数组，卡片换区时就会被重新挂载。
- **两层**：外层 `CardSlot`（`motion.div`）负责入场、退出和 `layout`，内层 `.card` 负责 hover 的位移。分区标题是 `SecSlot`（`layout="position"`）。
- **移除**用 `AnimatePresence mode="popLayout" initial={false}`，退出 `{opacity:0, x:40}`，180ms ease-in。`.grid` 要设 `position:relative`，popLayout 按它来定位退出中的卡片。退出中的卡片加 `inert` 和 `pointer-events:none`。
- **补位延迟 140ms** 由 `QueueGrid` 自己判断：和上一轮渲染比，可见的 id 少了任意一个，这一轮的 layout 就加延迟。这样 `cancel`、`finishCancel`、`clearFinished` 以及被 `queueSections` 过滤掉的状态都能覆盖到，store 不用加只给动画用的字段。
- **任务已经从 store 删掉、卡片还在退出时**，`TaskCard` 显示它最后一次的状态。最后一张卡片退出时，网格会先保留着，等退出动画播完才换成空状态。
- **Motion `layout` 不支持按距离定时长。** 固定为 320ms `std`（style.md §5）。
- 减少动画：`AppShell` 包了 `MotionConfig reducedMotion="user"`。入场只留 150ms 的透明度变化。
- 已知限制：一张卡片自己变高时（比如出现 `acts` 行），`QueueGrid` 不会重渲染，所以下一行的卡片会直接跳过去，没有动画。
- 验证：`e2e/visual/motion.spec.ts` 用假时钟定格画面，断言补位的延迟、换区不重新挂载，以及 reduce 模式下没有位移。定格的画面和对照图拼在一起输出到 `e2e/visual/out/motion-*-side.png`。注意 `playwright.config.ts` 全局开了 `reducedMotion: 'reduce'`，动画相关的 spec 要自己改回 `no-preference`。

### 2.4 列表（v-lists）

- ListsPage：`.lp-tabs .ltab`、频道区标题和添加框、ChannelGrid `#gch`、RedownloadWarn `.warn`。没有列表时是居中的空状态（round8 L1）
- ListHead `.lhead`：原地改名（round8 R1）、「⋯」菜单、「重新下载」Checkbox `.chk`、`</>` 打开列表的命令面板
- **ChannelCard** `.card.ch .banner .stats .chbar .chst`：进度条宽度 200ms 过渡，没有百分比时 `ind`。同一个视频里进度条不后退，因为画面下完后音频又从 0% 数起
- **NewListModal** `.modal.nl`：草稿是组件本地 state，校验调 `validateNewList`，选文件夹调 `ui.pickFolder()`
- SyncBar（下载页顶部）：显示第一个正在运行的列表
- 弹层都渲染在页面这一层。放进 `.glass` 里会偏位，因为 `backdrop-filter` 会让它成为 `position: fixed` 的包含块

### 2.5 历史（v-history）

- HistoryBar `.hbar`：SearchBox、两个 Seg（状态、来源）、计数
- HistoryBody：`groupByDay` 的结果。每次读 100 条，滚到底再读。删除用 AnimatePresence，滑出后高度收到 0
  - DayGroup `.sec .hlist` → **HistoryRow** `.hr`，`hRow()` → **Menu** `.hmenu`（靠近底部时向上弹）

### 2.6 预设（v-presets）

- PresetList `.plist .pli`：内置组和我的组
- PresetEditor `.peditor`：格式单选（C1），下面按组列出开关。限速和字幕语言在回车或失去焦点时才保存，不合法就提示
- CommandCode 的 `preset` 形态：隔离和进度参数各收成一个「×N」，刚变的参数闪一下并滚到可见处，`--hls-use-mpegts` 单独标「仅直播」

### 2.7 平台、设置、首次启动

- **PlatformsPage**：SearchBox、`.pnote`、LetterPanel `.ppanel`、LetterRail `.rail`。数字开头的解析器归到 `#`，yt-dlp 标为坏掉的变灰
- **SettingsPage** `.set .setcard`：下载卡（两个 Stepper、视频和音乐两个目录、完成通知）、外观卡、组件卡（DepRow ×3、检查更新）、隐私卡
- **SetupPage** `.setup .tiles`：DepTile + Ring（`stroke-dashoffset` 300ms）、「开始使用」

### 2.8 规格弹层（阶段 4）

`FormatPicker.tsx`。草稿是本地 state，打开、应用、关闭走 picker 切片。底部显示的参数直接调 `choiceToSceneArgs`，和实际执行的同源。

- 同一时间只显示一个弹层，顺序是规格、下载过、命名。选到一半粘贴新链接不会丢草稿。
- 任务卡在等规格时显示「选择规格」，排队且有 `streams` 时显示「规格」。有 `choice` 时左上角标签显示它的名字。
- 真实视频有 20 多条视频流，两个列表各自滚动，封装和「不要视频」一直看得见。
- 每行铺一个透明的真 radio，点击和键盘都由它处理。

### 2.9 共享组件

| 组件 | mock | 用在哪里 |
| --- | --- | --- |
| CardShell（外层 motion.div + 内层 `.card`） | `.card` | TaskCard、ChannelCard |
| Pills | `.pills` | 队列顶栏 |
| Seg | `.seg2` | 历史筛选、规格弹层、设置 |
| Toggle | `.toggle-pill` | 队列、预设、设置 |
| Checkbox | `.chk` | 列表头 |
| Stepper | `.stepper` | 预设、设置 |
| OptRow | `.opt2` | 预设、设置 |
| Button / IconButton | `.go .pb .cb .pill` | 全部 |
| Modal | `.modal-bg .modal` | 规格弹层、新建列表、退出确认 |
| Sheet | `.sheet` | 队列命令、列表命令 |
| Menu | `.hmenu` | 历史 |
| Toast | `.toast` | 全局 |
| CommandPreview（sheet / inline / compact） | `.code` `.nlcmd` `.pe-cmd` | Sheet、新建列表、预设 |
| SearchBox | `.srch` | 历史、平台 |
| SectionHeader | `.sec` | 队列、列表、历史 |
| Spinner | `.mini` | 卡片、列表 tab、导航、SyncBar |
| Chip / Tag | `.chip2` `.tag` | 列表头、历史、规格弹层 |
| EmptyState | `.pempty` `.empty-sec` | 历史、平台、列表 |
| Thumb | `.thumb .hth .mth .banner` | 队列、历史、弹层、列表 |
| Icon | `I.*` | 全部 |

CommandPreview 上色：`iso` 虚线框，`scene` 和 `opts` 强调色，列表任务的 `mode` 绿色，`url` 紫色。

## 3. store 设计

### 3.1 组织方式

- `createAppStore(platform)` 返回 `{ app, progress, pools: { download, prefetch } }`。用 vanilla `createStore`，通过 context 注入。测试时每个用例新建一个，注入 fake platform。
- **进度是独立的 store，不是 app store 的切片。** zustand 每次 `setState` 都会跑一遍所有订阅者的 selector。进度每秒十几次，放进 app store，历史页、导航这些 selector 都会被白跑。
- Pool 的回调在 React 外面，直接调 `app.setState` 和 `progressSink.push`。

### 3.2 切片

```ts
interface AppSlice { boot: 'booting'|'ready'|'error'; bootError: string|null; view: View; paths: AppPaths|null;
  systemTheme: 'light'|'dark';
  bootstrap(): Promise<void>; setView(v: View): void; minimize(): void; toggleMaximize(): void; requestClose(): Promise<void>;
  exiting: 'ask'|'saving'|null; confirmExit(): Promise<void>; cancelExit(): void;   // 有没完成的就先问；saving 是在等直播存成文件
  reveal(): void }   // 窗口启动时隐藏，boot 结束（含失败）后 UI 调 reveal 显示；Rust 5s 后兜底 show

interface Settings { downloadLimit: number; prefetchLimit: number; videoDir: string; musicDir: string;
  notifyOnDone: boolean; skin: 'dark'|'warm'|'neutral'|'system'; prefetch: boolean;
  pickFirst: boolean; queuePresetId: string; lastDepsCheck: number|null }
interface SettingsSlice { settings: Settings; resolvedSkin: 'dark'|'warm'|'neutral';
  updateSettings(patch: Partial<Settings>): void }        // 改并发数时调 pool.setLimit

interface DepsSlice { deps: Record<Dep, { status: DepStatus|null; latest: Release|null; tile: TileState }>;
  updateState: 'unknown'|'latest'|'available'|'blocked';
  installMissing(): Promise<void>; retry(dep: Dep): Promise<void>; checkUpdates(): Promise<void>; update(dep: Dep): Promise<void> }

interface QueueSlice { tasks: Record<string, Task>; order: string[]; draftUrl: string;
  counters: { running: number; prefetching: number }; layoutCause: 'remove'|'reorder';
  addFromText(text: string): number; setDraft(t: string): void; submitDraft(): void; cancel(id: string): void;
  retryTask(id: string): void;   // 不叫 retry：所有切片合在一个平铺的 state 里，deps 已经有 retry(dep)
  clearFinished(): void; openFile(id: string): void; revealFile(id: string): void }

interface PickerSlice { picker: { taskId: string }|null; openPicker(id: string): void; applyPicker(c: FormatChoice): void; closePicker(): void }
// 改参数在 queue 切片的 chooseFormat(id, choice)，因为 JobCtx 和 plan() 在它的闭包里

// 完整签名见 src/store/slices/lists.ts
interface ListsSlice { lists: Record<string, ListRow>; listOrder: string[]; currentListId: string|null;
  channels: Record<string, ListItemRow>; channelIds: Record<string, string[]>; runs: Record<string, ChannelRun>;
  loadLists(); createList(d); renameList(id, name); setListDir(id, dir); setListPreset(id, presetId); deleteList(id); setRedownload(id, on);
  addChannels(listId, text); removeChannel(id); checkChannels(ids); syncChannels(ids); stopChannel(id) }

// 完整签名见 src/store/slices/{history,presets,platforms}.ts。选中的预设和平台的搜索词是页面的本地 state
interface HistorySlice { history: HistoryItem[]|null; historyFilter: HistoryFilter; historyMore: boolean; historyCounts: { all: number; matched: number };
  openHistory(); setHistoryFilter(f); loadMoreHistory(); historyChanged();
  removeHistory(id, how: 'record'|'file'|'resync'); retryHistory(id); openHistoryFile(id); revealHistoryFile(id) }

interface PresetsSlice { myPresets: Preset[];                // 只有「我的」。按 id 取预设一律用 presetFor(state, id)
  loadPresets(); copyPreset(id): string; renamePreset(id, name): string|null; setPresetBase(id, base); setPresetOptions(id, patch);
  deletePreset(id): Promise<boolean>; flushPresets() }

interface PlatformsSlice { extractors: { version: string|null; list: Extractor[] }|null; extractorsError: string|null; loadExtractors() }

// 阶段 1 只有 toast / showToast。sheet、modal、escape 随各自的组件加，pickFolder 随阶段 2 第 5 步（要装 plugin-dialog）
interface UiSlice { toast: { id: number; text: string }|null; sheet: SheetState|null; modal: ModalKind|null;
  showToast(t: string): void; openSheet(s: SheetState): void; closeSheet(): void; escape(): void;
  pickFolder(initial?: string): Promise<string|null> }

// 进度 store
interface ProgressState { byId: Record<string, ProgressSnap> }
interface ProgressSnap { percent: number|null; downloaded: number|null; total: number|null;
  speed: number|null; eta: number|null; pct?: number }
```

`progressSink.push(id, snap)` 先放进一个 Map，每 100ms 合并写一次。不用 `requestAnimationFrame`，因为窗口最小化时 WebView2 会暂停它。任务 settle 时立刻 flush，然后删掉这个 id。

### 3.3 只让那一张卡片重渲染

1. 网格订阅 `useShallow(selectQueueSections)`，只拿 id 数组。任务状态变了，数组不变，网格不渲染。
2. TaskCard（`React.memo`）订阅 `tasks[id]`。Task 对象只在低频事件时换引用：开始、阶段切换、元数据、文件、结束。进度行不碰 Task。
3. ProgressOverlay 和 CardStats 订阅进度 store 的具体字段。每 100ms 只有这两个叶子重渲染。
4. 「排队 #n」用 `useQueuePosition(id)` 返回一个数字，只有序号变了的卡片才重渲染。

### 3.4 `queue.addFromText` 的编排

1. `extractUrls(text)` 拿到 `{urls, ignored}`。
2. 每个 url 先 `findDuplicate`。重复就 toast「这个链接已经在队列里了」。
3. `createTask` + `planStages(sceneArgs)`，写进 `tasks` 和 `order`。
4. 开了预取，或者开了「先选规格」时，往预取池 enqueue `${id}:prefetch`。exit 时用 `meta.fromJson` 解析 stdout，dispatch `meta`，解析失败 dispatch `meta-failed`。
   - 「先选规格」的任务强制预取，即使预取开关是关的。预取不带预设的 `-f`（`anyFormat`），所以丢掉 `-J` 给的大小，也不 dispatch `formats`，因为它们描述的是 yt-dlp 的默认选择，不是这次下载。
   - 预取失败时，「先选规格」的任务 dispatch `use-preset`（awaiting-format 变 queued，choice 仍是 null），然后 `release`，并 toast「没能读取可选规格，已按预设「…」下载」（§7.2）。直播、只有一个格式、音乐预设但没有独立音频流时也一样，提示「这个链接没有可选的规格」。预取可能在命名或「下载过」窗口开着时就失败，所以 `admit` 进入 awaiting-format 时也检查一次。
   - 直链（`isDirectUrl`，按 URL 扩展名判断）进入 `awaiting-name`，下载 held 入池，`-o` 先带 `urlHash8`。命名窗口照 round5 K1 一次问一个（`naming` 队列），关掉等于默认名「标题-hash8」。命名后按 `JobCtx` 重算参数，`pool.update` 再 `release`。Pool 的 `onStart` 收到的是实际 spawn 的参数，所以 `start` 事件记下的和 update 之后的一致
5. 往下载池 enqueue `${id}`。`awaiting-format` 的任务用 `enqueue(task, { held: true })` 入队。不能 enqueue 之后再 `hold`，因为 enqueue 里会同步 pump，有空位时任务已经启动了。
   - `onStart`：dispatch `start`，带上这次的 segments。
   - `onEvent`：`core/taskEvents.ts` 的 `eventsOfLine` 把一行翻成 TaskEvent，`fakeScenarios.test.ts` 用的也是它。progress 和 ffmpeg-progress 写进 progressSink。stderr 里只有普通日志行进 `stderrTail`（保留最后 20 行），打在 stderr 上的进度行不进，否则每行进度都会换掉 Task 的引用。
   - `onSettled`：flush 进度，dispatch `settled`，再跑 `runEffects(prev, next)`。
6. Pool 新增 `onChange` 回调，用来更新 `counters` 和实现 `waitIdle()`。

`dispatch` 很薄：`reduceTask` 返回同一个引用就不 `set`。

### 3.5 状态机在 core，副作用在 store

- `reduceTask` 是纯函数。非法事件原样返回同一个引用，不抛错。
- `effects.ts` 比较前后的 status：进入 done 或 failed 时写历史，done 且开了通知时发通知。cancelled 不写历史（§7）。
- 取消在 UI 上是乐观的：`queue.cancel` 先把 id 移出 `order`，卡片立刻播退出动画，同时取消 `${id}:prefetch` 和下载。预取不等下载 settle 才取消，因为任务取消后它的结果没人用。下载和预取都 settle 之后，才把 Task 从 `tasks` 删掉，并 toast「已取消，相关进程已全部结束」。
- 更新依赖的顺序：两个池 `pause()` → `await waitIdle()` → `install` → finally 里 `resume()`。

## 4. platform 接口

```ts
export interface Platform {
  kind: 'tauri' | 'fake';
  paths(): Promise<AppPaths>;                 // root、bin、cache、archives、db、dbUrl
  userDirs(): Promise<{ videoDir: string; musicDir: string }>;   // 系统的视频、音乐文件夹，作默认输出目录
  runner: RunnerApi; deps: DepsApi; db: Repos; archive: ArchiveApi;
  shell: ShellApi; win: WindowApi; notify: NotifyApi; dialog: DialogApi;
}
export interface RunnerApi {
  run(id: string, args: string[], onEvent: (ev: RunEvent) => void, tool?: Tool): Promise<void>;  // tool 默认 'yt-dlp'
  cancel(id: string): Promise<boolean>;
  cancelAll(): Promise<number>;               // 启动时和退出时调用
}
export interface DepsApi {
  status(): Promise<DepStatus[]>;
  install(dep: Dep, onEvent: (ev: DepEvent) => void): Promise<Release>;
  latest(dep: Dep): Promise<Release>;
}
export interface Repos { settings: SettingsRepo; presets: PresetsRepo; lists: ListsRepo; history: HistoryRepo; queue: QueueRepo }
export interface QueueRepo { list(): Promise<QueueRow[]>; upsert(r: QueueRow): Promise<void>; remove(id: string): Promise<void> }  // 没结束的任务，architecture §3.2
export interface SettingsRepo { getAll(): Promise<Record<string, string>>; set(key: string, value: string): Promise<void> }
export interface PresetsRepo { list(): Promise<PresetRow[]>; upsert(r: PresetRow): Promise<void>; remove(id: string): Promise<void> }
export interface ListsRepo {
  load(): Promise<{ lists: ListRow[]; items: ListItemRow[] }>;
  create(l: ListRow, items: ListItemRow[]): Promise<void>;
  update(id: string, patch: Partial<ListRow>): Promise<void>;
  remove(id: string): Promise<void>;
  addItem(it: ListItemRow): Promise<void>;
  updateItem(id: string, patch: Partial<ListItemRow>): Promise<void>;
  removeItem(id: string): Promise<void>;
}
export interface HistoryRepo {                 // 完整签名见 src/platform/sql/repos/history.ts
  insert(r: NewHistoryRow, replaces?: number): Promise<number>;   // replaces：重试的结果替换掉旧的失败记录
  page(f: HistoryFilter, before: HistoryItem | null, limit: number): Promise<HistoryItem[]>;   // 游标分页，不读 args_json
  count(f: HistoryFilter): Promise<number>; jobOf(id: number): Promise<string | null>; remove(id: number): Promise<void>;
}
export interface ArchiveApi { read(listId: string): Promise<string[]>; add(listId: string, lines: string[]): Promise<void>; removeLines(listId: string, lines: string[]): Promise<void>; remove(listId: string): Promise<void> }
export interface ShellApi { openPath(p: string): Promise<void>; revealInFolder(p: string): Promise<void>; trash(path: string): Promise<boolean> }  // false：文件早就不在了
export interface WindowApi {
  minimize(): Promise<void>; toggleMaximize(): Promise<void>; show(): Promise<void>; focus(): Promise<void>; destroy(): Promise<void>;   // focus：还原最小化并放到最前
  theme(): Promise<'light'|'dark'>; onThemeChange(h: (t: 'light'|'dark') => void): () => void;
  onCloseRequested(h: () => void): () => void;   // 窗口一律不关，由 h 走 requestClose：没有没完成的任务才直接 destroy，否则出退出确认
}
export interface NotifyApi { notify(title: string, body: string): Promise<void> }
export interface DialogApi { pickFolder(initial?: string): Promise<string | null> }
```

- 仓储只依赖 `SqlExecutor`，tauri 和 fake 共用一份代码。`opts_json` 原样返回，和默认值合并由 core 的 `parseOptions` 做。
- 剪贴板不经过 platform。粘贴读 DOM `paste` 事件的 `clipboardData`，复制用 `navigator.clipboard.writeText`。

### 4.1 tauri 实现

- runner、deps：搬现有代码，加 `cancel_all`。
- db：`Database.load(paths.dbUrl)`，`dbUrl` 只由 Rust 的 `app_paths` 产出。
- shell：`openPath`、`revealItemInDir` 用 opener 插件，capability 加 `opener:allow-open-path`、`opener:allow-reveal-item-in-dir`，scope 是 `**`（输出目录由用户选）。`trash` 调 Rust。
- win 用 `getCurrentWindow()`，notify 用 `plugin-notification`，dialog 用 `plugin-dialog` 的 `open({directory:true})`。

### 4.2 fake 实现

- **runner 吐原始文本行**，让真实的 `parseLine` 和 `inferStage` 跑一遍。
  - 参数里没有 `--ignore-config` 或 `--encoding utf-8` 就 reject，等于在测试里强制执行 ADR-0003。
  - 按参数分流：`-J --flat-playlist` 返回频道 JSON，`-J` 返回合成的视频 JSON（`formats` 照 mock 的 VS/AS，封面是 mock `scene()` 的 SVG 渐变），`--list-extractors` 返回合成的平台名，其余走下载脚本。
  - 下载脚本：有 `-x` 时是音频流 + ExtractAudio。没有时是视频流 + 音频流 + Merger。最后输出 `DLPFILE|`。
  - URL 里带 `members-only`、`removed`、`denied`、`offline` 时，预取和下载都失败（要求登录、不存在、403、DNS 失败）。`meta-fail` 只让预取失败。`retry` 在第 4 片重试两次后继续。`fragment-gap` 第 4 片 404：带 `--abort-on-unavailable-fragments` 时中止，不带时跳过。`exists` 走「文件已存在」。`livestream` 是直播脚本（stderr 的 ffmpeg 统计行，20 行后自己结束）。`album` 是四个条目的合集，`multi-post` 是一条帖子里有四个视频。`slow` 放慢。
  - `-J` 的夹具和下载脚本共用 `fixtures.ts` 的格式表和简化的 `-f` 选择，所以预取的 `requested_formats` 和下载时的 DLPFMTS 一致。
  - cancel 时清掉计时器，发 `{type:'exit', code:1, cancelled:true}`。计时用注入的 `clock`，vitest 里用 fake timers。
- **deps**：`fresh` 场景三个都缺，`setup-error` 场景 deno 在 23% 时报网络超时。
- **db**：sql.js 跑同一份 `migrations/001_init.sql`，内存库。
- **archive**：内存 Map，和 runner 共享。
- **shell、win、notify、dialog**：只记录调用。
- **seed**：读 `?scenario=queue|lists-sync|history|picker-diy|setup…`，把 store 摆成 mock 的样子，只给截图用。

### 4.3 Rust 侧新增

| 项 | 职责 |
| --- | --- |
| `app_paths` | 返回各目录的绝对路径和 `dbUrl` |
| `cancel_all` | 关闭 Runner 里所有 job，等它们退出（最多 5 秒）再返回数量。webview 重载后恢复的任务会复用 id |
| `trash_file(path)` | 移到回收站（微软的 `windows` crate，`IFileOperation`，和资源管理器的删除一样）。只收绝对路径的文件。没有回收站的盘由 Windows 弹窗问是否永久删除 |
| `archive_read(list_id)` | 读 archive 的所有行。`list_id` 必须匹配 `^[a-z0-9_-]+$` |
| `archive_add(list_id, lines)` | 补写还没有的行。只在「重新下载」之后用，因为那次没有传 `--download-archive` |
| `archive_delete(list_id)` | 删除列表时删掉整个 archive 文件 |
| `archive_remove(list_id, lines)` | 删掉完全相同的行，写临时文件再改名替换 |
| `replace_file(tmp, target)` | 重新封装后用 `<target>.dlp-repair.tmp` 覆盖原文件，别的文件对一律拒绝 |
| `discard_gap_output(file, temp)` | 删掉带缺口的成品，让同参数重跑时只补缺的片段。temp 目录里（和成品相同的子文件夹下）没有它的 `.part-FragN` 就拒绝（`docs/spikes/archive-and-gaps.md`、`stage3-io.md` 的「-P temp」） |
| `file_size(path)` | 成品的字节数，不是文件就返回 null |
| `prepare_temp(dir)` / `remove_temp(dir)` | 建任务的 temp 目录并给 `.dlp-studio` 设隐藏属性 / 删掉 temp 目录，`.dlp-studio` 空了也删。只收 `<目录>\.dlp-studio\<8 位 hex>` |
| 迁移注册 | `include_str!` 注册 `migrations/*.sql`，用 `app_paths` 的同一个 `dbUrl`。`002_history_url_key.sql` 给 history 加 `url_key` 和两个索引，`003_queue.sql` 建 `queue_tasks`，`004_list_items_banner.sql` 给 `list_items` 加 `banner` 和 `fresh`，`005_history_job.sql` 给 history 加 `job_json` |
| 插件 | `tauri-plugin-sql`（sqlite）、`tauri-plugin-notification`、`tauri-plugin-dialog` |

### 4.4 迁移 001 在 design §6 上补的列

| 表 | 补什么 | 为什么 |
| --- | --- | --- |
| `history` | `kind`、`status`（done / failed / interrupted）、`error`、`args_json`、`extractor`、`video_id`、`host`、`thumbnail` | 从 archive 移除时要拼出 archive 行。迁移 005 再加 `job_json`：只有失败的记录有，存队列的 `JobCtx`，重试时据此重建任务，所以能续传 |
| `lists` | `redownload_next`、`last_synced_at` | |
| `list_items` | `name`、`thumbnail`（头像）、`total`、`recorded`、`last_synced_at`，迁移 004 再加 `banner`、`fresh` | 频道卡片的统计要跨重启。`fresh` 不能用 `total - recorded` 算，因为直播算在 `total` 里但不是新视频 |
| `presets` | 只存「我的」预设，去掉 `builtin` 列 | 内置预设由代码生成，以后改内置预设不用迁移数据 |

## 5. core 新模块

### 5.1 `core/task.ts`

```ts
export type TaskStatus = 'queued'|'awaiting-format'|'running'|'done'|'failed'|'cancelled';
export type Stage = { kind:'starting' } | { kind:'download'; stream:'video'|'audio'|'av' } | { kind:'postprocess'; name:string };
export interface Task { id; url; host; presetId; choice: FormatChoice|null; kind:'video'|'music';
  status: TaskStatus; stage: Stage|null; plan: StagePlan; requested: RequestedFormat[]|null;
  meta: { state:'pending'|'ok'|'failed'|'off'; title?; durationSec?; sizeBytes?; sizeApprox?: boolean; uploader?; thumbnail?; extractor?; videoId?; isLive?: boolean; formats?: StreamSet };
  segments: Segment[]|null; files: string[]; error: TaskError|null; stderrTail: string[];
  retry: {fragment; attempt; max}|null; skippedFragments: number[];
  addedAt: number; startedAt?: number; finishedAt?: number }
export type TaskEvent = {type:'start';segments;at} | {type:'stage';stage} | {type:'file';path} | {type:'stderr';line}
  | {type:'progress'} | {type:'retry';fragment;attempt;max} | {type:'fragment-skip';index}
  | {type:'meta';meta;source:'prefetch'|'download'} | {type:'meta-failed'} | {type:'choose';choice;plan}
  | {type:'use-preset'} | {type:'formats';requested;plan} | {type:'requeue'} | {type:'settled';settled:Settled;at};
// TaskError = { code: 'login'|'geo'|'denied'|'fragment'|'part-frag'|'unavailable'|'unsupported'|'server'|'network'|'spawn'|'unknown'; message }
export function createTask(i: { id; url; presetId; kind; pickFirst: boolean; prefetch: boolean; plan; now }): Task;
export function reduceTask(t: Task, ev: TaskEvent): Task;
```

要测的边界：
- 结果判定：cancelled 之后再来 settled 就忽略。`removed` 判为 cancelled。exit 0 加 `cancelled:true` 判为 cancelled。exit 非 0 判为 failed，error 来自 `humanizeError`。`error`（spawn 失败）判为 failed。文件已经存在时 yt-dlp 不下载，但照样输出 DLPFILE，另有一行 `already-downloaded`，判为 done（`docs/spikes/stage3-io.md` #3、#4）。
- 元数据按字段「谁先到用谁」，后到的不覆盖。任务结束后才到的元数据也写入。
- `choose` 只在 queued 或 awaiting-format 下生效，会把 awaiting-format 变成 queued。它同时换掉 `kind`、`requested` 和估算体积，否则卡片还显示预设选中的格式。`use-preset` 只在 awaiting-format 下生效，不设 choice。
- 阶段只往前走。

`core/outcome.ts` 的 `humanizeError(lines)`：把要求登录、视频不可用、网络错误、地区限制、片段下载不到映射成中文。单独一行的 `ERROR: ` 要和下一行拼起来（`docs/spikes/retry-fragments.md` #3）。匹配不上就显示最后一行 `ERROR:`。

重试和片段缺失（`docs/spikes/retry-fragments.md`）：
- `parse.ts`（已完成，`docs/spikes/stage3-io.md`）：`retry`、`fragment-skip`、`meta`（DLPMETA）、`formats`（DLPFMTS）、`already-downloaded`、`ffmpeg-progress`（直播只有这个进度）。`progress` 带 `formatId`。各类行都可能出现在 stdout 或 stderr，解析不分流。
- Task 新增 `retry: {fragment, attempt, max}|null`（下一条进度行到来时清空）和 `skippedFragments: number[]`。
- （2026-12-13 改：设置 `autoSkipFragments` 默认打开，打开时直接用跳过模式，下面这套中止和续传只在关掉时生效）片段策略（用户已定）：普通下载带 `--abort-on-unavailable-fragments`。因为片段中止而失败时，store 的 effects 自动重新入队，用同一份参数续传，最多 3 次，间隔 30 秒、2 分钟、5 分钟。Task 加 `autoRetry: {round, at}|null`，卡片显示倒计时。3 次都失败后，换成去掉这个参数的跳过模式再入队一次。
- （已实现，`core/verify.ts` + `queue.verify`。触发条件改为：跳过过片段、直播、或者链接是 m3u8。ffprobe 和 ffmpeg 不进池，用 `${id}:check` 直接跑，跑过的命令记在 `Task.toolRuns`，等第 7 步的命令面板显示。「不完整」卡片的「重新下载」带 `--force-overwrites`，之后的自动续传会去掉它）下载后检查：跳过过片段，或者用了 ffmpeg 下载器的任务，进入 `running` 下的 `verifying` 阶段，跑 `ffprobe -v error -show_entries format=duration`。打不开就判 failed（「缺的是关键片段，文件打不开」）。能打开就判 done，带 `incomplete: true`。如果时长比 `-J` 的 `duration` 短 2 秒以上，也标 incomplete。
- 签名链接（`docs/spikes/retry-fragments.md` 「带签名 token 的链接」）：`humanizeError` 把 401、403、410 归成 `denied`，effects 遇到 `denied` 不自动重试。直链任务（通用提取器）的 `-o` 用 `%(title)s-<hash8>.%(ext)s`，hash 由 core 的 `urls.ts` 按主机加路径算（不含查询参数）。新增 `queue.replaceUrl(id, url)`：换链接后沿用原来的 `-o`，重新入队。
- 显示层 `core/args/display.ts` 加 `maskQuery(url)`。卡片、历史、命令预览用它，复制和实际参数不用。
- Rust 的 `Tool` 枚举加 `Ffprobe` 和 `Ffmpeg`（`runner.rs:36`），路径和 yt-dlp 一样，只来自 bin 目录。
- 伪装分片和时间戳（`docs/spikes/disguised-hls.md`）：`verifying` 阶段的 ffprobe 同时读 `format_name` 和 `duration`。容器是 `mpegts` 但扩展名不是 `.ts`，或者时长超过预期 1.5 倍，就跑 `ffmpeg -f mpegts -i <in> -c copy <out>` 修复，然后再检查一次。修复命令和 yt-dlp 的命令一样，显示在卡片的命令面板里（硬规则 1 的精神：执行了什么都给用户看）。预期时长取 `-J` 或 DLPMETA 的 `duration`。generic 点播 HLS 也有，是 yt-dlp 累加 EXTINF 得到的（`stage3-io.md` #7）。
- `buildArgs`：`opts.hlsUseMpegts` 只在直播任务里输出，点播任务即使预设打开了也不加。build.test 补一条用例。直播里它只是跳过结束后的 `FixupM3u8`，录制中的 `.part` 加不加都是 MPEG-TS（`stage3-io.md` 直播 C）。
- （已实现，`src-tauri/src/ctrlc.rs` + `stop_job`。cargo test 用 re-exec 验证过「没有控制台的短命进程」能停掉子进程。坑：如果 App 自己继承了「忽略 Ctrl+C」（启动它的进程用了 CREATE_NEW_PROCESS_GROUP，`cargo test` 就是这样），spawn 出的 yt-dlp 也会忽略，所以 `run()` 一开始调 `SetConsoleCtrlHandler(NULL, FALSE)` 清掉。直播任务确认是直播后 `pool.detach`，不占下载名额，但 `waitIdle` 和依赖更新仍然等它）直播「停止并保存」：向任务的控制台发 `CTRL_C_EVENT`（`AttachConsole` 子进程，再 `GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0)`），yt-dlp 会让 ffmpeg 收尾并照常输出 DLPFILE。发送方要先忽略 Ctrl+C，否则会被自己发的信号杀掉。这个状态会被之后 spawn 的子进程继承（`stage3-io.md` 直播 D、G），所以发送放在另一个短命进程里做：App 用 `dlp-studio.exe --send-ctrl-c <pid>` 启动自己，main 入口先判断这个参数，发完就退出，不启动界面（用户 2026-12-13 定）。「取消」仍然关 Job Object。
- 并发分片在 Windows 上报 `.part-FragN` 找不到（用户遇到过，没复现）：`humanizeError` 识别出来以后，自动用 `-N 1` 续传重试一次。

缺片段先问、下载过先问（round6 G1、D1，`docs/spikes/archive-and-gaps.md`）：
- 参数：`--fragment-retries` 移到 mode 段，单个下载不论中止还是跳过都是 3 次，列表同步 10 次，还下不到就中止这个视频，`.part` 留给下次同步。跳过模式加 `--keep-fragments`（直播不加）。
- `awaiting-gap`：跳过过片段的非直播任务，verify 判出 incomplete 或 broken 时不结束，`verified` 带 `{ ok: 'gap', reason, broken }`，Task 记 `gap` 和 `gapRound`，不写历史。`queue.fillGaps` 调 `files.discardGapOutput` 后用同一份参数 `requeueWith`，`gapRound + 1`。`queue.acceptGaps` 发 `gap-accepted`：不是 broken 就 done 并带 `incomplete`，是 broken 就 failed。任务进入 done（或从 awaiting-gap 进入 failed）时，store 调 `files.removeTemp` 删掉整个 temp 目录，片段也在里面。卡片的片段条来自 `parse.ts` 的 `fragment-total`（`[hlsnative] Total fragments: N`），只有一路分片流时才画。
- `awaiting-dup`：粘贴后的任务一律先 held 入池，`history.findDone({ urlKey })` 查完才放行（直链这时才进命名队列）。查到就发 `seen`，Task 记 `seen: { past, then }`，排进 `seenQueue`，由 `SeenModal` 一次问一个，它排在命名窗口前面。预取拿到非 Generic 的 extractor 和 id 时再查一次，这时任务必须还没开始（queued 的先 `pool.hold`）。`skipSeen` 走 cancel 但不弹「已取消」提示。`downloadAgain` 给 job 加 `forceOverwrites`，发 `seen-again` 回到 `then`。查库失败只弹提示，不拦下载。job 已有 `forceOverwrites` 时不再问，否则选了重新下载的任务会在预取回来后被问第二次。
- `urlKey(u)` 是 `host + pathname`，保留非默认端口，不含查询参数和 `#`。

### 5.2 `core/stage.ts`

```ts
export type Node = 'start'|'video'|'audio'|'av'|'pp'|'done';
export interface StagePlan { nodes: Node[]; ppLabel: string }
export function planStages(args: string[], requested?: RequestedFormat[]): StagePlan;   // args 是 scene 加 opts 两段
export function inferStage(line: ParsedLine, ctx: { plan: StagePlan; requested: RequestedFormat[]|null }): Stage|null;  // 只往前走由 reduceTask 保证
export function postprocessLabel(name: string): string;  // Merger→合并 ExtractAudio→转换 FFmpegMetadata→写元数据 EmbedThumbnail→嵌入封面 MoveFiles→收尾 …
export function timelineState(plan: StagePlan, stage: Stage|null, status: TaskStatus): { cur: number; past: number; error: boolean };
```

要测的边界：
- 区分视频流和音频流时，用进度行的 `formatId` 去 DLPFMTS 里查 vcodec 和 acodec（`stage3-io.md` #2）。DLPFMTS 是空数组时只有一个流，按 `planStages` 的节点走。
- 单文件格式只有一个 `av` 节点。有 `-x` 时只有一个音频节点。
- `percent` 为 null 的进度行。
- 多个后处理器先后出现：阶段停在 pp，只换标签。
- 字幕、封面这类第三个文件不新增阶段。

`core/meta.ts` 的 `fromJson(stdout)`：读预取的输出，返回 `{ meta, requested }`，播放列表或解析失败返回 null。顶层没有大小时，用 `requested_formats` 的大小相加。

### 5.3 `core/urls.ts`

`extractUrls(text)`、`normalizeUrl(u)`（trim、host 转小写、去掉 fragment）、`findDuplicate(url, tasks)`、`hostOf(u)`。

要测的边界：CRLF、首尾空白、同一次粘贴里的重复、非 http(s) 行计入 ignored。没完成的任务都算重复，失败的任务只能点「重试」。带 `list=` 的链接原样保留。

### 5.4 `core/listSync.ts`

签名见源码。要点：

- `parseFlatPlaylist` 递归展开嵌套的分组，按 archive 键去重。单个视频当成只有一条的列表。
- `countAgainstArchive` 估算新视频数。有条目拼不出 archive 键时返回 null，界面显示「—」。
- `syncLine` / `syncEnd` 以 `Downloading item N of M` 为界，把输出切成一个个视频的结果：新增、硬盘上已有、已记录、直播跳过、失败。序号自己数，因为嵌套的频道每组都从 1 开始。
- `reduceChannel` 是频道的状态机：`wait → list → wait → dl → done`，检查更新停在 `checked`。不合当前阶段的事件返回原对象。
- `shouldClearRedownload`：至少一个频道完成，而且没有频道被中途停止，才取消勾选。
- 退出码不等于 0 时，处理过视频就算完成并带失败数。一个视频都没处理，或者没有视频失败却还有剩下的，算频道出错。
- 目录在用户手动改之前跟着名字变，音乐预设用音乐根目录。

### 5.5 `core/formats.ts`（design §5.2）

类型和签名看源码。规则的依据在 `docs/spikes/stage4-formats.md`。

- `streamsFromFormats`：`-J` 的 `formats` 从差到好，倒过来就是显示顺序。丢掉 storyboard、`has_drm`、DRC 音轨，重复的只留最好的一条。只有完全没有纯视频流时才列合一格式（`muxed`）。
- 分辨率按 `max(短边, 长边×9/16)` 归到标准档位，宽银幕和竖屏都显示网站标的那一档。
- `recommend`：凑不出来的位置是 null。「体积最小」取 480p 以上、低于最高档的最低一档，没有就取次高档。
- 「车机兼容」优先双声道 AAC，和 `video-compat` 预设一致。用 `music-compat` 粘贴时，「只要音频」是转成 MP3。
- `choiceToSceneArgs`：`-f v+a --merge-output-format …`、`-f a -x [--audio-format …]`，合一格式只有 `-f <id>`。有损转码加 `--audio-quality 0`。
- `Job.single.choice` 存在时整段替换 scene，`opts` 段保留。
- `Task.streams` 只存挑过的流（真实 4K 视频约 4 KB，`-J` 原文约 700 KB），跟着任务落库，重启后不用重新预取。
- 选的格式下载时已不存在就失败，不换成别的。

### 5.6 `core/presetOptions.ts`

`parseOptions(json)`、`presetOfRow(row)`、`copyName`（重名就加序号）、`presetNameProblem`、`readLimitRate`、`readSubLangs`、`OUTPUT_TEMPLATES`。

要测的边界：`opts_json` 是 null、非法 JSON 或数组。未知的键直接丢掉。类型不对的字段用默认值。`concurrentFragments` 是 0、17 或 2.5 时用默认值。`limitRate` 是 `5M` 或 `5MB`。`base` 不认识时回退到 video-compat。

### 5.7 其他

- `core/history.ts`：`groupByDay`、`timeLabel`、`presetLabel`、`historyActions`（规则照 design §7）。筛选和搜索在 SQL 里做
- `core/platforms.ts`：`parseExtractors`（`(CURRENTLY BROKEN)` 读成 `broken`，重复的名字只留一个）、`groupByInitial`（数字开头的归到 `#`）、`highlight`
- `core/deps.ts`：`hasUpdate`、`tileReducer`
- `core/fmt.ts`：字节、速度、剩余时间、时长的格式化

## 6. 分阶段实现步骤（一步一个 commit）

验证方式的缩写：**V** 是 vitest。**F** 是 `npm run dev:fake` 加 Playwright 并排截图，app 用 `?scenario=…`，mock 用 `#view-skin`，两边都冻结动画。**T** 是 `npm run tauri dev` 真跑。

mock 里有随机数，做不到逐像素一致。F 的产出是并排图给人看，看过以后把 app 的截图存成 `toHaveScreenshot` 基线。

### 阶段 1：地基

1. **spike A：plugin-sql 自定义路径。** 加 plugin-sql，写 `app_paths` 和只有 settings 表的迁移，用绝对路径的 `dbUrl` 注册并 load。T：`%LOCALAPPDATA%\dlp-studio\data.db` 生成了，`_sqlx_migrations` 有一行。重启后迁移不重复执行。查 `%APPDATA%` 下有没有多出空目录。结论写回 ADR-0006。如果失败，退路是用 `app_local_data_dir`。
2. **spike B：Motion `layout` 的帧率。** dev-only 的 `?bench=flip` 页：40 张 `.glass` 卡片每秒随机重排，同时 4 张卡片每 100ms 更新进度。用 rAF 记录帧间隔，对比开关 `backdrop-filter`、Motion 和手写 FLIP 四组。判定线是 p95 < 20ms，结论写回 ADR-0006。
3. **搬家。** `git mv` 到 core、platform、shared。Pool 去掉默认依赖，`platform/tauri/runner` 只收 `string[]`，删掉模板文件，加 `core/layering.test.ts`。V、`npx tsc --noEmit`、`cargo test --lib` 都要通过。
4. **platform 接口和双实现骨架。** tauri 包住现有的 runner 和 deps。fake 实现下载脚本和 deps。加 `loadPlatform()`、`dev:fake`。V：fake 脚本经过 `parseLine` 能得到 progress、postprocess、file 三类事件，缺隔离参数时 reject。`npm run build` 后 dist 里不能有 `sql-wasm` 和 `fake/`。
5. **迁移 001 全表和设置仓储。** `SqlExecutor`、tauri 和 sql.js 两套实现、settings 仓储、`core/settings.ts`。V：在 sql.js 上跑同一份迁移。
6. **样式基础。** `tokens.css`、`global.css`、`keyframes.css`（带 reduced-motion）、`easing.ts`。窗口改成 1000×680、`decorations:false`，capabilities 加窗口权限。T。
7. **store 骨架。** `createAppStore`、context、app 切片（启动顺序：paths → cancelAll → 读设置 → 读依赖状态 → 决定进 setup 还是 queue）、settings、ui、进度 store，两个 Pool。V：改设置会落库，进度合并写入在 fake timers 下每 100ms 只通知一次。
8. **外壳。** AppShell、TitleBar、Nav、NavIndicator、PageHost + Enter、Toast、皮肤切换、7 个空页面，引入 Playwright。F：三套皮肤对照 mock 的 `#queue-dark`、`#queue-warm`、`#queue-neutral`。
9. **端到端。** T：窗口能拖动、能关，db 文件存在，用 dev-only 的 `window.__dlp.run(['--version'])` 确认 run_job 还是通的。

### 阶段 2：依赖、首次启动和设置页

1. core `deps.ts`：tile reducer 和 `hasUpdate`。V。
2. Pool 加 `onChange`，store 加 `waitIdle()` 和 `counters`。V。
3. deps 切片：缺依赖就进 setup，三个依赖并行安装，可以重试。V：用 fake 的 `setup-error` 场景跑完整流程。
4. SetupPage。F：对照 `#setup-dark`。
5. SettingsPage 整页。改并发数调 `pool.setLimit`，「更改」目录调 `ui.pickFolder`。F。
6. 更新检查：启动时检查，一天最多一次。Nav 的 `.dot`。「更新」按钮走 pause → waitIdle → install → resume。V、F。
7. 端到端 T：把 bin 临时改名，走一遍真实安装。再从设置页更新一次 yt-dlp。

### 阶段 3：下载队列

- 下载页的预设下拉按 round3 A3 做，已经合并进 `hybrid.html`。设置里只存 `queuePresetId`，分段按钮的高亮由它推出来。id 找不到时（自定义预设被删了）用 `DEFAULT_PRESET_ID`。

0. **spike（硬规则 5）**：`IO_ARGS` 加 `--no-quiet` 和 `--retry-sleep`（已验证可行），补上 parse 的 retry 和 fragment-skip。默认跳过之后再下一次是否需要 `--force-overwrites`。`--print "video:DLPMETA|…"` 能不能用。`--progress-template` 里能不能用 `%(info.format_id)s` 区分视频流和音频流。文件已经存在时 after_move 还打不打印。直播的「停止并保存」怎么让 yt-dlp 正常收尾（关 Job Object 会直接杀掉进程，来不及收尾，要找到能代替 Ctrl+C 的办法）。确认后更新 `IO_ARGS` 和 `parse.ts`。V。（已完成，见 `docs/spikes/stage3-io.md`）
1. core `urls.ts`、`task.ts`、`outcome.ts`。V。
2. core `stage.ts`、`meta.ts`。V。
3. fake 补全：-J 夹具、两种下载脚本、错误场景。V。
4. queue 切片编排、effects、history 仓储的 insert。V：粘贴到完成再到历史。预取失败时下载照样成功。取消时连带取消预取。重复粘贴会提示。改并发数立刻生效。
5. 静态卡片、QueueTop、SubBar、Ctrl+V。F：对照 `queue-dark.png`、`queue-warm.png`。
6. 动画：一个网格两个分区、退出、补位、卡片两层结构。F：冻结帧对照 `motion-cancel.png`、`motion-done.png`，再加一张 reduce 模式的截图。（已完成，见 §2.3）
7. CommandSheet 和队列的命令预览。F。（已完成：`e2e/visual/commands.spec.ts`，对照 `docs/ui/round7/shots/C1.png`。T：`node scripts/drive-real.cjs cmd`，复制出来的 yt-dlp 命令加 `--simulate` 在 PowerShell 里跑，打印的文件名和 App 下载的一致）
8. 完成后的动作：打开、在文件夹中显示、通知、导航徽章。T。（已完成。同时做了队列跨重启和隐藏 temp 目录，见 architecture §3.2。T：`node scripts/drive-real.cjs persist`）
9. 关窗：（2026-12-14 改）不再写 `interrupted`。拦截系统关窗（Alt+F4、任务栏）也走 `prepareClose`，然后 cancelAll、destroy。标题栏的关闭按钮已经这样做了。确认框放到阶段 7。V、T。（已完成。T：`node scripts/drive-real.cjs sysclose`）
10. 端到端 T，只用 CC 素材：两种预设各下一次。下载中取消，用 `Get-Process ffmpeg` 确认没有残留。下到一半关掉 App，重启后确认自动续传。（已完成：`node scripts/drive-real.cjs cc`。取消放在合并阶段，ffmpeg 真的在跑。）

### 阶段 4：规格选择（已完成）

真实端到端用 `node scripts/drive-real.cjs format`，结果在 `docs/spikes/stage4-formats.md` 末尾。带 `list=` 的链接问单个还是整个列表，留在阶段 7。

### 阶段 5：列表（已完成 2026-12-25）

0. mock 和 spike：round8（空列表 L1、原地改名 R1、改预设 P1），`docs/spikes/stage5-lists.md`。
1. core `listSync.ts`，`parse.ts` 加 `item`、`archived`、`filtered` 三种行。
2. args 加 `{kind:'list-check'}`。list 任务加 temp、中止参数和 `--match-filters`。每个视频的信息用现有的 `DLPMETA`，加了 `webpage_url`。
3. 迁移 004、Rust 的 `archive.rs`、lists 仓储、fake 的 archive 和频道。
4. lists 切片：每个频道先跑 `ch:<id>:check`，再跑 `ch:<id>:sync`，都进下载池。没有新视频就不跑第二个。
5. ListsPage、ChannelCard、菜单和确认弹层。
6. NewListModal、SyncBar、列表的命令面板、导航的转圈。
7. 真实端到端用 `node scripts/drive-real.cjs lists`，结果在 `docs/spikes/stage5-lists.md` 末尾。

### 阶段 6：历史、预设、平台（已完成 2026-12-25）

0. spike：预设开关的真实行为，`docs/spikes/stage6-presets.md`，结论写进 `core/args/build.ts`。
1. core `history.ts`、`presetOptions.ts`、`platforms.ts`。
2. 迁移 005，Rust 的 `trash_file` 和 `archive_remove`，history 和 presets 仓储。
3. presets 切片，所有页面改用 `presetFor`，保存做 300ms 防抖，关窗前写完。
4. PresetsPage。
5. history 切片：三种删除，用 `job_json` 重试，列表里的单个视频重试。
6. HistoryPage：筛选、分页、按天分组、行菜单。
7. 平台页：`--list-extractors` 不进池，按 yt-dlp 版本缓存在内存里。
8. 真实端到端用 `node scripts/drive-real.cjs` 的 `history`、`presets`、`platforms`，结果在 `docs/spikes/stage6-presets.md` 末尾。

### 阶段 7：打磨（已完成）

0. spike：报错原文和播放列表查询，见 `docs/spikes/stage7-errors.md`。
1. core：错误规则、`depProblem`（组件下载的英文报错）、`exit.ts`（哪些算没完成）、`playlistIdOf`、`presetForChoice`、任务种类 `playlist-info`。
2. 退出确认：`ExitModal` 挂在 `AppShell`，用 `Modal` 的 `level={2}`，盖在所有弹层上面，只有最上面的窗口收 Esc。
3. `list=` 的询问：`picker.playlists` 用预取池查，`newList` 可以带初始内容和要撤掉的任务。
4. 重试失败的、历史的真实大小、删失败记录时清中间文件。
5. 减少动画：`e2e/visual/reduced.spec.ts` 走遍每一页和弹层，不允许有位移和缩放。历史 5000 条见 architecture §7。
6. 真实端到端：`drive-real.cjs` 的 `exit`、`playlist`。

### 历史的批量删除（2026-12-25）

mock 是 `docs/ui/round9/s-history-bulk.html` 的 S1 和 C1。勾选只存 id（`historyPicked`），所以能包括还没加载的行。删完后 `historyEpoch` 加一，列表整块换掉，不逐行播放离场动画。真实端到端是 `drive-real.cjs history E`。

### 其他网站的合集（2026-12-25）

mock 是 `docs/ui/round10/p-collection.html` 的 P1，实测的输出在 `docs/spikes/stage7-errors.md`。`core/collection.ts` 有两个入口：`collectionWatch` 逐行看下载的 stdout，`collectionFromJson` 看预取的 JSON。识别到后 store 先停掉进程，等它退出才进入 `awaiting-collection`，所以两个按钮按下时不会撞上旧进程。选了「全部下到这里」会在 `JobCtx` 记 `wholeCollection`，之后重试、重启都不再问。真实端到端是 `drive-real.cjs album`。

### 多语言

设计见 ADR-0007。

1. 装 i18next 和 react-i18next，建 `src/i18n/`、`shared/msg.ts`、两份 JSON，设置加 `language`，`layering.test.ts` 加上 i18n 这一层。V。
2. core 改成返回 `Msg`，迁移 006 给历史加一列存 `Msg`，`trash.rs` 改成返回错误代码。V、`cargo test --lib`。
3. store 的提示和系统通知。V。
4. 界面逐页改。F：Playwright 固定 `zh-CN`，中文截图应当不变，只有设置页多一行。
5. 英文文案，逐页截英文图，用户看过再存成基线。F。
6. 防漏测试：两份 JSON 的 key 和变量一致，`core`、`store`、`ui` 的字符串里没有汉字。T：切换语言、看历史、重启后语言还在。

### 阶段 8：发布

1. NSIS 安装包：装给当前用户，不需要管理员权限，安装界面有中英文，WebView2 缺失时由安装程序下载。先确认安装目录不和数据目录 `%LOCALAPPDATA%\dlp-studio` 重叠。检查 dist 里没有 fake 代码。不做 MSI，它面向企业批量部署。
2. App 自身的更新提醒：只提醒并打开 Release 页，不自动安装。沿用 `store/slices/deps.ts` 的检查方式，一天最多一次。
3. GitHub Actions：`ci.yml` 跑 `tsc`、vitest、`cargo test --lib`。`release.yml` 在推 `v*` 标签时打包，建草稿 Release，附 SHA-256。Playwright 不进 CI，截图基线跟机器的字体有关。
4. README（英文和中文）和截图：截图用 fake 场景加 CC 标题，写明安装包没有代码签名。
5. 公开前检查整个 git 历史：密钥、个人路径、有版权的标题和图片。用户看过结果再公开。
6. 仓库改成公开，发 `v0.1.0`。T：干净环境安装、覆盖安装、卸载后用户数据还在。

## 7. 架构裁定

### 7.1 评审意见的处理

| 评审意见 | 裁定 |
| --- | --- |
| 关窗和打开文件夹不需要 Rust | 接受。Rust 只新增 §4.3 那几项 |
| fake 的数据库用 sql.js，不用手写 Map | 接受。这样仓储的 SQL 在 vitest 里就会执行 |
| 进度用独立的 store，不只是一个切片 | 接受，ADR-0006 已同步 |
| 「组件页」在 mock 里不存在，设置页提前到阶段 2 | 接受。导航里的「组件」项跳到设置页的组件卡（§7.3） |
| 列表同步每个频道跑两个进程（先列出，再下载） | 接受。design §5.3 已同步 |
| 启动时 `cancel_all`，主动结束上次遗留的进程 | 接受。会留下 `.part`，以后可以续传 |

### 7.2 mock 和 design 的冲突（已定）

| 问题 | 裁定 |
| --- | --- |
| mock 默认规格是「最高规格」 | 以 design 为准，默认车机兼容 |
| 两个保存位置（视频、音乐） | 照 mock 做 |
| 默认保存路径 | 用系统的「视频」「音乐」文件夹，不写死 `D:\`。design §7 已同步 |
| cancelled 和 interrupted 进不进历史 | cancelled 不进。（2026-12-14 改）没结束的任务跨重启接着下，不再写 interrupted，见 architecture §3.2 |
| 先选规格，但预取关了或失败了 | 先选规格的任务强制预取。失败就按预设入队并提示 |
| 命令预览里路径太长 | 只在显示时缩写，悬停看全文，复制时复制全文。参数数组本身不变，所以不违反硬规则 1 |
| 字幕语言的默认值 | `zh-Hans,zh-CN,zh,en`（用户 2026-12-25 定） |
| 列表重命名、删除、移除频道没有 mock | 菜单是 round3 B1，改名、改预设和空列表是 round8 的 R1、P1、L1 |
| 退出确认、队列空状态、F2 的列表询问没有 mock | round3 的 D1、E1、F2 |

### 7.3 用户的决定（2026-12-12）

- 下载页加预设下拉，强制转码和自定义预设都能从下载页选。布局选了 round3 A3。
- 皮肤选「跟随系统」时，系统浅色用暖色，系统深色用深色。
- 导航的「组件」项点了跳到设置页，滚到组件卡，更新小圆点保留。没有单独的组件页。
- 开发前先把所有缺的 mock 补完，由用户挑定，再开始阶段 1。
- 片段缺失（round3 I 项）：I2 默认中止，加上自动续传重试 3 次，然后自动跳过，最后用 ffprobe 检查。
- round3 挑定：A3、B1、C1、D1、E1、F2、G2、H1、I2、J1。直播录制留在 v1，直播不占下载名额。
- 「流式视频」指点播的 HLS / DASH（有 `#EXT-X-ENDLIST`，长度有限），按普通视频处理，有百分比。yt-dlp 对点播 m3u8 也会打印 `Live HLS streams are not supported by the native downloader` 这条 WARNING，App 过滤掉，不显示给用户，免得用户照它的建议加 `--hls-use-mpegts`。
- 删除历史：默认只删记录，另有两个连文件一起删的选项（2026-12-25 改，见 design §7）。
- 只有合一格式的链接（2026-12-25）：合一格式列进视频流，标「自带音轨」。
- 视频预设的任务选「只要音频」（2026-12-25）：存到音乐目录，反过来存到视频目录。
- 伪装分片（`docs/spikes/disguised-hls.md`）：不另写下载引擎，按 yt-dlp 原生下载器、FixupM3u8 和下载后检查修复来做。不做 `--probe` 诊断模式。
