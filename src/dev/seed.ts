import { defaultOptions, SCENES } from '../core/args/presets';
import type { SceneId } from '../core/args/types';
import { planStages } from '../core/stage';
import { createTask, type Task } from '../core/task';
import { streamsFromFormats } from '../core/formats';
import { FORMATS } from '../platform/fake/fixtures';
import type { ChannelRun } from '../core/listSync';
import type { Platform } from '../platform/types';
import { currentLang } from '../i18n';
import { type Msg, msg } from '../shared/msg';
import type { AppStore } from '../store';
import { channelProgressId } from '../store/slices/lists';

/** The mock's scene(): a gradient, a sun and two hills. No real artwork. */
const GRADS = [['#ff9a6b', '#ffd36b'], ['#7b8cff', '#c48bff'], ['#3fc5a0', '#9be27a'], ['#ff7aa8', '#ffb36b'], ['#5ab0ff', '#7be0e0'], ['#b48cff', '#ff8fb1']];
function scene(g: number): string {
  const [a, b] = GRADS[g % GRADS.length];
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="160" height="90" fill="url(#g)"/>` +
    `<circle cx="${30 + ((g * 37) % 100)}" cy="30" r="13" fill="#fff" opacity=".55"/>` +
    `<path d="M0 60 Q40 38 80 56 T160 48 V90 H0Z" fill="#000" opacity=".16"/><path d="M0 72 Q50 56 100 70 T160 66 V90 H0Z" fill="#000" opacity=".3"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const MB = 1024 ** 2;

/** What a user of that language would have typed. */
const typed = (zh: string, en: string) => (currentLang() === 'en' ? en : zh);

function task(id: string, base: SceneId, o: Partial<Task>): Task {
  const t = createTask({
    id,
    url: `https://example.com/watch?v=${id}`,
    presetId: base,
    kind: base.startsWith('music') ? 'music' : 'video',
    pickFirst: false,
    prefetch: true,
    plan: planStages(SCENES[base].args),
    now: 0,
  });
  return { ...t, ...o, meta: { ...t.meta, ...o.meta } };
}

const ok = (title: string, durationSec: number, sizeMb: number, g: number, approx = false) =>
  ({ state: 'ok', title, durationSec, sizeBytes: sizeMb * MB, sizeApprox: approx, thumbnail: scene(g) }) as const;

/** `?scenario=queue`: the store arranged like the mock's queue, for side-by-side screenshots only. */
function seedQueue(store: AppStore) {
  const tasks = [
    task('sintel', 'video-best', { status: 'running', stage: { kind: 'download', stream: 'video' }, meta: ok('Sintel', 888, 486, 1) }),
    task('tos', 'video-compat', { status: 'running', stage: { kind: 'download', stream: 'audio' }, meta: ok('Tears of Steel', 734, 9.4, 4) }),
    task('ed', 'video-best', { meta: ok('Elephants Dream', 654, 301, 5, true) }),
    task('bbb', 'video-best', {}),
    task('spring', 'music-compat', { status: 'done', meta: ok('Spring', 464, 7.2, 2), files: ['C:\\Users\\fake\\Music\\Spring.m4a'] }),
    task('members-only', 'video-best', {
      status: 'failed',
      stage: { kind: 'starting' },
      meta: { state: 'failed' },
      error: { code: 'login', message: msg('error.login') },
    }),
  ];
  store.app.setState({
    tasks: Object.fromEntries(tasks.map((t) => [t.id, t])),
    order: tasks.map((t) => t.id),
    counters: { running: 2, prefetching: 0, live: 0 },
  });
  store.progress.store.setState({
    byId: {
      sintel: { percent: 42, downloaded: null, total: null, speed: 3.1 * MB, eta: 65 },
      tos: { percent: 78, downloaded: null, total: null, speed: 1.8 * MB, eta: 3 },
    },
  });
}

const streams = streamsFromFormats(FORMATS);

/** The mock's queue with the picker open on the queued card. It is set directly: seeded tasks are not in the pool. */
function seedPicker(store: AppStore, diy: boolean) {
  seedQueue(store);
  const { tasks } = store.app.getState();
  const choice = diy ? ({ video: '399', audio: '251', container: 'mp4', audioOut: 'keep', rec: -1, label: '1080p AV1' } as const) : null;
  store.app.setState({ tasks: { ...tasks, ed: { ...tasks.ed, streams, choice } }, picker: { taskId: 'ed' } });
}

/** round3 F2: the link names a playlist too. */
function seedPickerList(store: AppStore, loading: boolean) {
  seedPicker(store, false);
  store.app.setState({ playlists: { ed: loading ? { state: 'loading' } : { state: 'ok', name: 'Open Movie Projects', count: 24, url: 'https://example.com/playlist?list=PLopen' } } });
}

function seedPickFirst(store: AppStore) {
  seedQueue(store);
  const { tasks, order } = store.app.getState();
  const wait = (id: string, title: string, sec: number, g: number) =>
    task(id, 'video-best', { status: 'awaiting-format', pickFirst: true, streams, meta: ok(title, sec, 210, g, true) });
  const more = [wait('cosmos', 'Cosmos Laundromat', 730, 4), wait('caminandes', 'Caminandes 3: Llamigos', 150, 5), wait('glass', 'Glass Half', 193, 0)];
  store.app.setState({
    settings: { ...store.app.getState().settings, pickFirst: true },
    tasks: { ...tasks, ed: { ...tasks.ed, streams }, ...Object.fromEntries(more.map((t) => [t.id, t])) },
    order: [...order.slice(0, 2), ...more.map((t) => t.id), ...order.slice(2)],
  });
}

/** Three failed cards: two can run again, the refused one needs a new link. */
function seedFailed(store: AppStore) {
  seedQueue(store);
  const { tasks } = store.app.getState();
  const failed = (id: string, title: string, g: number, error: Task['error']) =>
    task(id, 'video-best', { status: 'failed', stage: { kind: 'starting' }, meta: ok(title, 600, 210, g, true), error });
  const more = [
    tasks['members-only'],
    failed('charge', 'Charge', 3, { code: 'network', message: msg('error.network') }),
    failed('glass', 'Glass Half', 0, { code: 'denied', message: msg('error.denied', { status: '403' }) }),
  ];
  store.app.setState({ tasks: { spring: tasks.spring, ...Object.fromEntries(more.map((t) => [t.id, t])) }, order: ['spring', ...more.map((t) => t.id)], counters: { running: 0, prefetching: 0, live: 0 } });
}

/** The queue with the exit window open; `saving` after "Save recording and quit". */
function seedExit(store: AppStore, o: { live?: boolean; saving?: boolean } = {}) {
  seedQueue(store);
  const { tasks, order } = store.app.getState();
  const premiere = task('livestream', 'video-best', { status: 'running', plan: { nodes: ['start', 'av', 'pp', 'done'], ppLabel: '' }, stage: { kind: 'download', stream: 'av' }, meta: { state: 'ok', title: 'Premiere: Charge (CC-BY)', thumbnail: scene(3), isLive: true } });
  if (o.live) store.app.setState({ tasks: { ...tasks, livestream: premiere }, order: [...order, 'livestream'] });
  const { byId } = store.progress.store.getState();
  store.progress.store.setState({ byId: { ...byId, livestream: { percent: null, downloaded: 58 * MB, total: null, speed: null, eta: null, elapsed: 754 } } });
  store.app.setState({ exiting: o.saving ? 'saving' : 'ask' });
}

const RUN: ChannelRun = {
  phase: 'done', mode: 'sync', redownload: false, i: 0, n: 0, every: false, current: null, error: null, result: { added: 0, skipped: 0, failed: 0, live: 0 },
};

/** The mock's two lists; with `sync`, as in lists-sync.png. */
function seedLists(store: AppStore, sync: boolean) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const yesterday = midnight - 2.5 * 3_600_000;
  const daysAgo = midnight - 2.2 * 86_400_000;
  const list = (id: string, name: string, presetId: SceneId, outputDir: string, lastSyncedAt: number) =>
    ({ id, name, presetId, outputDir, createdAt: 0, redownloadNext: false, lastSyncedAt });
  const channel = (id: string, listId: string, position: number, name: string, url: string, total: number, recorded: number, g: number, lastSyncedAt: number) =>
    ({ id, listId, position, name, url, total, recorded, fresh: total - recorded, lastSyncedAt, banner: scene(g), avatar: scene(g) });
  const lists = [
    list('l-3f2a9c1e-0000', typed('动画短片', 'Short films'), 'video-best', `C:\\Users\\fake\\Videos\\${typed('动画短片', 'Short films')}`, yesterday),
    list('l-77b0d2aa-0000', typed('车机歌单', 'Car music'), 'music-compat', `C:\\Users\\fake\\Music\\${typed('车机', 'Car')}`, yesterday),
  ];
  const [a, b] = lists.map((l) => l.id);
  const channels = [
    channel('c1', a, 0, 'Open Movie Studio', 'https://example.com/@open-movie-studio', 86, 80, 1, yesterday),
    channel('c2', a, 1, 'Short Film Commons', 'https://example.com/@short-film-commons', 132, 132, 4, yesterday),
    channel('c3', a, 2, 'Archive Reels', 'https://example.com/@removed-channel', 12, 12, 6, daysAgo),
    channel('c4', b, 0, 'CC Music Collective', 'https://example.com/@cc-music', 40, 37, 2, yesterday),
    channel('c5', b, 1, 'Lo-fi Commons', 'https://example.com/playlist?list=lofi', 20, 20, 5, yesterday),
  ];
  store.app.setState({
    lists: Object.fromEntries(lists.map((l) => [l.id, l])),
    listOrder: [a, b],
    currentListId: a,
    channels: Object.fromEntries(channels.map((c) => [c.id, c])),
    channelIds: { [a]: ['c1', 'c2', 'c3'], [b]: ['c4', 'c5'] },
    runs: !sync ? {} : {
      c1: { ...RUN, phase: 'dl', i: 2, n: 6, current: 'Glass Half' },
      c2: { ...RUN, result: { added: 2, skipped: 130, failed: 1, live: 0 } },
      c3: { ...RUN, phase: 'error', error: msg('error.channelGone') },
      c4: { ...RUN, phase: 'wait' },
      c5: { ...RUN, phase: 'list' },
    },
  });
  if (sync) store.progress.store.setState({ byId: { [channelProgressId('c1')]: { percent: 45, downloaded: null, total: null, speed: null, eta: null } } });
}

