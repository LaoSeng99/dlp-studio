import { defaultOptions, SCENES } from '../core/args/presets';
import type { SceneId } from '../core/args/types';
import { planStages } from '../core/stage';
import { createTask, type Task } from '../core/task';
import { streamsFromFormats } from '../core/formats';
import { FORMATS } from '../platform/fake/fixtures';
import type { ChannelRun } from '../core/listSync';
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
      error: { code: 'login', message: '需要登录才能观看，v1 暂不支持 cookies' },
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
    list('l-3f2a9c1e-0000', '动画短片', 'video-best', 'C:\\Users\\fake\\Videos\\动画短片', yesterday),
    list('l-77b0d2aa-0000', '车机歌单', 'music-compat', 'C:\\Users\\fake\\Music\\车机', yesterday),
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
      c3: { ...RUN, phase: 'error', error: '频道不存在或已被删除，其他频道不受影响' },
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
    myPresets: [{ id: 'my1', name: '我的 · 车机加字幕', builtin: false, base: 'video-compat', opts }],
    settings: { ...store.app.getState().settings, queuePresetId: 'my1' },
  });
}

const SEEDS: Record<string, (store: AppStore) => void> = {
  queue: seedQueue,
  'picker-rec': (s) => seedPicker(s, false),
  'picker-diy': (s) => seedPicker(s, true),
  'pick-first': seedPickFirst,
  lists: (s) => seedLists(s, false),
  'lists-sync': (s) => seedLists(s, true),
  presets: seedPresets,
};

export function seed(store: AppStore, scenario: string | null): void {
  if (scenario) SEEDS[scenario]?.(store);
}
