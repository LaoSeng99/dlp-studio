import type { Dep, DepEvent, DepStatus, Release, RunEvent, Tool } from '../shared/events';
import type { AppPaths } from '../shared/paths';
import type { Repos } from './sql/repos';

export type { ListItemRow, ListRow, Repos, SettingsRepo } from './sql/repos';

export interface Platform {
  kind: 'tauri' | 'fake';
  paths(): Promise<AppPaths>;
  /** The OS Videos and Music folders, used as default output folders. */
  userDirs(): Promise<{ videoDir: string; musicDir: string }>;
  runner: RunnerApi;
  deps: DepsApi;
  app: AppApi;
  /** Opens the database on first use, which also runs pending migrations. */
  db: Repos;
  win: WindowApi;
  dialog: DialogApi;
  files: FilesApi;
  archive: ArchiveApi;
  shell: ShellApi;
  notify: NotifyApi;
}

export interface ShellApi {
  /** Opens the file with its default app. */
  openPath(path: string): Promise<void>;
  /** Opens Explorer on the file's folder with the file selected. */
  revealInFolder(path: string): Promise<void>;
  /** Moves a file to the Recycle Bin. False when it was already gone; rejects when it is still there afterwards. */
  trash(path: string): Promise<boolean>;
}

export interface NotifyApi {
  notify(title: string, body: string): Promise<void>;
}

export interface FilesApi {
  /** Moves `<target>.dlp-repair.tmp` over `target`; Rust refuses any other pair. */
  replace(tmp: string, target: string): Promise<void>;
  /** Deletes a finished file with gaps so a rerun rebuilds it from the fragments kept in `temp`; Rust refuses when none are left. */
  discardGapOutput(file: string, temp: string): Promise<void>;
  /** Creates a task's `-P temp:` folder and hides its `.dlp-studio` parent. */
  prepareTemp(dir: string): Promise<void>;
  /** Deletes a task's temp folder and everything yt-dlp left in it. */
  removeTemp(dir: string): Promise<void>;
  /** In bytes; null when there is no such file. */
  size(path: string): Promise<number | null>;
}

/** A list's --download-archive file, <extractor> <id> per line. yt-dlp owns it; the app touches it only while the list is not syncing. */
export interface ArchiveApi {
  /** Empty for a list that has never synced. */
  read(listId: string): Promise<string[]>;
  add(listId: string, lines: string[]): Promise<void>;
  removeLines(listId: string, lines: string[]): Promise<void>;
  remove(listId: string): Promise<void>;
}

export interface DialogApi {
  /** Resolves null when the user cancels. */
  pickFolder(initial?: string): Promise<string | null>;
}

export type Theme = 'light' | 'dark';

export interface WindowApi {
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  show(): Promise<void>;
  /** Restores a minimized window and brings it to the front. */
  focus(): Promise<void>;
  /** Closes without raising close-requested again. */
  destroy(): Promise<void>;
  theme(): Promise<Theme>;
  /** The system's display language as a BCP 47 tag, such as `zh-CN`. */
  language(): string;
  /** Returns an unsubscribe function. */
  onThemeChange(h: (t: Theme) => void): () => void;
  /** Alt+F4, the taskbar and the like. The window stays open; `h` must destroy it. Returns an unsubscribe function. */
  onCloseRequested(h: () => void): () => void;
}

/** Rejections carry a string, as Tauri's invoke does. */
export interface RunnerApi {
  /** Resolves once the process is spawned; output and the exit arrive through onEvent. */
  run(id: string, args: string[], onEvent: (ev: RunEvent) => void, tool?: Tool): Promise<void>;
  cancel(id: string): Promise<boolean>;
  /** Live stop-and-save: Ctrl+C so yt-dlp finishes the file; the exit still arrives through onEvent. False if no such job. */
  stop(id: string): Promise<boolean>;
  cancelAll(): Promise<number>;
}

/** This app itself. It only says when a new version is out; the user installs it. */
export interface AppApi {
  version(): Promise<string>;
  /** The tag of the latest release; null when there is none. */
  latest(): Promise<string | null>;
  /** Opens the page of the latest release in the browser. */
  openReleases(): Promise<void>;
}

export interface DepsApi {
  status(): Promise<DepStatus[]>;
  install(dep: Dep, onEvent: (ev: DepEvent) => void): Promise<Release>;
  latest(dep: Dep): Promise<Release>;
}