/** The mock's own preset, open in the editor. */
function seedPresets(store: AppStore) {
  const opts = { ...defaultOptions(), embedMetadata: true, embedThumbnail: true, embedChapters: true, embedSubs: true, concurrentFragments: 4, outputTemplate: '%(uploader)s/%(title)s.%(ext)s', trimTitle: true };
  store.app.setState({
    myPresets: [{ id: 'my1', name: typed('我的 · 车机加字幕', 'My · Car subtitles'), builtin: false, base: 'video-compat', opts }],
    settings: { ...store.app.getState().settings, queuePresetId: 'my1' },
  });
}

/** The mock's HIST, on the days before the page's clock. */
async function seedHistory(store: AppStore, platform: Platform) {
  seedLists(store, false);
  const midnight = new Date().setHours(0, 0, 0, 0);
  const at = (days: number, h: number, m: number) => midnight - days * 86_400_000 + (h * 60 + m) * 60_000;
  const [a, b] = ['l-3f2a9c1e-0000', 'l-77b0d2aa-0000'];
  const rows: [title: string | null, up: string, preset: SceneId, mb: number | null, list: string | null, finishedAt: number, g: number, error?: Msg][] = [
    ['Sintel', 'Open Movie Studio', 'video-best', 486, null, at(0, 12, 1), 1],
    ['Spring', 'CC Music Collective', 'music-compat', 7.2, b, at(0, 11, 40), 2],
    [null, '', 'video-best', null, null, at(0, 11, 2), 0, msg('error.login')],
    ['Cosmos Laundromat', 'Open Movie Studio', 'video-best', 512, a, at(0, 9, 15), 3],
    ['Caminandes 3: Llamigos', 'Open Movie Studio', 'video-best', 88, a, at(1, 21, 34), 4],
    ['Glass Half', 'Short Film Commons', 'video-best', 104, a, at(1, 21, 32), 5],
    ['Charge', 'Short Film Commons', 'video-best', 131, a, at(1, 21, 31), 0, typed('视频已不可用，archive 没有记录它，下次同步会再试', 'The video is no longer available')],
    ['Tears of Steel', 'Open Movie Studio', 'video-compat', 9.4, null, at(1, 18, 20), 6],
    ['Big Buck Bunny', 'Open Movie Studio', 'video-compat', 263, null, at(22, 20, 0), 0],
    ['Wing It!', 'Short Film Commons', 'video-best', 142, a, at(22, 19, 0), 2],
    ['Elephants Dream', 'Open Movie Studio', 'music-best', 9.9, null, at(23, 20, 0), 5],
    ['Agent 327: Operation Barbershop', 'Open Movie Studio', 'video-best', 301, null, at(24, 20, 0), 1],
  ];
  for (const [i, [title, uploader, presetId, mb, listId, finishedAt, g, error]] of rows.entries()) {
    await platform.db.history.insert({
      kind: presetId.startsWith('music') ? 'music' : 'video', status: error ? 'failed' : 'done', url: `https://example.com/watch?v=${title ? `h${i}` : 'members-only'}`, urlKey: null, host: 'example.com',
      title, uploader: uploader || null, thumbnail: error ? null : scene(g), extractor: 'FakeSite', videoId: `h${i}`, filePath: error ? null : `C:\\Users\\fake\\Videos\\${title}.mkv`,
      sizeBytes: mb === null ? null : mb * MB, presetId, listId, argsJson: '[]', jobJson: null, error: error ?? null, startedAt: null, finishedAt,
    });
  }
  await store.app.getState().openHistory();
}

const SEEDS: Record<string, (store: AppStore, platform: Platform) => void> = {
  queue: seedQueue,
  'picker-rec': (s) => seedPicker(s, false),
  'picker-diy': (s) => seedPicker(s, true),
  'picker-list': (s) => seedPickerList(s, false),
  'picker-list-loading': (s) => seedPickerList(s, true),
  'pick-first': seedPickFirst,
  'queue-failed': seedFailed,
  exit: (s) => seedExit(s),
  'exit-live': (s) => seedExit(s, { live: true }),
  'exit-saving': (s) => seedExit(s, { live: true, saving: true }),
  lists: (s) => seedLists(s, false),
  'lists-sync': (s) => seedLists(s, true),
  presets: seedPresets,
  history: (s, p) => void seedHistory(s, p),
};

export function seed(store: AppStore, scenario: string | null, platform: Platform): void {
  if (scenario) SEEDS[scenario]?.(store, platform);
}
