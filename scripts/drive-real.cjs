// Drives the real `npm run tauri dev` window over CDP. See docs/dev-setup.md "真实 App 端到端".
const { chromium } = require('@playwright/test');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = path.join(__dirname, '..', 'e2e', 'visual', 'out', 'real');
/** Another tool's browser may already hold 9222. */
const CDP_PORT = process.env.CDP_PORT || '9222';
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const appState = (page, fn) => page.evaluate(`(${fn})(window.__dlp.store.app.getState())`);

async function connect() {
  for (let i = 0; i < 300; i++) {
    try {
      const b = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
      for (let j = 0; j < 60; j++) {
        const page = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('http://localhost:1420'));
        if (page) {
          await page.waitForFunction(() => window.__dlp && window.__dlp.store.app.getState().boot !== 'booting', null, { timeout: 60000 });
          return page;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`no webview on :${CDP_PORT}; start tauri dev with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS`);
}

async function setup(page) {
  await page.waitForSelector('[data-dep]', { timeout: 60000 });
  await shot(page, 'setup-start');
  let last = '';
  let mid = false;
  while (Date.now() - t0 < 15 * 60000) {
    const tiles = await page.$$eval('[data-dep]', (els) =>
      els.map((e) => `${e.dataset.dep}=${e.dataset.state}:${e.innerText.replace(/\s+/g, ' ').slice(0, 60)}`),
    );
    const states = tiles.map((t) => t.split(':')[0]).join(' ');
    if (states !== last) { log(tiles.join(' | ')); last = states; }
    if (!mid && tiles.filter((t) => /=(downloading|extracting)/.test(t)).length >= 2) {
      await shot(page, 'setup-mid');
      mid = true;
    }
    if (tiles.every((t) => /=(done|error)/.test(t))) break;
    await page.waitForTimeout(200);
  }
  await shot(page, 'setup-end');
  const btn = page.getByRole('button', { name: '开始使用' });
  log('开始使用 enabled:', await btn.isEnabled());
  if (await btn.isEnabled()) {
    await btn.click();
    await page.waitForTimeout(800);
    await shot(page, 'setup-after');
  }
}

async function update(page) {
  await page.getByRole('button', { name: '组件' }).click();
  await page.waitForTimeout(1200);
  log('scrolled ancestors:', await page.$eval('[data-anchor="deps"]', (el) => {
    const r = [];
    for (let p = el.parentElement; p; p = p.parentElement) if (p.scrollTop > 0) r.push(`${p.className}=${p.scrollTop}`);
    return r.join(', ');
  }));
  log('nav dot:', await page.getByRole('img', { name: '有新版本' }).count());
  await shot(page, 'update-before');

  const up = page.getByRole('button', { name: /^更新到/ });
  if (!(await up.count())) {
    await page.getByRole('button', { name: '检查更新' }).first().click();
    await page.waitForFunction(() => !['unknown', 'checking'].includes(window.__dlp.store.app.getState().updateState), null, { timeout: 30000 });
  }
  const found = await appState(page, (s) => s.updateState);
  if (found !== 'available') { log('no update available:', found); return; }
  log('button:', await up.innerText());
  await up.click();

  let seen = '';
  let started = false;
  const deadline = Date.now() + 10 * 60000;
  while (Date.now() < deadline) {
    const s = await appState(page, (s) => s.updateState);
    if (s !== seen) { log('updateState:', s); seen = s; }
    if (s === 'blocked' || s === 'updating') started = true;
    if (started && (s === 'latest' || s === 'available')) break;
    await page.waitForTimeout(250);
  }
  log('result:', await appState(page, (s) => JSON.stringify(s.deps['yt-dlp'].tile)));
  log('nav dot:', await page.getByRole('img', { name: '有新版本' }).count());
  await shot(page, 'update-after');
}

function pickInDialog(dir) {
  execFileSync('pwsh', ['-NoProfile', '-File', path.join(__dirname, 'pick-folder.ps1'), '-Target', dir], { stdio: 'inherit' });
}

async function chooseVideoDir(page, dir) {
  await page.getByRole('button', { name: '更改' }).first().click();
  pickInDialog(dir);
  await page.waitForFunction((d) => window.__dlp.store.app.getState().settings.videoDir === d, dir, { timeout: 10000 });
  log('videoDir =', dir);
}

async function pick(page) {
  if (!(await page.getByRole('button', { name: '更改' }).count())) await page.getByRole('button', { name: '设置' }).click();
  const original = await appState(page, (s) => s.settings.videoDir);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-pick-'));
  try {
    await chooseVideoDir(page, tmp);
    await shot(page, 'pick');
  } finally {
    await chooseVideoDir(page, original);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const pwsh = (cmd) => execFileSync('pwsh', ['-NoProfile', '-Command', cmd], { encoding: 'utf8' });

/** A clip ffmpeg makes from its test pattern, so no third-party content is involved (ADR-0004). */
function makeClip(dir) {
  const ffmpeg = path.join(process.env.LOCALAPPDATA, 'dlp-studio', 'bin', 'ffmpeg', 'ffmpeg.exe');
  const file = path.join(dir, 'test-pattern.mp4');
  execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=20', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20',
    '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', file]);
  return file;
}

function serve(file) {
  const http = require('http');
  const server = http.createServer((req, res) => {
    if (req.url !== '/test-pattern.mp4') return res.writeHead(404).end();
    const { size } = fs.statSync(file);
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': size, 'Accept-Ranges': 'none' });
    // ~1.3 MB/s, slow enough for the card to show percent and speed.
    const data = fs.readFileSync(file);
    let at = 0;
    const timer = setInterval(() => {
      if (at >= data.length || res.destroyed) { clearInterval(timer); res.end(); return; }
      res.write(data.subarray(at, (at += 64 * 1024)));
    }, 50);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/** Real OS clipboard, real Ctrl+V on the real window. Restores the clipboard and videoDir afterwards. */
async function paste(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-paste-'));
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir);
  const server = await serve(makeClip(tmp));
  const url = `http://127.0.0.1:${server.address().port}/test-pattern.mp4`;
  const clip = pwsh('Get-Clipboard -Raw');
  let midShot = false;
  const original = await appState(page, (s) => ({ videoDir: s.settings.videoDir, queuePresetId: s.settings.queuePresetId }));
  try {
    await page.evaluate((d) => window.__dlp.store.app.getState().updateSettings({ videoDir: d, queuePresetId: 'video-compat' }), outDir);
    await page.evaluate(() => {
      const st = window.__dlp.store.app.getState();
      st.clearFinished();
      st.setView('queue');
    });
    pwsh(`Set-Clipboard -Value '${url}'`);
    await page.locator('body').click({ position: { x: 600, y: 450 } });
    await page.keyboard.press('Control+V');
    log('pasted', url);

    let seen = '';
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      const s = await appState(page, (s) => {
        const t = Object.values(s.tasks)[0];
        return t ? JSON.stringify({ status: t.status, stage: t.stage, meta: t.meta.state, title: t.meta.title, files: t.files, error: t.error }) : 'none';
      });
      if (s !== seen) { log(s); seen = s; }
      if (s.includes('"status":"awaiting-name"')) await page.getByRole('button', { name: '用默认名', exact: true }).click();
      const pct = await page.evaluate(() => Object.values(window.__dlp.store.progress.store.getState().byId)[0]?.percent ?? null);
      if (pct !== null && pct > 30 && pct < 90 && !midShot) {
        midShot = true;
        log('percent', pct);
        await shot(page, 'paste-running');
      }
      if (/"status":"(done|failed)"/.test(s)) break;
      await page.waitForTimeout(100);
    }
    await shot(page, 'paste-end');
    log('segments:', await appState(page, (s) => JSON.stringify(Object.values(s.tasks)[0]?.segments?.flatMap((x) => x.args))));
    log('out dir:', fs.readdirSync(outDir).join(', ') || '(empty)');
  } finally {
    await page.evaluate((d) => window.__dlp.store.app.getState().updateSettings(d), original);
    pwsh(clip ? `Set-Clipboard -Value @'\n${clip.replace(/\r?\n$/, '')}\n'@` : 'Set-Clipboard -Value $null');
    server.close();
    log('restored videoDir and clipboard; tmp left at', tmp);
  }
}

const FFMPEG = path.join(process.env.LOCALAPPDATA, 'dlp-studio', 'bin', 'ffmpeg', 'ffmpeg.exe');
const FFPROBE = path.join(path.dirname(FFMPEG), 'ffprobe.exe');
const probe = (file) => JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration,format_name', '-of', 'json', file], { encoding: 'utf8' })).format;

/** A VOD HLS from ffmpeg's test sources; `src` picks the pattern so two clips differ. */
function makeHls(dir, src, sec, segSec = 4) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `${src}=size=640x360:rate=25:duration=${sec}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-g', '50', '-c:a', 'aac', '-shortest',
    '-f', 'hls', '-hls_time', String(segSec), '-hls_playlist_type', 'vod', '-hls_segment_filename', path.join(dir, 'seg%03d.ts'), path.join(dir, 'master.m3u8')]);
}

/** disguised-hls.md: every segment gets a PNG in front and an image-CDN style name. */
function disguise(dir) {
  const png = path.join(dir, 'x.png');
  execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=8x8', '-frames:v', '1', png]);
  const head = fs.readFileSync(png);
  let list = fs.readFileSync(path.join(dir, 'master.m3u8'), 'utf8');
  for (const seg of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const name = seg.replace('.ts', '~tplv-origin.image');
    fs.writeFileSync(path.join(dir, name), Buffer.concat([head, fs.readFileSync(path.join(dir, seg))]));
    list = list.replace(seg, `${name}?x-expires=1&x-signature=abc`);
  }
  fs.writeFileSync(path.join(dir, 'master.m3u8'), list);
}

/** Static files, plus the scenario rules: /gap/seg001 is gone, /token/master.m3u8 wants t=new, `missing` paths 404. Every path is logged in `hits`. */
function serveHls(root, missing = new Set(), hits = []) {
  const http = require('http');
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    hits.push(u.pathname);
    if (u.pathname === '/gap/seg001.ts' || missing.has(u.pathname)) return res.writeHead(404).end();
    // Only the playlist is signed here; a real CDN's new playlist would carry new segment tokens too.
    if (u.pathname === '/token/master.m3u8' && u.searchParams.get('t') !== 'new') return res.writeHead(403).end();
    const file = path.join(root, decodeURIComponent(u.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    const type = file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/** Local direct-link scenarios through the real window: names, a 404 segment, disguised segments, a 403 token, live stop. */
async function m3u8(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-m3u8-'));
  const www = path.join(tmp, 'www');
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  log('generating clips in', tmp);
  makeHls(path.join(www, 'a'), 'testsrc2', 12);
  makeHls(path.join(www, 'b'), 'smptebars', 8);
  makeHls(path.join(www, 'named'), 'testsrc', 8);
  makeHls(path.join(www, 'gap'), 'testsrc2', 12);
  makeHls(path.join(www, 'disguised'), 'testsrc2', 12);
  disguise(path.join(www, 'disguised'));
  makeHls(path.join(www, 'token'), 'testsrc', 8);
  makeHls(path.join(www, 'gapfill'), 'testsrc2', 12, 2);
  makeHls(path.join(www, 'dup'), 'smptebars', 8);
  const liveDir = path.join(www, 'live');
  fs.mkdirSync(liveDir);
  const { spawn } = require('child_process');
  const liveGen = spawn(FFMPEG, ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-c:v', 'libx264', '-preset', 'veryfast', '-g', '50', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '6', '-hls_flags', 'delete_segments',
    '-hls_segment_filename', path.join(liveDir, 'seg%05d.ts'), path.join(liveDir, 'master.m3u8')], { stdio: 'ignore' });
  const missing = new Set();
  const hits = [];
  const server = await serveHls(www, missing, hits);
  const base = `http://127.0.0.1:${server.address().port}`;

  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const add = async (url) => {
    await st((s, u) => s.addFromText(u), url);
    return st((s) => s.order[s.order.length - 1]);
  };
  const task = (id) => st((s, i) => s.tasks[i], id);
  const until = async (id, pred, ms = 120000) => {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const t = await task(id);
      const now = `${t?.status}/${t?.stage?.kind ?? '-'}`;
      if (now !== last) { log(`  ${id} ${now}`); last = now; }
      if (t && pred(t)) return t;
      await page.waitForTimeout(150);
    }
    throw new Error(`timeout waiting on ${id}: ${last}`);
  };
  const finished = (t) => t.status === 'done' || t.status === 'failed';
  const report = [];
  const note = (name, t, extra = {}) => {
    const file = t.files[t.files.length - 1];
    const p = file && fs.existsSync(file) ? probe(file) : null;
    const row = { name, status: t.status, error: t.error?.message ?? null, incomplete: t.incomplete, tools: t.toolRuns.map((r) => r.tool).join('+') || '-',
      file: file ? path.basename(file) : null, probe: p ? `${p.format_name} ${Number(p.duration).toFixed(2)}s` : null, ...extra };
    report.push(row);
    log('RESULT', JSON.stringify(row));
  };

  const only = process.argv[3]?.split(',');
  const want = (k) => !only || only.includes(k);
  const original = await st((s) => ({ videoDir: s.settings.videoDir, queuePresetId: s.settings.queuePresetId }));
  const autoSkip = await st((s) => s.settings.autoSkipFragments);
  const delays = await page.evaluate(() => [...window.__dlp.retryDelays.ms]);
  const nameDialog = page.getByRole('dialog', { name: '给这个文件起个名字' });
  const segsOf = (from) => hits.slice(from).filter((p) => p.endsWith('.ts')).map((p) => path.basename(p));
  const frags = () => fs.readdirSync(outDir).filter((f) => /\.part-Frag\d+$/.test(f));
  try {
    await st((s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-compat', autoSkipFragments: true }); }, outDir);
    await page.evaluate(() => { window.__dlp.retryDelays.ms = [1500, 1500, 1500]; });

    if (want('masters')) {
    log('1. two different master.m3u8, default names');
    const a = await add(`${base}/a/master.m3u8`);
    await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
    const b = await add(`${base}/b/master.m3u8`);
    await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
    note('a', await until(a, finished));
    note('b', await until(b, finished));
    await shot(page, 'm3u8-two-masters');

    }
    if (want('named')) {
    log('2. typed name');
    const n = await add(`${base}/named/master.m3u8`);
    const box = page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('textbox', { name: '文件名' });
    await box.fill('命名测试: 片头');
    await shot(page, 'm3u8-name-modal');
    await box.press('Enter');
    note('named', await until(n, finished));

    }
    if (want('gap')) {
    log('3. auto-skip off, segment 1 is 404: abort, resume x3, skip, check, accept the gap');
    await st((s) => s.updateSettings({ autoSkipFragments: false }));
    const g = await add(`${base}/gap/master.m3u8`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    await until(g, (t) => t.status === 'waiting-retry', 150000);
    await shot(page, 'm3u8-retry-wait');
    await until(g, (t) => t.status === 'awaiting-gap', 600000);
    await page.locator(`article[data-id="${g}"]`).getByRole('button', { name: '就这样，完成' }).click();
    const gt = await until(g, finished);
    note('gap', gt, { rounds: gt.autoRetry?.round, skipMode: gt.skipMode });
    await shot(page, 'm3u8-incomplete');
    await st((s) => s.updateSettings({ autoSkipFragments: true }));

    }
    if (want('gapfill')) {
    log('7. auto-skip on, seg002 and seg004 are 404: wait, refill after seg002 is back, still 1 missing, accept');
    missing.add('/gapfill/seg002.ts');
    missing.add('/gapfill/seg004.ts');
    const f = await add(`${base}/gapfill/master.m3u8`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    const f1 = await until(f, (t) => t.status === 'awaiting-gap' || finished(t), 120000);
    const card = page.locator(`article[data-id="${f}"]`);
    log('  first run:', JSON.stringify({ status: f1.status, skipped: f1.skippedFragments, totals: f1.fragmentTotals, gap: f1.gap, frags: frags().length }));
    await shot(page, 'm3u8-gap-wait');
    missing.delete('/gapfill/seg002.ts');
    const from = hits.length;
    await card.getByRole('button', { name: '重下缺的片段' }).click();
    const f2 = await until(f, (t) => (t.status === 'awaiting-gap' && t.gapRound === 1) || finished(t), 120000);
    const refetched = segsOf(from);
    log('  refill requested:', refetched.join(' '), '| now:', JSON.stringify({ status: f2.status, skipped: f2.skippedFragments, gapRound: f2.gapRound, frags: frags().length }));
    await shot(page, 'm3u8-gap-again');
    await card.getByRole('button', { name: '就这样，完成' }).click();
    const f3 = await until(f, finished);
    for (let i = 0; i < 20 && frags().length; i++) await page.waitForTimeout(250);
    note('gapfill', f3, { firstSkipped: f1.skippedFragments.join(','), refetched: refetched.join(' '), secondSkipped: f2.skippedFragments.join(','), fragsLeft: frags().length });
    missing.clear();

    }
    if (want('dup')) {
    log('8. the same source again: skip, then download again');
    const seenDialog = page.getByRole('dialog', { name: '这个视频下载过了' });
    const d1 = await add(`${base}/dup/master.m3u8?t=1`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    const first = await until(d1, finished);
    await page.waitForTimeout(500);
    const before = (await st((s) => s.order)).length;
    const d2 = await add(`${base}/dup/master.m3u8?t=2`);
    await seenDialog.waitFor({ timeout: 10000 });
    const seen = await task(d2);
    await shot(page, 'm3u8-dup-modal');
    await seenDialog.getByRole('button', { name: '跳过', exact: true }).click();
    await page.waitForTimeout(800);
    const afterSkip = { cards: (await st((s) => s.order)).length - before, ran: !!(await task(d2))?.segments };
    log('  after skip:', JSON.stringify(afterSkip));
    const d3 = await add(`${base}/dup/master.m3u8?t=3`);
    await seenDialog.getByRole('button', { name: '重新下载' }).click();
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    const again = await until(d3, finished);
    note('dup', again, { firstStatus: first.status, seenStatus: seen.status, seenFile: seen.seen?.past.filePath ? path.basename(seen.seen.past.filePath) : null,
      skipAddedCards: afterSkip.cards, skipRan: afterSkip.ran, forceOverwrites: again.segments.some((x) => x.args.includes('--force-overwrites')) });

    }
    if (want('disguised')) {
    log('4. disguised .image segments with a PNG head');
    const d = await add(`${base}/disguised/master.m3u8`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    note('disguised', await until(d, finished));

    }
    if (want('token')) {
    log('5. expired token: 403, then a new link');
    const k = await add(`${base}/token/master.m3u8?t=old`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    const kt = await until(k, finished);
    log('  token error:', kt.error?.code, kt.error?.message);
    await page.locator(`article[data-id="${k}"]`).getByRole('button', { name: '换新链接续传' }).click();
    const relink = page.getByRole('dialog', { name: '这个链接被拒绝了' });
    await relink.getByLabel('新链接').fill(`${base}/token/master.m3u8?t=new`);
    await relink.getByLabel('来源页').fill('https://player.example/');
    await shot(page, 'm3u8-relink');
    await relink.getByRole('button', { name: '续传' }).click();
    const kd = await until(k, (t) => t.status === 'done' || (t.status === 'failed' && t.url.endsWith('t=new')));
    note('token', kd, { firstError: kt.error?.code, args: kd.segments.flatMap((x) => x.args).filter((x) => x.startsWith('Referer')).join(' ') });

    }
    if (want('live')) {
    log('6. live: record, then stop and save');
    for (let i = 0; i < 40 && !fs.existsSync(path.join(liveDir, 'master.m3u8')); i++) await page.waitForTimeout(250);
    const l = await add(`${base}/live/master.m3u8`);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    await until(l, (t) => t.status === 'running' && t.meta.isLive && t.stage?.kind === 'download', 60000);
    log('  counters while live:', JSON.stringify(await st((s) => s.counters)));
    await page.waitForTimeout(8000);
    await shot(page, 'm3u8-live');
    await page.locator(`article[data-id="${l}"]`).getByRole('button', { name: '停止并保存' }).click();
    const lt = await until(l, finished, 60000);
    note('live', lt);
    await shot(page, 'm3u8-end');
    }
  } finally {
    liveGen.kill();
    server.close();
    await page.evaluate((d) => { window.__dlp.retryDelays.ms = d; }, delays);
    await st((s, d) => s.updateSettings({ ...d[0], autoSkipFragments: d[1] }), [original, autoSkip]);
    log('restored videoDir, auto-skip and retry delays; files left in', tmp);
  }
  const left = pwsh(`@(Get-Process yt-dlp, ffmpeg, ffprobe -ErrorAction SilentlyContinue | Where-Object Id -ne ${liveGen.pid} | ForEach-Object { $_.Name + ' ' + $_.Id }) -join ', '; exit 0`).trim();
  log('leftover processes:', left || '(none)');
  fs.writeFileSync(path.join(OUT, 'm3u8-report.json'), JSON.stringify({ outDir, report, leftover: left }, null, 2));
}

/** Step 7: a card's command sheet in WebView2; both copy buttons go through the OS clipboard and the copies run in PowerShell. */
async function cmd(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-cmd-'));
  const www = path.join(tmp, 'www');
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  makeHls(path.join(www, 'cmd'), 'testsrc2', 8);
  const server = await serveHls(www);
  const url = `http://127.0.0.1:${server.address().port}/cmd/master.m3u8?t=secret`;
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const clip = pwsh('Get-Clipboard -Raw');
  const original = await st((s) => ({ videoDir: s.settings.videoDir, queuePresetId: s.settings.queuePresetId }));
  const copyFrom = async (sheet, tool) => {
    pwsh('Set-Clipboard -Value x');
    await sheet.getByRole('button', { name: `复制 ${tool} 命令` }).click();
    await page.waitForTimeout(300);
    return pwsh('Get-Clipboard -Raw').replace(/\r?\n$/, '');
  };
  try {
    await st((s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-compat' }); }, outDir);
    await st((s, u) => s.addFromText(u), url);
    await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
    const id = await st((s) => s.order[s.order.length - 1]);
    for (let i = 0; i < 400; i++) {
      const status = await st((s, x) => s.tasks[x]?.status, id);
      if (status === 'done' || status === 'failed') break;
      await page.waitForTimeout(150);
    }
    const t = await st((s, x) => s.tasks[x], id);
    log('task', t.status, 'tools:', t.toolRuns.map((r) => r.tool).join('+') || '-');

    await page.locator(`article[data-id="${id}"]`).getByRole('button', { name: '命令' }).click();
    const sheet = page.getByRole('region', { name: '命令' });
    await sheet.waitFor();
    await page.waitForTimeout(500);
    await shot(page, 'cmd-task');
    const shown = await sheet.locator('b').allTextContents();
    log('blocks:', shown.join(', '), '| token visible:', await sheet.getByText('secret').count());

    const dl = await copyFrom(sheet, 'yt-dlp');
    log('copied yt-dlp:', dl.slice(0, 90), '…');
    // Async: the HLS server lives in this process, and a sync child would block it.
    const sim = await new Promise((resolve, reject) =>
      require('child_process').execFile('pwsh', ['-NoProfile', '-Command', `${dl} --simulate --print filename; exit $LASTEXITCODE`], { encoding: 'utf8' },
        (e, out, err) => (e ? reject(new Error(`${e.message}\n${err}`)) : resolve(out.trim()))));
    log('ran it with --simulate:', sim);
    if (t.toolRuns.some((r) => r.tool === 'ffprobe')) {
      const probeCopy = await copyFrom(sheet, 'ffprobe');
      log('copied ffprobe:', probeCopy);
      log('ran it:', pwsh(`${probeCopy}; exit $LASTEXITCODE`).replace(/\s+/g, ' ').trim());
    }
    await page.keyboard.press('Escape');

    await page.getByRole('main').getByRole('button', { name: '命令', exact: true }).first().click();
    await page.waitForTimeout(500);
    await shot(page, 'cmd-queue');
    await page.keyboard.press('Escape');
  } finally {
    await st((s, d) => s.updateSettings(d), original);
    pwsh(clip ? `Set-Clipboard -Value @'\n${clip.replace(/\r?\n$/, '')}\n'@` : 'Set-Clipboard -Value $null');
    server.close();
    log('restored videoDir and clipboard; files left in', tmp);
  }
}

/** Separate video and audio renditions, so the preset's bv+ba downloads two streams and merges them. */
function makeSplitHls(dir, sec) {
  fs.mkdirSync(dir, { recursive: true });
  execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=25:duration=${sec}`, '-f', 'lavfi', '-i', `sine=frequency=440:duration=${sec}`,
    '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'veryfast', '-g', '25', '-c:a', 'aac', '-shortest',
    '-f', 'hls', '-hls_time', '1', '-hls_playlist_type', 'vod', '-master_pl_name', 'master.m3u8',
    '-var_stream_map', 'v:0,agroup:aud a:0,agroup:aud,default:yes', '-hls_segment_filename', path.join(dir, 's%v_%03d.ts'), path.join(dir, 's%v.m3u8')]);
}

/** Static HLS where every segment waits `delay.ms`, so a download can be caught half way. Logs segment paths in `hits`. */
function serveSlowHls(root, delay, hits) {
  const http = require('http');
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const file = path.join(root, decodeURIComponent(u.pathname));
    if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    if (file.endsWith('.ts')) hits.push(u.pathname);
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': file.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp2t', 'Cache-Control': 'no-store' });
      fs.createReadStream(file).pipe(res);
    }, file.endsWith('.ts') ? delay.ms : 0);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/** Lists a folder with hidden entries marked, recursing into `.dlp-studio`. */
const listing = (dir) => pwsh(`Get-ChildItem -Force -Recurse -LiteralPath '${dir}' | ForEach-Object { $_.FullName.Substring(${dir.length + 1}) + $(if ($_.Attributes -band [IO.FileAttributes]::Hidden) { ' (hidden)' } else { '' }) }`).trim().split(/\r?\n/).filter(Boolean);

/** Step 8 and the queue across a reload: hidden temp folder, resume after reload, cancel cleanup, open, reveal, nav badge. */
async function persist(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-persist-'));
  const www = path.join(tmp, 'www');
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  makeSplitHls(path.join(www, 'split'), 30);
  makeHls(path.join(www, 'cancel'), 'smptebars', 20, 1);
  const delay = { ms: 250 };
  const hits = [];
  const server = await serveSlowHls(www, delay, hits);
  const base = `http://127.0.0.1:${server.address().port}`;
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const nameDialog = page.getByRole('dialog', { name: '给这个文件起个名字' });
  const byUrl = (u) => st((s, x) => Object.values(s.tasks).find((t) => t.url === x) ?? null, u);
  const until = async (u, pred, ms = 120000) => {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const t = await byUrl(u).catch(() => null);
      const now = `${t?.id}/${t?.status}/${t?.stage?.kind ?? '-'}`;
      if (now !== last) { log(`  ${now}`); last = now; }
      if (t && pred(t)) return t;
      await page.waitForTimeout(150);
    }
    throw new Error(`timeout on ${u}: ${last}`);
  };
  const badge = async () => {
    const b = page.locator('nav').getByLabel(/个任务进行中/);
    return (await b.count()) ? b.innerText() : '(none)';
  };
  const original = await st((s) => [s.settings.videoDir, s.settings.queuePresetId]);
  const report = {};
  try {
    // ffmpeg's master playlist has no CODECS, so video-compat's avc1 filter would find nothing.
    await st((s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-best' }); }, outDir);

    const want = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
    if (want('split')) {
    log('1. split streams: hidden temp while running, reload half way, resume');
    const url = `${base}/split/master.m3u8`;
    await st((s, u) => s.addFromText(u), url);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    await until(url, (t) => t.status === 'running' && t.stage?.kind === 'download');
    for (let i = 0; i < 100 && hits.filter((h) => h.includes('/split/')).length < 12; i++) await page.waitForTimeout(200);
    report.badgeWhileRunning = await badge();
    report.whileRunning = listing(outDir);
    log('  out dir while running:', report.whileRunning.join(' | '));
    await shot(page, 'persist-running');
    const before = hits.filter((h) => h.includes('/split/')).length;
    log('  segments fetched before reload:', before);
    await page.reload();
    await page.waitForFunction(() => window.__dlp?.store?.app.getState().boot === 'ready', null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    report.toastAfterReload = await st((s) => s.toast?.text ?? null);
    log('  toast after reload:', report.toastAfterReload);
    await shot(page, 'persist-restored');
    const from = hits.length;
    const done = await until(url, (t) => t.status === 'done' || t.status === 'failed', 180000);
    const after = hits.slice(from).filter((h) => h.includes('/split/'));
    const total = fs.readdirSync(path.join(www, 'split')).filter((f) => f.endsWith('.ts')).length;
    const file = done.files[done.files.length - 1];
    report.split = { status: done.status, error: done.error?.message ?? null, segmentsTotal: total, fetchedBeforeReload: before, fetchedAfterReload: after.length,
      file: file && path.basename(file), probe: file && fs.existsSync(file) ? probe(file) : null, streams: file ? pwsh(`& '${FFPROBE}' -v error -show_entries stream=codec_type -of csv=p=0 '${file}'`).trim().split(/\r?\n/).join(',') : null };
    log('RESULT split', JSON.stringify(report.split));
    for (let i = 0; i < 20 && listing(outDir).some((x) => x.startsWith('.dlp-studio')); i++) await page.waitForTimeout(250);
    report.afterDone = listing(outDir);
    log('  out dir after done:', report.afterDone.join(' | '));
    report.badgeAfterDone = await badge();

    log('2. open and reveal');
    const procsBefore = new Set(pwsh('(Get-Process | Where-Object MainWindowHandle -ne 0).Id -join ","').trim().split(','));
    const card = page.locator(`article[data-id="${done.id}"]`);
    await card.getByRole('button', { name: '打开' }).click();
    await card.getByRole('button', { name: '位置' }).click();
    await page.waitForTimeout(3000);
    report.openToast = await st((s) => s.toast?.text ?? null);
    const opened = pwsh('Get-Process | Where-Object MainWindowHandle -ne 0 | ForEach-Object { "$($_.Id)|$($_.ProcessName)|$($_.MainWindowTitle)" }').trim().split(/\r?\n/)
      .filter((l) => !procsBefore.has(l.split('|')[0]));
    report.newWindows = opened;
    log('  new windows:', opened.join(' ; ') || '(none)', '| toast:', report.openToast);
    const explorer = pwsh(`(New-Object -ComObject Shell.Application).Windows() | Where-Object { $_.LocationURL -and ([uri]$_.LocationURL).LocalPath -eq '${outDir}' } | ForEach-Object { $_.Quit(); 'closed explorer' }`).trim();
    log('  ', explorer || 'no explorer window on the out dir');
    for (const l of opened) {
      const [id, name] = l.split('|');
      if (name !== 'explorer') pwsh(`Stop-Process -Id ${id} -ErrorAction SilentlyContinue; exit 0`);
    }

    }
    if (want('cancel')) {
    log('3. cancel removes the temp folder');
    delay.ms = 1000;
    const curl = `${base}/cancel/master.m3u8`;
    await st((s, u) => s.addFromText(u), curl);
    await nameDialog.getByRole('button', { name: '用默认名', exact: true }).click();
    const c = await until(curl, (t) => t.status === 'running' && t.stage?.kind === 'download');
    await page.waitForTimeout(3000);
    report.cancelBefore = listing(outDir);
    report.badgeBeforeCancel = await badge();
    await st((s, id) => s.cancel(id), c.id);
    for (let i = 0; i < 40 && listing(outDir).some((x) => x.startsWith('.dlp-studio')); i++) await page.waitForTimeout(250);
    report.cancelAfter = listing(outDir);
    report.cancelToast = await st((s) => s.toast?.text ?? null);
    report.badgeAfterCancel = await badge();
    log('  toast:', report.cancelToast, '| badge before/after:', report.badgeBeforeCancel, report.badgeAfterCancel);
    log('  before cancel:', report.cancelBefore.join(' | '));
    log('  after cancel:', report.cancelAfter.join(' | '));
    }
  } finally {
    await st((s, d) => { s.clearFinished(); return s.updateSettings({ videoDir: d[0], queuePresetId: d[1] }); }, original);
    server.close();
    log('restored videoDir and preset; files left in', tmp);
  }
  fs.writeFileSync(path.join(OUT, 'persist-report.json'), JSON.stringify({ outDir, ...report }, null, 2));
}

const BIN = path.join(process.env.LOCALAPPDATA, 'dlp-studio', 'bin');
const tools = () => pwsh(`Get-Process yt-dlp,ffmpeg,deno -ErrorAction SilentlyContinue | Where-Object Path -like '${BIN}\\*' | ForEach-Object { "$($_.Id)|$($_.ProcessName)" }; exit 0`)
  .trim().split(/\r?\n/).filter(Boolean);
const appPid = () => Number(pwsh(`(Get-Process dlp-studio -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '*\\target\\debug\\*' -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1).Id`).trim()) || null;
const alive = (pid) => pwsh(`[bool](Get-Process -Id ${pid} -ErrorAction SilentlyContinue)`).trim() === 'True';

/** WM_SYSCOMMAND SC_CLOSE: what Alt+F4 and the taskbar's close send, so it bypasses the title bar button. */
function systemClose(pid, times) {
  pwsh(`Add-Type -Namespace W -Name U -MemberDefinition '[DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);'
$h = (Get-Process -Id ${pid}).MainWindowHandle
1..${times} | ForEach-Object { [W.U]::PostMessage($h, 0x0112, [IntPtr]0xF060, [IntPtr]::Zero) | Out-Null }`);
}

async function waitExit(pid, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (!alive(pid)) return Date.now() - start;
    await new Promise((r) => setTimeout(r, 200));
  }
  return null;
}

/** tauri dev exits with the app; a new one is started detached with CDP so it outlives this script. */
async function relaunch() {
  for (let i = 0; i < 100 && pwsh('[bool](Get-NetTCPConnection -LocalPort 1420 -State Listen -ErrorAction SilentlyContinue)').trim() === 'True'; i++) await new Promise((r) => setTimeout(r, 200));
  const out = fs.openSync(path.join(OUT, 'sysclose-dev.log'), 'a');
  const child = require('child_process').spawn('cmd.exe', ['/d', '/s', '/c', 'npm run tauri dev'], {
    cwd: path.join(__dirname, '..'), detached: true, windowsHide: true, stdio: ['ignore', out, out],
    env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}` },
  });
  child.unref();
  log('  relaunched tauri dev, pid', child.pid);
  const page = await connect();
  await page.waitForFunction(() => window.__dlp.store.app.getState().boot === 'ready', null, { timeout: 120000 });
  return page;
}

/** System close mid-download: no tool process left, the task resumes after a restart; then the title bar close still works. */
async function sysclose(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-sysclose-'));
  const www = path.join(tmp, 'www');
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir, { recursive: true });
  makeSplitHls(path.join(www, 'split'), 30);
  const hits = [];
  const server = await serveSlowHls(www, { ms: 250 }, hits);
  const url = `http://127.0.0.1:${server.address().port}/split/master.m3u8`;
  const st = (p, fn, arg) => p.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const task = (p) => st(p, (s, u) => Object.values(s.tasks).find((t) => t.url === u) ?? null, url);
  const original = await st(page, (s) => [s.settings.videoDir, s.settings.queuePresetId]);
  const report = { toolsBefore: tools() };
  try {
    await st(page, (s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-best' }); }, outDir);
    await st(page, (s, u) => s.addFromText(u), url);
    await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名' }).click();
    for (let i = 0; i < 600; i++) {
      const t = await task(page);
      if (t?.status === 'running' && t.stage?.kind === 'download' && hits.filter((h) => h.endsWith('.ts')).length >= 8) break;
      await page.waitForTimeout(200);
    }
    report.toolsRunning = tools();
    log('1. running, tools:', report.toolsRunning.join(' '));
    const pid = appPid();
    systemClose(pid, 2);
    await quit(page);
    report.exitMs = await waitExit(pid);
    report.toolsAfterClose = tools();
    report.outAfterClose = listing(outDir);
    report.fetchedBeforeClose = hits.filter((h) => h.endsWith('.ts')).length;
    log('  system close x2: exit in', report.exitMs, 'ms | tools left:', report.toolsAfterClose.join(' ') || '(none)');
    log('  out dir:', report.outAfterClose.join(' | '));

    log('2. restart, the task resumes');
    const from = hits.length;
    page = await relaunch();
    await page.waitForTimeout(1500);
    report.toastAfterRestart = await st(page, (s) => s.toast?.text ?? null);
    log('  toast:', report.toastAfterRestart);
    let t = null;
    for (let i = 0; i < 900 && !['done', 'failed'].includes(t?.status); i++) {
      t = await task(page);
      await page.waitForTimeout(200);
    }
    const file = t?.files?.[t.files.length - 1];
    report.resumed = { status: t?.status ?? null, error: t?.error?.message ?? null, fetchedAfterRestart: hits.slice(from).filter((h) => h.endsWith('.ts')).length,
      file: file && path.basename(file), probe: file && fs.existsSync(file) ? probe(file) : null };
    log('RESULT resumed', JSON.stringify(report.resumed));
    for (let i = 0; i < 20 && listing(outDir).some((x) => x.startsWith('.dlp-studio')); i++) await page.waitForTimeout(250);
    report.outAfterDone = listing(outDir);
  } finally {
    await st(page, (s, d) => { s.clearFinished(); return s.updateSettings({ videoDir: d[0], queuePresetId: d[1] }); }, original).catch((e) => log('restore failed:', e.message));
    server.close();
  }

  log('3. title bar close');
  const pid = appPid();
  await page.locator('button[title="关闭"]').click();
  report.titleBarExitMs = await waitExit(pid);
  log('  exit in', report.titleBarExitMs, 'ms');
  await relaunch();
  report.toolsEnd = tools();
  fs.writeFileSync(path.join(OUT, 'sysclose-report.json'), JSON.stringify({ outDir, ...report }, null, 2));
  log('report in sysclose-report.json; files left in', tmp);
}

// Big Buck Bunny, Blender Foundation, CC-BY (ADR-0004, docs/spikes/m0.md). Sintel (eRsGyueVLvQ) is CC-BY too, for a run without a history row.
const CC_URL = process.argv[4] || 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
const ccStep = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
const codecs = (file) => pwsh(`& '${FFPROBE}' -v error -show_entries stream=codec_type,codec_name -of csv=p=0 '${file}'`).trim().split(/\r?\n/).join(' ');

/** Stage 3 step 10 on a real platform: cancel during the merge, both presets end to end, close mid-download and resume. */
async function cc(page) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-cc-'));
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir);
  const st = (p, fn, arg) => p.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const latest = (p) => st(p, (s, u) => { const ts = Object.values(s.tasks).filter((t) => t.url === u); return ts[ts.length - 1] ?? null; }, CC_URL);
  const pct = (p, id) => p.evaluate((i) => window.__dlp.store.progress.store.getState().byId[i]?.percent ?? null, id);
  const watch = async (p, pred, ms) => {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const t = await latest(p);
      if (t?.status === 'awaiting-dup') await st(p, (s, id) => s.downloadAgain(id), t.id);
      const now = `${t?.status}/${t?.stage?.kind ?? '-'}/${t?.stage?.stream ?? t?.stage?.name ?? ''}`;
      if (now !== last) { log(`  ${now} ${(await pct(p, t?.id)) ?? ''}`); last = now; }
      if (t && (await pred(t))) return t;
      if (t && ['done', 'failed', 'cancelled'].includes(t.status)) return t;
      await p.waitForTimeout(100);
    }
    throw new Error(`timeout: ${last}`);
  };
  const add = async (p, preset) => {
    await st(p, (s, x) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: x[0], queuePresetId: x[1] }); }, [outDir, preset]);
    await st(p, (s, u) => s.addFromText(u), CC_URL);
  };
  const original = await st(page, (s) => [s.settings.videoDir, s.settings.queuePresetId]);
  const report = { toolsBefore: tools() };
  try {
    if (ccStep('A')) {
    log('A. video-compat, cancel during the merge');
    await add(page, 'video-compat');
    const a = await watch(page, (t) => t.stage?.kind === 'postprocess', 60 * 60000);
    report.toolsAtCancel = tools();
    await st(page, (s, id) => s.cancel(id), a.id);
    await page.waitForTimeout(3000);
    report.cancel = { stageAtCancel: a.stage, statusBefore: a.status, toolsAfter: tools(), outDir: listing(outDir) };
    log('  tools at cancel:', report.toolsAtCancel.join(' ') || '(none)', '| after:', report.cancel.toolsAfter.join(' ') || '(none)');
    log('  out dir:', report.cancel.outDir.join(' | ') || '(empty)');
    }

    if (ccStep('B')) {
    log('B. video-compat to the end');
    await add(page, 'video-compat');
    const b = await watch(page, () => false, 60 * 60000);
    const bf = b.files?.[b.files.length - 1];
    report.compat = { status: b.status, error: b.error?.message ?? null, file: bf && path.basename(bf), codecs: bf && codecs(bf), probe: bf && probe(bf) };
    log('RESULT compat', JSON.stringify(report.compat));
    }

    if (ccStep('C')) {
    log('C. video-best, system close at ~40%, restart, resume');
    await add(page, 'video-best');
    const c = await watch(page, async (t) => t.stage?.kind === 'download' && ((await pct(page, t.id)) ?? 0) >= 40, 60 * 60000);
    report.argsAtClose = await st(page, (s, id) => s.tasks[id]?.segments?.flatMap((x) => x.args).filter((a) => /overwrites|continue/.test(a)), c.id);
    report.pctAtClose = await pct(page, c.id);
    report.toolsBeforeClose = tools();
    const pid = appPid();
    systemClose(pid, 1);
    await quit(page);
    report.exitMs = await waitExit(pid);
    report.toolsAfterClose = tools();
    log('  closed at', report.pctAtClose, '% in', report.exitMs, 'ms | tools left:', report.toolsAfterClose.join(' ') || '(none)');
    page = await relaunch();
    report.toastAfterRestart = await st(page, (s) => s.toast?.text ?? null);
    let first = null;
    for (let i = 0; i < 600 && first === null; i++) {
      const t = await latest(page);
      first = t ? await pct(page, t.id) : null;
      await page.waitForTimeout(100);
    }
    report.firstPctAfterRestart = first;
    log('  toast:', report.toastAfterRestart, '| first percent after restart:', first);
    const cDone = await watch(page, () => false, 90 * 60000);
    const cf = cDone.files?.[cDone.files.length - 1];
    report.best = { status: cDone.status, error: cDone.error?.message ?? null, file: cf && path.basename(cf), codecs: cf && codecs(cf), probe: cf && probe(cf) };
    log('RESULT best', JSON.stringify(report.best));
    for (let i = 0; i < 20 && listing(outDir).some((x) => x.startsWith('.dlp-studio')); i++) await page.waitForTimeout(250);
    report.outEnd = listing(outDir);
    report.toolsEnd = tools();
    log('  out dir:', report.outEnd.join(' | '), '| tools:', report.toolsEnd.join(' ') || '(none)');
    }
  } finally {
    await st(page, (s, d) => { s.clearFinished(); return s.updateSettings({ videoDir: d[0], queuePresetId: d[1] }); }, original).catch((e) => log('restore failed:', e.message));
    fs.writeFileSync(path.join(OUT, 'cc-report.json'), JSON.stringify({ outDir, ...report }, null, 2));
    log('report in cc-report.json; files left in', tmp);
  }
}

/** Two muxed variants behind one master playlist, for the picker's 自带音轨 rows. */
function makeVariants(dir, sec) {
  for (const [name, size] of [['v360', '640x360'], ['v720', '1280x720']]) {
    fs.mkdirSync(path.join(dir, name), { recursive: true });
    execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${sec}`, '-f', 'lavfi', '-i', `sine=duration=${sec}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-g', '25', '-c:a', 'aac', '-f', 'hls', '-hls_time', '1', '-hls_playlist_type', 'vod', path.join(dir, name, 'p.m3u8')]);
  }
  fs.writeFileSync(path.join(dir, 'master.m3u8'), '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360\nv360/p.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720\nv720/p.m3u8\n');
}

/** Stage 4 step 5: pick by hand on a CC video, audio only, a queued card, and a pick after a restart. */
async function format(page) {
  const want = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-format-'));
  const www = path.join(tmp, 'www');
  const videoDir = path.join(tmp, 'video');
  const musicDir = path.join(tmp, 'music');
  for (const d of [videoDir, musicDir]) fs.mkdirSync(d, { recursive: true });
  makeVariants(path.join(www, 'queued'), 6);
  makeVariants(path.join(www, 'restart'), 6);
  makeHls(path.join(www, 'busy'), 'smptebars', 12, 1);
  const delay = { ms: 0 };
  const server = await serveSlowHls(www, delay, []);
  const local = (d) => `http://127.0.0.1:${server.address().port}/${d}/master.m3u8`;
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const byUrl = (u) => st((s, x) => Object.values(s.tasks).filter((t) => t.url === x).pop() ?? null, u);
  const until = async (u, pred, ms = 120000) => {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const t = await byUrl(u);
      const now = `${t?.status}/${t?.stage?.kind ?? '-'}`;
      if (now !== last) { log(`  ${now}`); last = now; }
      if (t && pred(t)) return t;
      if (t?.status === 'awaiting-dup') await st((s, id) => s.downloadAgain(id), t.id);
      if (t?.status === 'awaiting-name') await st((s, id) => s.nameTask(id, ''), t.id);
      await page.waitForTimeout(150);
    }
    throw new Error(`timeout on ${u}: ${last}`);
  };
  const ended = (t) => ['done', 'failed'].includes(t.status);
  const add = (u, patch) => st((s, x) => { s.clearFinished(); s.setView('queue'); return s.updateSettings(x[1]).then(() => s.addFromText(x[0])); }, [u, patch]);
  const dialog = () => page.getByRole('dialog', { name: /^选择规格/ });
  const card = (t) => page.locator(`article[data-id="${t.id}"]`);
  const open = async (u, button) => {
    const t = await until(u, (x) => !!x.streams && ['awaiting-format', 'queued'].includes(x.status));
    await card(t).getByRole('button', { name: button, exact: true }).click();
    await dialog().waitFor();
    return t;
  };
  const diy = () => dialog().getByRole('tab', { name: '自己搭配' }).click();
  const facts = (t) => {
    const f = t.files?.[t.files.length - 1];
    return { status: t.status, error: t.error?.message ?? null, choice: t.choice, args: t.segments?.find((x) => x.tag === 'scene')?.args.join(' '),
      file: f ?? null, streams: f && pwsh(`& '${FFPROBE}' -v error -show_entries stream=codec_name,height -of csv=p=0 '${f}'`).trim().split(/\r?\n/).join(' '), probe: f && probe(f) };
  };
  const original = await st((s) => ({ videoDir: s.settings.videoDir, musicDir: s.settings.musicDir, queuePresetId: s.settings.queuePresetId, pickFirst: s.settings.pickFirst, downloadLimit: s.settings.downloadLimit }));
  const base = { videoDir, musicDir, queuePresetId: 'video-best', pickFirst: true, downloadLimit: 2 };
  const report = { toolsBefore: tools() };
  try {
    if (want('A')) {
      log('A. AV1 + Opus in MKV, picked by hand');
      await add(CC_URL, base);
      await open(CC_URL, '选择规格');
      await shot(page, 'format-rec');
      await diy();
      await shot(page, 'format-diy');
      report.streams = await st((s, u) => { const t = Object.values(s.tasks).filter((x) => x.url === u).pop(); return { video: t.streams.video.map((v) => `${v.id} ${v.res} ${v.name}`), audio: t.streams.audio.map((a) => `${a.id} ${a.name} ${a.kbps}`), jsonBytes: JSON.stringify(t.streams).length }; }, CC_URL);
      log('  streams:', JSON.stringify(report.streams));
      await dialog().getByRole('radio', { name: /^144p\S* AV1/ }).check();
      await dialog().getByRole('radio', { name: /^Opus\s*\d/ }).last().check();
      await dialog().getByRole('radio', { name: 'MKV' }).click();
      await shot(page, 'format-picked');
      report.footerA = await dialog().locator('code').innerText();
      await dialog().getByRole('button', { name: '用这个规格开始' }).click();
      report.A = facts(await until(CC_URL, ended));
      log('RESULT A', report.footerA, JSON.stringify(report.A));
    }
    if (want('B')) {
      log('B. audio only, original codec, into the music folder');
      await add(CC_URL, base);
      await open(CC_URL, '选择规格');
      await diy();
      await dialog().getByRole('radio', { name: /不要视频/ }).check();
      await dialog().getByRole('radio', { name: /^Opus\s*\d/ }).last().check();
      await shot(page, 'format-audio');
      await dialog().getByRole('button', { name: '用这个规格开始' }).click();
      report.B = facts(await until(CC_URL, ended));
      report.B.inMusicDir = !!report.B.file?.startsWith(musicDir);
      log('RESULT B', JSON.stringify(report.B));
    }
    if (want('C')) {
      log('C. change a queued card, two muxed variants');
      delay.ms = 700;
      await add(local('busy'), { ...base, pickFirst: false, downloadLimit: 1 });
      await until(local('busy'), (t) => t.status === 'running');
      await st((s, u) => s.addFromText(u), local('queued'));
      const q = await open(local('queued'), '规格');
      await diy();
      await dialog().getByRole('radio', { name: /^360p/ }).check();
      await dialog().getByRole('button', { name: '应用到这个任务' }).click();
      const planned = JSON.stringify((await byUrl(local('queued'))).segments);
      await card(q).getByRole('button', { name: '命令' }).click();
      await page.waitForTimeout(500);
      await shot(page, 'format-queued-command');
      await st((s) => s.closeSheet());
      delay.ms = 0;
      const t = await until(local('queued'), ended);
      report.C = { ...facts(t), sameAsPlanned: JSON.stringify(t.segments) === planned };
      log('RESULT C', JSON.stringify(report.C));
      await until(local('busy'), ended);
    }
    if (want('D')) {
      log('D. close while waiting for a pick, pick after the restart');
      await add(local('restart'), base);
      await until(local('restart'), (t) => t.status === 'awaiting-format' && !!t.streams);
      await page.waitForTimeout(600);
      const pid = appPid();
      systemClose(pid, 1);
      await quit(page);
      report.exitMs = await waitExit(pid);
      log('  closed in', report.exitMs, 'ms');
      page = await relaunch();
      await open(local('restart'), '选择规格');
      await dialog().getByRole('button', { name: '用这个规格开始' }).click();
      report.D = facts(await until(local('restart'), ended));
      log('RESULT D', JSON.stringify(report.D));
    }
    if (want('E')) {
      log('E. the music car preset: the picker opens on MP3, and the preset makes a stereo MP3');
      await add(CC_URL, { ...base, queuePresetId: 'music-compat' });
      const t = await open(CC_URL, '选择规格');
      await shot(page, 'format-mp3');
      report.footerE = await dialog().locator('code').innerText();
      await dialog().getByRole('button', { name: '取消' }).click();
      await st((s, id) => s.cancel(id), t.id);
      await page.waitForTimeout(500);
      await add(CC_URL, { ...base, queuePresetId: 'music-compat', pickFirst: false });
      report.E = facts(await until(CC_URL, ended));
      report.E.audio = pwsh(`& '${FFPROBE}' -v error -select_streams a -show_entries stream=codec_name,channels,bit_rate -of csv=p=0 '${report.E.file}'`).trim();
      log('RESULT E', report.footerE, JSON.stringify(report.E));
    }
    for (let i = 0; i < 20 && [videoDir, musicDir].some((d) => listing(d).some((x) => x.startsWith('.dlp-studio'))); i++) await page.waitForTimeout(250);
    report.outEnd = { video: listing(videoDir), music: listing(musicDir) };
    report.toolsEnd = tools();
    log('  out:', JSON.stringify(report.outEnd), '| tools:', report.toolsEnd.join(' ') || '(none)');
  } finally {
    // A failed run must not leave its own tasks in the real queue.
    await st((s, urls) => { for (const t of Object.values(s.tasks)) if (urls.includes(t.url)) s.cancel(t.id); }, [CC_URL, ...['busy', 'queued', 'restart'].map(local)]).catch(() => {});
    await st((s, o) => { s.closePicker(); s.clearFinished(); return s.updateSettings(o); }, original).catch((e) => log('restore failed:', e.message));
    server.close();
    fs.writeFileSync(path.join(OUT, 'format-report.json'), JSON.stringify(report, null, 2));
    log('report in format-report.json; files left in', tmp);
  }
}

/** Feeds and media for `lists`: `down` paths 404 and drop open connections until removed from it, /slow/ is throttled, ranges work so a stop can resume. */
function serveFeeds(root, down, hits) {
  const http = require('http');
  const feeds = {
    basic: ['one.mp4', 'two.mp4', 'missing.mp4', 'three.mp4'],
    gap: ['gap/master.m3u8', 'one.mp4'],
    same: ['same-a.mp4', 'same-b.mp4'],
    slow: ['one.mp4', 'slow/big.mp4'],
  };
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}`;
    const p = new URL(req.url, base).pathname;
    const feed = feeds[/^\/feed\/(\w+)\.xml$/.exec(p)?.[1]];
    if (feed) {
      const items = feed.map((u) => `<item><title>${path.basename(u, path.extname(u)).replace(/-[ab]$/, '')}</title><link>${base}/${u}</link></item>`).join('');
      return res.writeHead(200, { 'Content-Type': 'application/rss+xml' }).end(`<?xml version="1.0"?><rss version="2.0"><channel><title>Feed ${p.slice(6, -4)}</title>${items}</channel></rss>`);
    }
    const file = path.join(root, p);
    if (down.has(p) || !file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end();
    const { size } = fs.statSync(file);
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    if (req.method === 'GET') hits.push({ p, from });
    const type = p.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : p.endsWith('.ts') ? 'video/mp2t' : 'video/mp4';
    res.writeHead(req.headers.range ? 206 : 200, {
      'Content-Type': type, 'Content-Length': size - from, 'Accept-Ranges': 'bytes',
      ...(req.headers.range ? { 'Content-Range': `bytes ${from}-${size - 1}/${size}` } : {}),
    });
    if (req.method === 'HEAD') return res.end();
    const data = fs.readFileSync(file);
    if (!p.startsWith('/slow/')) return res.end(data.subarray(from));
    let at = from;
    const timer = setInterval(() => {
      if (down.has(p)) res.destroy();
      if (at >= data.length || res.destroyed) { clearInterval(timer); res.end(); return; }
      res.write(data.subarray(at, (at += 64 * 1024)));
    }, 50);
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r(server)));
}

/** Stage 5: list sync through the real window. Its lists, files and history rows are its own and are removed at the end. */
async function lists(page) {
  const want = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-lists-'));
  const www = path.join(tmp, 'www');
  const clip = (rel, sec, size) => {
    fs.mkdirSync(path.dirname(path.join(www, rel)), { recursive: true });
    execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', path.join(www, rel)]);
  };
  for (const f of ['one', 'two', 'missing', 'three']) clip(`${f}.mp4`, 1, '320x180');
  clip('same-a.mp4', 1, '320x180');
  clip('same-b.mp4', 2, '320x180');
  clip('slow/big.mp4', 20, '1280x720');
  makeHls(path.join(www, 'gap'), 'testsrc2', 6, 2);
  const down = new Set(['/missing.mp4', '/gap/seg001.ts']);
  const hits = [];
  const server = await serveFeeds(www, down, hits);
  const base = `http://127.0.0.1:${server.address().port}`;
  const archives = path.join(process.env.LOCALAPPDATA, 'dlp-studio', 'archives');
  const report = {};
  const made = [];
  const archive = (id) => (fs.existsSync(path.join(archives, `${id}.txt`)) ? fs.readFileSync(path.join(archives, `${id}.txt`), 'utf8').trim().split(/\r?\n/).filter(Boolean) : null);

  const create = async (name, url, preset = 'video-best') => {
    await st((s) => s.setView('lists'));
    await page.getByRole('button', { name: '新建列表' }).click();
    const d = page.getByRole('dialog', { name: '新建列表' });
    await d.getByLabel('名字').fill(name);
    await d.getByLabel('预设').selectOption(preset);
    await d.getByLabel('保存到').fill(path.join(tmp, name));
    await d.getByLabel('频道', { exact: true }).fill(url);
    if (made.length === 0) await shot(page, 'lists-new');
    await d.getByRole('button', { name: '创建' }).click();
    await d.waitFor({ state: 'detached' });
    const id = await st((s) => s.currentListId);
    made.push(id);
    await until(id, (r) => r.phase === 'checked' || r.phase === 'error');
    return { id, dir: path.join(tmp, name) };
  };
  const look = (id) => st((s, id) => { const c = s.channelIds[id][0]; return { ch: s.channels[c], run: s.runs[c] ?? { phase: 'idle' }, redl: s.lists[id].redownloadNext }; }, id);
  async function until(id, ok, ms = 180000) {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const x = await look(id);
      const line = `${x.run.phase} ${x.run.i}/${x.run.n} ${x.run.current ?? ''}`;
      if (line !== last) { log('   ', line); last = line; }
      if (ok(x.run, x)) return x;
      await page.waitForTimeout(50);
    }
    throw new Error(`timed out: ${last}`);
  }
  const over = (r) => ['done', 'error', 'idle'].includes(r.phase);
  const sync = async (id) => {
    await page.getByRole('button', { name: '同步全部' }).click();
    await page.waitForTimeout(50);
    const x = await until(id, over);
    return { phase: x.run.phase, ...x.run.result, error: x.run.error, total: x.ch.total, recorded: x.ch.recorded, fresh: x.ch.fresh, redl: x.redl };
  };
  const files = (dir) => (fs.existsSync(dir) ? listing(dir) : []);
  const media = (dir) => files(dir).filter((f) => /\.(mp4|mkv|webm|mp3)$/.test(f));
  const settingsBefore = JSON.stringify(await appState(page, (s) => s.settings));

  try {
    if (want('A')) {
      log('A. sync, sync again, a 404 comes back, redownload fetches only the deleted file');
      const l = await create('basic', `${base}/feed/basic.xml`);
      const first = await sync(l.id);
      await shot(page, 'lists-failed');
      const again = await sync(l.id);
      down.delete('/missing.mp4');
      const healed = await sync(l.id);
      const before = media(l.dir);
      fs.rmSync(path.join(l.dir, before.find((f) => f.includes('one'))));
      await page.getByRole('checkbox', { name: /重新下载/ }).click();
      hits.length = 0;
      const redo = await sync(l.id);
      report.A = { first, again, healed, redo, fetched: hits.map((h) => h.p), files: media(l.dir), left: files(l.dir).filter((f) => f.includes('.dlp-studio')), archive: archive(l.id) };
      log('RESULT A', JSON.stringify(report.A));
    }
    if (want('B')) {
      log('B. a missing fragment fails and is not archived; back on the server, the next sync gets it');
      const l = await create('gap', `${base}/feed/gap.xml`);
      const first = await sync(l.id);
      const held = { archive: archive(l.id), files: files(l.dir) };
      down.delete('/gap/seg001.ts');
      hits.length = 0;
      const second = await sync(l.id);
      report.B = { first, held, second, fetched: hits.filter((h) => h.p.endsWith('.ts')).map((h) => h.p), files: files(l.dir), archive: archive(l.id) };
      log('RESULT B', JSON.stringify(report.B));
    }
    if (want('C')) {
      log('C. two videos with one title');
      const l = await create('same', `${base}/feed/same.xml`);
      report.C = { first: await sync(l.id), files: files(l.dir), archive: archive(l.id) };
      log('RESULT C', JSON.stringify(report.C));
    }
    if (want('D')) {
      log('D. stop half way, no process left, resume; then a reload half way; then delete while busy');
      const l = await create('slow', `${base}/feed/slow.xml`);
      const half = async () => {
        await page.getByRole('button', { name: '同步全部' }).click();
        const c = await st((s, id) => s.channelIds[id][0], l.id);
        await page.waitForFunction((k) => { const p = window.__dlp.store.progress.store.getState().byId[k]; return p?.percent > 15 && p.percent < 90; }, `ch:${c}`, { timeout: 60000, polling: 50 });
      };
      await half();
      await shot(page, 'lists-syncing');
      const running = tools();
      const t = Date.now();
      await page.getByRole('button', { name: '停止' }).click();
      await until(l.id, (r) => r.phase === 'idle');
      const stopped = { ms: Date.now() - t, running, tools: tools(), files: files(l.dir), archive: archive(l.id) };
      hits.length = 0;
      await half();
      const resumedFrom = hits.filter((h) => h.p === '/slow/big.mp4').map((h) => h.from);
      await page.reload();
      await page.waitForFunction(() => window.__dlp?.store.app.getState().boot === 'ready', null, { timeout: 60000 });
      await st((s, id) => { s.setView('lists'); s.selectList(id); }, l.id);
      const reloaded = { tools: tools(), phase: (await look(l.id)).run.phase, name: (await look(l.id)).ch.name };
      await half();
      await page.getByRole('button', { name: '列表的更多操作' }).click();
      await shot(page, 'lists-menu');
      await page.getByRole('menuitem', { name: /删除列表/ }).click();
      await shot(page, 'lists-delete');
      await page.getByRole('dialog').getByRole('button', { name: '删除' }).click();
      await page.waitForFunction((id) => !window.__dlp.store.app.getState().lists[id], l.id, { timeout: 30000 });
      await page.waitForTimeout(500);
      report.D = { stopped, resumedFrom, reloaded, deleted: { tools: tools(), files: files(l.dir), archive: archive(l.id) } };
      log('RESULT D', JSON.stringify(report.D));
    }
    if (want('E')) {
      const url = process.argv[4] || 'https://www.youtube.com/playlist?list=PLsPW4a25SvddUdEi4VGi_o78ZsOCnRG77';
      log('E. a real playlist (default: Gregor Strnisa, CC BY 4.0), as MP3', url);
      const l = await create('real', url, 'music-compat');
      const found = await look(l.id);
      await shot(page, 'lists-real-checked');
      const first = await sync(l.id);
      await shot(page, 'lists-real-done');
      const t = Date.now();
      const again = await sync(l.id);
      report.E = {
        checked: { name: found.ch.name, total: found.ch.total, fresh: found.ch.fresh, avatar: !!found.ch.avatar, banner: !!found.ch.banner },
        first, again, againMs: Date.now() - t, files: files(l.dir), archive: archive(l.id),
        codecs: media(l.dir).map((f) => codecs(path.join(l.dir, f))),
      };
      log('RESULT E', JSON.stringify(report.E));
    }
  } finally {
    // plugin-sql directly: the app has no way to delete history yet, and these rows would stay in the user's.
    const swept = await page.evaluate(async (ids) => {
      const { dbUrl } = await window.__dlp.platform.paths();
      const sql = (cmd, query, values) => window.__TAURI_INTERNALS__.invoke(`plugin:sql|${cmd}`, { db: dbUrl, query, values });
      const rows = [];
      for (const id of ids) {
        rows.push(...(await sql('select', 'SELECT list_id, status, title, url, error FROM history WHERE list_id = $1', [id])));
        await sql('execute', 'DELETE FROM history WHERE list_id = $1', [id]);
        await window.__dlp.store.app.getState().deleteList(id);
      }
      return rows;
    }, made).catch((e) => { log('cleanup failed:', e.message); return null; });
    report.history = swept?.map((r) => `${made.indexOf(r.list_id)} ${r.status} ${r.title} ${r.url} ${r.error ?? ''}`);
    report.left = { lists: await st((s, ids) => ids.filter((id) => s.lists[id]), made), archives: made.filter((id) => archive(id) !== null), tools: tools() };
    report.settingsSame = settingsBefore === JSON.stringify(await appState(page, (s) => s.settings));
    server.close();
    fs.writeFileSync(path.join(OUT, 'lists-report.json'), JSON.stringify(report, null, 2));
    log('left behind:', JSON.stringify(report.left), '| settings unchanged:', report.settingsSame);
    log('report in lists-report.json; files left in', tmp);
  }
}

/** What the Recycle Bin holds from under `dir`. */
const recycled = (dir) => pwsh(`(New-Object -ComObject Shell.Application).NameSpace(10).Items() | Where-Object { $_.ExtendedProperty('System.Recycle.DeletedFrom') -like '${dir}*' } | ForEach-Object { $_.Name + '|' + $_.Path }; exit 0`)
  .trim().split(/\r?\n/).filter(Boolean).map((l) => { const [name, file] = l.split('|'); return { name, file }; });
/** Takes only those out again: each item is an $R file with an $I file beside it. */
function unrecycle(dir) {
  for (const { file } of recycled(dir)) {
    const base = path.basename(file);
    if (!base.startsWith('$R')) continue;
    for (const f of [base, `$I${base.slice(2)}`]) fs.rmSync(path.join(path.dirname(file), f), { force: true });
  }
  return recycled(dir).length;
}
const sql = (page, cmd, query, values = []) => page.evaluate(async ([cmd, query, values]) => {
  const { dbUrl } = await window.__dlp.platform.paths();
  return window.__TAURI_INTERNALS__.invoke(`plugin:sql|${cmd}`, { db: dbUrl, query, values });
}, [cmd, query, values]);

/** Stage 6: the three deletes with the real Recycle Bin, and both kinds of retry. Its list, files and rows are its own. */
async function history(page) {
  const want = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-history-'));
  const www = path.join(tmp, 'www');
  const listDir = path.join(tmp, 'list');
  const outDir = path.join(tmp, 'out');
  fs.mkdirSync(outDir);
  const clip = (rel, sec, size) => {
    fs.mkdirSync(path.dirname(path.join(www, rel)), { recursive: true });
    execFileSync(FFMPEG, ['-v', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=25:duration=${sec}`, '-c:v', 'libx264', '-preset', 'ultrafast', path.join(www, rel)]);
  };
  for (const f of ['one', 'two', 'missing', 'three']) clip(`${f}.mp4`, 1, '320x180');
  clip('slow/big.mp4', 20, '1280x720');
  makeHls(path.join(www, 'gap'), 'testsrc2', 6, 2);
  const down = new Set(['/missing.mp4', '/gap/seg001.ts']);
  const hits = [];
  const server = await serveFeeds(www, down, hits);
  const base = `http://127.0.0.1:${server.address().port}`;
  const slow = `${base}/slow/big.mp4`;
  const report = {};
  const made = [];
  let listId = null;
  const archive = () => fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'dlp-studio', 'archives', `${listId}.txt`), 'utf8').trim().split(/\r?\n/).filter(Boolean).sort();
  const media = (d) => fs.readdirSync(d, { recursive: true }).map(String).filter((f) => /\.mp4$/.test(f) && !f.includes('.dlp-studio')).sort();
  const rows = () => sql(page, 'select', 'SELECT id, status, title, url, list_id, file_path, error, job_json IS NOT NULL AS job FROM history WHERE url LIKE $1 ORDER BY id', [`${base}%`]);
  const row = async (name) => (await rows()).filter((r) => (r.url + r.title).includes(name)).pop();
  const before = { settings: JSON.stringify(await st((s) => s.settings)), n: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n };
  const videoDir = await st((s) => s.settings.videoDir);

  const create = async (name, feed, dir) => {
    const refused = await st((s, x) => s.createList(x), { name, presetId: 'video-best', dir, dirTouched: true, urls: `${base}/feed/${feed}.xml` });
    listId = await st((s, n) => Object.values(s.lists).find((l) => l.name === n)?.id ?? null, name);
    if (!listId) throw new Error(`no list: ${refused}`);
    made.push(listId);
    await settle();
  };
  const settle = async (ms = 120000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const r = await st((s, id) => { const c = s.channelIds[id][0]; return s.runs[c] ?? { phase: 'idle' }; }, listId);
      if (['done', 'error', 'checked'].includes(r.phase)) return { phase: r.phase, ...r.result };
      await page.waitForTimeout(50);
    }
    throw new Error('the list did not settle');
  };
  const sync = async () => { hits.length = 0; await st((s, id) => s.syncChannels(s.channelIds[id]), listId); await page.waitForTimeout(100); return { ...(await settle()), fetched: [...new Set(hits.map((h) => h.p))] }; };
  const task = (u) => st((s, u) => Object.values(s.tasks).filter((t) => t.url === u).pop() ?? null, u);
  const until = async (u, pred, ms = 120000) => {
    const end = Date.now() + ms;
    let last = '';
    while (Date.now() < end) {
      const t = await task(u);
      const now = `${t?.status}/${t?.stage?.kind ?? '-'}`;
      if (now !== last) { log(`  ${now}`); last = now; }
      if (t && pred(t)) return t;
      if (t?.status === 'awaiting-name') { report.asked = [...(report.asked ?? []), u]; await st((s, id) => s.nameTask(id, ''), t.id); }
      await page.waitForTimeout(100);
    }
    throw new Error(`timeout on ${u}: ${last}`);
  };
  const ended = (t) => ['done', 'failed'].includes(t.status);
  const open = async () => { await st((s) => s.setView('history')); await page.locator('[data-history]').first().waitFor(); };
  const rowEl = (r) => page.locator(`[data-history="${r.id}"]`);
  const toast = () => st((s) => s.toast?.text ?? s.toast);
  const pick = async (r, item) => {
    await rowEl(r).getByRole('button', { name: '更多' }).click();
    if (!report.menuShot) { report.menuShot = true; await page.waitForTimeout(300); await shot(page, 'history-menu'); }
    await page.getByRole('menuitem', { name: item }).click();
    await rowEl(r).waitFor({ state: 'detached', timeout: 30000 });
    return toast();
  };

  try {
    if (want('A')) {
      log('A. the three deletes on a list, each followed by what the next sync does');
      await create('dlp 历史测试', 'basic', listDir);
      const first = await sync();
      const a = { first, archive: archive(), files: media(listDir) };
      await open();
      await page.waitForTimeout(400);
      await shot(page, 'history-page');
      a.record = await pick(await row('one'), /^删除记录(?!和)/);
      a.file = await pick(await row('two'), /^删除记录和文件(?!，)/);
      a.resync = await pick(await row('three'), /^删除记录和文件，/);
      Object.assign(a, { recycled: recycled(tmp).map((x) => x.name), filesAfter: media(listDir), archiveAfter: archive(), rowsAfter: (await rows()).map((r) => `${r.status} ${r.title ?? r.url}`) });
      a.sync = await sync();
      a.filesSynced = media(listDir);
      await open();
      await rowEl(await row('feed/basic')).getByRole('button', { name: '重试' }).click();
      a.noLink = await toast();
      report.A = a;
      log('RESULT A', JSON.stringify(a));
    }
    if (want('B')) {
      log('B. a list video that failed on a missing fragment, retried from history: still missing, then filled; the next sync leaves it alone');
      const dir = path.join(tmp, 'gap');
      await create('dlp 重试测试', 'gap', dir);
      const url = `${base}/gap/master.m3u8`;
      const b = { first: await sync(), archived: archive(), failed: await row('gap/master') };
      const of = async () => (await rows()).filter((r) => r.url === url).map((r) => `${r.id} ${r.status} list=${r.list_id === listId}`);
      await open();
      await rowEl(b.failed).getByRole('button', { name: '重试' }).click();
      b.toast = await toast();
      await st((s) => s.setView('queue'));
      const t = await until(url, (x) => ended(x) || x.status === 'awaiting-gap');
      await shot(page, 'history-retry');
      b.again = { status: t.status, rows: await of(), archive: archive() };
      down.delete('/gap/seg001.ts');
      await st((s, id) => s.fillGaps(id), t.id);
      const done = await until(url, ended);
      await page.waitForTimeout(500);
      b.args = done.segments.flatMap((x) => x.args).filter((x) => x.includes('archive') || x.includes('%('));
      b.done = { status: done.status, files: listing(dir), duration: done.files?.[0] && probe(done.files[0]).duration, rows: await of(), archive: archive() };
      b.sync = await sync();
      report.B = b;
      log('RESULT B', JSON.stringify(b));
    }
    const cutHalfWay = async () => {
      down.delete('/slow/big.mp4');
      await st((s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-best' }); }, outDir);
      await st((s, u) => s.addFromText(u), slow);
      await until(slow, (t) => t.status === 'running');
      await page.waitForFunction((u) => { const t = Object.values(window.__dlp.store.app.getState().tasks).find((x) => x.url === u); const p = window.__dlp.store.progress.store.getState().byId[t?.id]?.percent; return p > 25 && p < 90; }, slow, { timeout: 60000, polling: 50 });
      down.add('/slow/big.mp4');
      const cut = await until(slow, ended, 180000);
      await page.waitForTimeout(500);
      await st((s) => s.clearFinished());
      return cut;
    };
    if (want('E')) {
      log('E. four rows ticked at once: files to the real Recycle Bin, the one in use stays');
      const own = [];
      for (const n of [1, 2, 3, 4]) {
        const file = n === 4 ? null : path.join(outDir, `bulk ${n}.mp4`);
        if (file) fs.copyFileSync(path.join(www, 'one.mp4'), file);
        await sql(page, 'execute', "INSERT INTO history (kind, status, url, title, file_path, preset_id, args_json, error, finished_at) VALUES ('video', $1, $2, $3, $4, 'video-best', '[]', $5, $6)",
          [file ? 'done' : 'failed', `${base}/bulk/${n}`, `dlp 批量测试 ${n}`, file, file ? null : 'x', Date.now() + n]);
      }
      own.push(...(await rows()).filter((r) => r.url.includes('/bulk/')).map((r) => r.id));
      await open();
      const e = { cleanup: await st((s) => s.countCleanup()) };
      // Only its own rows match, so 选中全部 cannot reach the user's.
      await page.getByLabel('搜索历史').fill('dlp 批量测试');
      await page.getByText(/^4 \/ \d+ 条$/).waitFor();
      await rowEl({ id: own[3] }).getByRole('checkbox').click();
      await page.getByRole('button', { name: '选中全部 4 条' }).click();
      await page.getByText('已选 4 条').waitFor();
      await shot(page, 'history-picked');
      const picked = await page.evaluate(() => [...window.__dlp.store.app.getState().historyPicked].sort((a, b) => a - b));
      if (JSON.stringify(picked) !== JSON.stringify(own)) throw new Error(`picked ${picked}, own ${own}`);
      const lock = require('child_process').spawn('powershell.exe', ['-NoProfile', '-Command', `$f=[IO.File]::Open('${path.join(outDir, 'bulk 2.mp4')}','Open','Read','None'); 'locked'; Start-Sleep 60`]);
      await new Promise((r) => lock.stdout.once('data', r));
      const t0 = Date.now();
      await page.getByRole('button', { name: '删除记录和文件' }).click();
      await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
      await page.getByText('已选 1 条').waitFor({ timeout: 30000 });
      Object.assign(e, { ms: Date.now() - t0, toast: await toast(), recycled: recycled(tmp).map((x) => x.name), files: media(outDir), rows: (await rows()).map((r) => r.title) });
      lock.kill();
      await page.keyboard.press('Escape');
      await page.getByLabel('搜索历史').fill('');
      report.E = e;
      log('RESULT E', JSON.stringify(e));
    }
    if (want('D')) {
      log('D. a manual download cut half way, then its failed row deleted: the .part goes too');
      const cut = await cutHalfWay();
      const d = { cut: cut.status, before: listing(outDir) };
      await open();
      d.toast = await pick(await row('big'), /^删除记录/);
      for (let i = 0; i < 20 && listing(outDir).length; i++) await page.waitForTimeout(250);
      d.after = listing(outDir);
      report.D = d;
      log('RESULT D', JSON.stringify(d));
    }
    if (want('C')) {
      log('C. a manual download cut half way, its card cleared, then retried from history: it goes on from the .part');
      const cut = await cutHalfWay();
      const c = { cut: cut.status, error: cut.error?.message, row: await row('big'), left: listing(outDir) };
      down.delete('/slow/big.mp4');
      hits.length = 0;
      await open();
      await rowEl(c.row).getByRole('button', { name: '重试' }).click();
      const done = await until(slow, ended);
      for (let i = 0; i < 20 && listing(outDir).some((x) => x.startsWith('.dlp-studio')); i++) await page.waitForTimeout(250);
      Object.assign(c, { done: done.status, from: hits.filter((h) => h.p === '/slow/big.mp4').map((h) => h.from), files: listing(outDir), rows: (await rows()).filter((r) => r.url === slow).map((r) => `${r.id} ${r.status}`) });
      c.duration = done.files?.[0] && probe(done.files[0]).duration;
      report.C = c;
      log('RESULT C', JSON.stringify(c));
    }
  } finally {
    await st((s, b) => { for (const t of Object.values(s.tasks)) if (t.url.startsWith(b)) s.cancel(t.id); s.clearFinished(); }, base).catch(() => {});
    for (const id of made) await st((s, id) => s.deleteList(id), id).catch((e) => log('list not deleted:', e.message));
    const o = JSON.parse(before.settings);
    await st((s, o) => s.updateSettings(o), { videoDir, queuePresetId: o.queuePresetId }).catch((e) => log('restore failed:', e.message));
    await sql(page, 'execute', 'DELETE FROM history WHERE url LIKE $1', [`${base}%`]).catch((e) => log('rows not deleted:', e));
    await st((s) => s.openHistory()).catch(() => {});
    report.left = { recycled: unrecycle(tmp), rows: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n - before.n, lists: await st((s) => Object.keys(s.lists).length), tools: tools(), settingsSame: before.settings === JSON.stringify(await st((s) => s.settings)) };
    server.close();
    fs.writeFileSync(path.join(OUT, 'history-report.json'), JSON.stringify(report, null, 2));
    log('left behind:', JSON.stringify(report.left));
    log('report in history-report.json; files left in', tmp);
  }
}

/** Stage 6: a preset made by hand on the page, then a real video with it (default: Spring, Blender Studio, CC BY 4.0). */
async function presets(page) {
  const url = process.argv[3] || 'https://www.youtube.com/watch?v=WhWc3b3KhnY';
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-presets-'));
  const before = { settings: JSON.stringify(await st((s) => s.settings)), id: (await sql(page, 'select', 'SELECT coalesce(max(id), 0) AS n FROM history'))[0].n };
  const { videoDir, queuePresetId } = JSON.parse(before.settings);
  const name = 'dlp 预设测试';
  const report = {};
  const mine = () => st((s, n) => s.myPresets.find((p) => p.name === n) ?? null, name);
  const reload = async () => {
    await page.reload();
    await page.waitForFunction(() => window.__dlp?.store.app.getState().boot === 'ready', null, { timeout: 60000 });
  };
  try {
    await st((s) => s.setView('presets'));
    await page.getByRole('button', { name: /^视频·车机兼容/ }).click();
    await page.getByRole('button', { name: '复制为我的预设' }).click();
    await page.getByRole('button', { name: '重命名' }).click();
    await page.getByLabel('预设名字').fill(name);
    await page.keyboard.press('Enter');
    const on = async (label) => {
      const t = page.getByRole('switch', { name: label, exact: true });
      if ((await t.getAttribute('aria-checked')) !== 'true') await t.click();
    };
    for (const l of ['元数据', '封面', '嵌入字幕']) await on(l);
    await on('包含自动生成的字幕');
    const stepper = page.getByRole('group', { name: '并发分片' });
    while ((await mine()).opts.concurrentFragments < 4) await stepper.getByRole('button').last().click();
    await page.waitForTimeout(700);
    await shot(page, 'presets-page');
    await reload();
    report.saved = await mine();
    const shown = await st((s) => s.setView('presets')).then(async () => {
      await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
      return page.getByRole('region', { name: '命令' }).innerText();
    });
    report.command = shown;

    await st((s, x) => { s.setView('queue'); return s.updateSettings(x); }, { videoDir: tmp, queuePresetId: report.saved.id });
    await st((s, u) => s.addFromText(u), url);
    let t;
    let last = '';
    for (const end = Date.now() + 20 * 60000; Date.now() < end; await page.waitForTimeout(250)) {
      t = await st((s, u) => Object.values(s.tasks).filter((t) => t.url === u).pop() ?? null, url);
      if (t?.status === 'awaiting-dup') await st((s, id) => s.downloadAgain(id), t.id);
      const now = `${t?.status}/${t?.stage?.kind ?? '-'}/${t?.stage?.name ?? t?.stage?.stream ?? ''}`;
      if (now !== last) { log(`  ${now}`); last = now; }
      if (t && ['done', 'failed'].includes(t.status)) break;
    }
    await shot(page, 'presets-done');
    const file = t.files?.[t.files.length - 1];
    report.task = { status: t.status, error: t.error?.message ?? null, incomplete: t.incomplete ?? null, args: t.segments.flatMap((x) => x.args), files: listing(tmp) };
    if (file) {
      const p = JSON.parse(execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:stream_disposition=attached_pic:stream_tags=language:format=duration:format_tags', '-of', 'json', file], { encoding: 'utf8' }));
      report.file = {
        streams: p.streams.map((x) => [x.codec_type, x.codec_name, x.disposition?.attached_pic ? 'cover' : '', x.tags?.language ?? ''].filter(Boolean).join(' ')),
        tags: Object.fromEntries(Object.entries(p.format.tags).map(([k, v]) => [k, v.slice(0, 60)])),
        duration: p.format.duration,
      };
    }
    log('RESULT', JSON.stringify(report.file), '| files:', report.task.files.join(', '));

    await st((s) => s.setView('presets'));
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
    await page.getByRole('main').getByRole('button', { name: '删除', exact: true }).click();
    report.warning = await page.getByRole('dialog').innerText();
    await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
    await page.waitForFunction((n) => !window.__dlp.store.app.getState().myPresets.some((p) => p.name === n), name);
    await page.waitForTimeout(500);
    report.fellBackTo = await st((s) => s.settings.queuePresetId);
  } finally {
    await st((s, u) => { for (const t of Object.values(s.tasks)) if (t.url === u) s.cancel(t.id); s.clearFinished(); }, url).catch(() => {});
    const left = await mine().catch(() => null);
    if (left) await st((s, id) => s.deletePreset(id), left.id);
    await st((s, o) => s.updateSettings(o), { videoDir, queuePresetId }).catch((e) => log('restore failed:', e.message));
    await sql(page, 'execute', 'DELETE FROM history WHERE id > $1 AND url = $2', [before.id, url]).catch((e) => log('rows not deleted:', e));
    report.left = { rows: (await sql(page, 'select', 'SELECT count(*) AS n FROM history WHERE id > $1', [before.id]))[0].n, presets: (await sql(page, 'select', 'SELECT count(*) AS n FROM presets'))[0].n, tools: tools(), settingsSame: before.settings === JSON.stringify(await st((s) => s.settings)) };
    fs.writeFileSync(path.join(OUT, 'presets-report.json'), JSON.stringify(report, null, 2));
    log('left behind:', JSON.stringify(report.left), '| back to', report.fellBackTo);
    log('report in presets-report.json; files left in', tmp);
  }
}

/** Stage 6: the page says what yt-dlp itself says. */
async function platforms(page) {
  const own = execFileSync(path.join(BIN, 'yt-dlp', 'yt-dlp.exe'), ['--ignore-config', '--encoding', 'utf-8', '--list-extractors'], { encoding: 'utf8' }).split(/\r?\n/).filter((l, i, all) => l && all.indexOf(l) === i);
  const t = Date.now();
  await page.evaluate(() => window.__dlp.store.app.getState().setView('platforms'));
  await page.getByText(/^共 \d+ 个$/).waitFor({ timeout: 30000 });
  const ms = Date.now() - t;
  const s = await appState(page, (s) => ({ version: s.extractors.version, names: s.extractors.list.map((e) => e.name), broken: s.extractors.list.filter((e) => e.broken).length }));
  await page.waitForTimeout(500);
  await shot(page, 'platforms-page');
  const strip = own.map((l) => l.replace(/ \(CURRENTLY BROKEN\)$/, ''));
  log('RESULT', JSON.stringify({ version: s.version, ms, app: s.names.length, ytdlp: own.length, same: JSON.stringify(s.names) === JSON.stringify(strip), broken: s.broken, brokenOwn: own.length - own.filter((l) => !l.endsWith('(CURRENTLY BROKEN)')).length }));
}

/** The window asks before it closes with work unfinished. */
const quit = (page, name = '退出') => page.getByRole('dialog', { name: /^还有/ }).getByRole('button', { name, exact: true }).click({ timeout: 10000 });

const win32 = (pid, body) => pwsh(`Add-Type -Namespace W -Name V -MemberDefinition '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'
$h = (Get-Process -Id ${pid}).MainWindowHandle
${body}`).trim();

/** Stage 7: closing with work unfinished. A closes while minimized and stays, B quits while a live stream records. */
async function exit(page) {
  const want = (k) => !process.argv[3] || process.argv[3].split(',').includes(k);
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-exit-'));
  const www = path.join(tmp, 'www');
  const outDir = path.join(tmp, 'out');
  const liveDir = path.join(www, 'live');
  for (const d of [outDir, liveDir]) fs.mkdirSync(d, { recursive: true });
  makeSplitHls(path.join(www, 'split'), 30);
  const liveGen = require('child_process').spawn(FFMPEG, ['-v', 'error', '-re', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=25', '-f', 'lavfi', '-i', 'sine=frequency=440',
    '-c:v', 'libx264', '-preset', 'veryfast', '-g', '50', '-c:a', 'aac', '-f', 'hls', '-hls_time', '2', '-hls_list_size', '6', '-hls_flags', 'delete_segments',
    '-hls_segment_filename', path.join(liveDir, 'seg%05d.ts'), path.join(liveDir, 'master.m3u8')], { stdio: 'ignore' });
  const ours = () => tools().filter((t) => !t.startsWith(`${liveGen.pid}|`));
  const server = await serveSlowHls(www, { ms: 150 }, []);
  const base = `http://127.0.0.1:${server.address().port}`;
  const task = (u) => st((s, u) => Object.values(s.tasks).find((t) => t.url === u) ?? null, u);
  const until = async (u, pred, ms = 120000) => {
    const end = Date.now() + ms;
    let t;
    while (Date.now() < end) {
      t = await task(u);
      if (t && pred(t)) return t;
      await page.waitForTimeout(100);
    }
    throw new Error(`timeout on ${u}: ${t?.status}/${t?.stage?.kind ?? '-'}`);
  };
  const add = async (u) => {
    await st((s, u) => s.addFromText(u), u);
    await page.getByRole('dialog', { name: '给这个文件起个名字' }).getByRole('button', { name: '用默认名', exact: true }).click();
  };
  const ask = page.getByRole('dialog', { name: /^还有/ });
  const original = await st((s) => ({ videoDir: s.settings.videoDir, queuePresetId: s.settings.queuePresetId }));
  const report = {};
  try {
    await st((s, d) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ videoDir: d, queuePresetId: 'video-best' }); }, outDir);
    if (want('A')) {
      log('A. close while minimized, twice, then stay');
      const url = `${base}/split/master.m3u8`;
      await add(url);
      const before = await until(url, (t) => t.status === 'running' && t.stage?.kind === 'download');
      const pid = appPid();
      win32(pid, '[W.V]::ShowWindow($h, 6) | Out-Null');
      await page.waitForTimeout(700);
      const a = { minimized: win32(pid, '[W.V]::IsIconic($h)') };
      systemClose(pid, 2);
      await ask.waitFor({ timeout: 10000 });
      await page.waitForTimeout(700);
      Object.assign(a, { stillMinimized: win32(pid, '[W.V]::IsIconic($h)'), inFront: win32(pid, '[W.V]::GetForegroundWindow() -eq $h'), dialogs: await ask.count(), text: (await ask.innerText()).replace(/\s+/g, ' ') });
      await shot(page, 'exit-ask');
      await ask.getByRole('button', { name: '继续下载' }).click();
      const done = await until(url, (t) => ['done', 'failed'].includes(t.status));
      Object.assign(a, { sameTask: done.id === before.id, status: done.status, error: done.error?.message ?? null, alive: alive(pid) });
      const [row] = await sql(page, 'select', 'SELECT size_bytes FROM history WHERE url = $1', [url]);
      a.size = { history: row?.size_bytes, disk: fs.statSync(done.files[done.files.length - 1]).size };
      report.A = a;
      log('RESULT A', JSON.stringify(a));
      await st((s) => s.clearFinished());
    }
    if (want('B')) {
      log('B. quit while recording');
      const url = `${base}/live/master.m3u8`;
      for (let i = 0; i < 40 && !fs.existsSync(path.join(liveDir, 'master.m3u8')); i++) await page.waitForTimeout(250);
      await add(url);
      await until(url, (t) => t.status === 'running' && t.meta.isLive && t.stage?.kind === 'download', 60000);
      await page.waitForTimeout(8000);
      const pid = appPid();
      systemClose(pid, 1);
      await ask.waitFor({ timeout: 10000 });
      await page.waitForTimeout(500);
      const b = { text: (await ask.innerText()).replace(/\s+/g, ' ') };
      await shot(page, 'exit-live');
      await quit(page, '保存录像并退出');
      b.exitMs = await waitExit(pid, 45000);
      b.tools = ours();
      b.files = listing(outDir);
      const file = b.files.find((f) => /live|master/i.test(f) && !f.startsWith('.dlp-studio') && !/split/.test(f));
      b.probe = file ? probe(path.join(outDir, file.replace(' (hidden)', ''))) : null;
      page = await relaunch();
      b.queueAfter = await st((s) => s.order.length);
      b.rows = await sql(page, 'select', 'SELECT status, title, size_bytes FROM history WHERE url = $1', [url]);
      report.B = b;
      log('RESULT B', JSON.stringify(b));
    }
  } finally {
    await st((s, b) => { for (const t of Object.values(s.tasks)) if (t.url.startsWith(b)) s.cancel(t.id); s.clearFinished(); }, base).catch(() => {});
    await st((s, o) => s.updateSettings(o), original).catch((e) => log('restore failed:', e.message));
    await sql(page, 'execute', 'DELETE FROM history WHERE url LIKE $1', [`${base}%`]).catch((e) => log('rows not deleted:', e));
    liveGen.kill();
    server.close();
    report.toolsEnd = ours();
    fs.writeFileSync(path.join(OUT, 'exit-report.json'), JSON.stringify(report, null, 2));
    log('tools left:', report.toolsEnd.join(' ') || '(none)', '| report in exit-report.json; files left in', tmp);
  }
}

/** Stage 7: a real link with `list=` (default: Gregor Strnisa, CC BY 4.0) becomes a list from the picker, and one video of it syncs.
 * Before that, the playlist's own link opens the new list by itself. */
async function playlist(page) {
  const url = process.argv[3] || 'https://www.youtube.com/watch?v=n0ZqSQFZKnE&list=PLsPW4a25SvddUdEi4VGi_o78ZsOCnRG77';
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-playlist-'));
  const before = { settings: JSON.stringify(await st((s) => s.settings)), n: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n };
  const { queuePresetId, pickFirst } = JSON.parse(before.settings);
  const report = {};
  let listId = null;
  const run = () => st((s, id) => s.runs[s.channelIds[id][0]] ?? { phase: 'idle' }, listId);
  const settle = async (ok, ms = 180000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const r = await run();
      if (ok(r)) return r;
      await page.waitForTimeout(50);
    }
    throw new Error(`the list did not settle: ${JSON.stringify(await run())}`);
  };
  try {
    await st((s) => { s.clearFinished(); s.setView('queue'); return s.updateSettings({ queuePresetId: 'music-compat', pickFirst: true }); });
    const own = page.getByRole('dialog', { name: '新建列表' });
    const pageLink = `https://www.youtube.com/playlist?list=${new URL(url).searchParams.get('list')}`;
    const p0 = Date.now();
    await page.getByLabel('链接').fill(pageLink);
    await page.getByLabel('链接').press('Enter');
    await own.waitFor();
    const opened = Date.now() - p0;
    await page.waitForFunction(() => !!document.querySelector('#nl-name')?.value, null, { timeout: 60000 });
    report.page = { opened, named: Date.now() - p0, name: await own.getByLabel('名字').inputValue(), urls: await own.getByLabel('频道', { exact: true }).inputValue(), cards: await st((s) => s.order.length) };
    await shot(page, 'playlist-page-link');
    await page.keyboard.press('Escape');
    await own.waitFor({ state: 'detached' });

    const t0 = Date.now();
    await st((s, u) => s.addFromText(u), url);
    const picker = page.getByRole('dialog', { name: /^选择规格/ });
    const card = page.locator('article').first();
    await card.getByRole('button', { name: '选择规格', exact: true }).click({ timeout: 60000 });
    const all = picker.getByRole('radio', { name: /^整个播放列表/ });
    await all.waitFor({ timeout: 60000 });
    report.row = { ms: Date.now() - t0, all: await all.innerText().catch(() => null), text: (await picker.innerText()).replace(/\s+/g, ' ').slice(0, 200) };
    await all.click();
    await page.waitForTimeout(400);
    await shot(page, 'playlist-picker');
    await picker.getByRole('button', { name: '新建列表…' }).click();
    const d = page.getByRole('dialog', { name: '新建列表' });
    report.draft = { name: await d.getByLabel('名字').inputValue(), preset: await d.getByLabel('预设').inputValue(), dir: await d.getByLabel('保存到').inputValue(), urls: await d.getByLabel('频道', { exact: true }).inputValue() };
    await shot(page, 'playlist-new-list');
    await d.getByLabel('名字').fill('dlp 播放列表测试');
    await d.getByLabel('保存到').fill(path.join(tmp, 'list'));
    await d.getByRole('button', { name: '创建' }).click();
    await d.waitFor({ state: 'detached' });
    listId = await st((s) => Object.values(s.lists).find((l) => l.name === 'dlp 播放列表测试')?.id ?? null);
    report.after = await st((s) => ({ view: s.view, cards: s.order.length, picking: s.picking ?? null }));
    const checked = await settle((r) => ['checked', 'error'].includes(r.phase));
    report.checked = { phase: checked.phase, channel: await st((s, id) => { const c = s.channels[s.channelIds[id][0]]; return { name: c.name, total: c.total, fresh: c.fresh }; }, listId) };
    log('created:', JSON.stringify(report));
    await st((s, id) => s.syncChannels(s.channelIds[id]), listId);
    await settle((r) => r.i >= 2 || ['done', 'error'].includes(r.phase));
    await page.getByRole('button', { name: '停止' }).click().catch(() => {});
    await settle((r) => ['idle', 'done', 'error'].includes(r.phase));
    await page.waitForTimeout(800);
    await shot(page, 'playlist-synced');
    report.files = listing(path.join(tmp, 'list'));
    report.rows = await sql(page, 'select', 'SELECT status, title, size_bytes, file_path FROM history WHERE list_id = $1', [listId]);
    report.sizes = report.rows.filter((r) => r.file_path).map((r) => [r.size_bytes, fs.statSync(r.file_path).size]);
    log('RESULT', JSON.stringify(report.rows), '| files:', report.files.join(' | '));
  } finally {
    await st((s) => { s.closeNewList(); s.closePicker(); }).catch(() => {});
    await st((s, u) => { for (const t of Object.values(s.tasks)) if (t.url === u) s.cancel(t.id); s.clearFinished(); }, url).catch(() => {});
    if (listId) {
      await st((s, id) => s.deleteList(id), listId).catch((e) => log('list not deleted:', e.message));
      await sql(page, 'execute', 'DELETE FROM history WHERE list_id = $1', [listId]).catch((e) => log('rows not deleted:', e));
    }
    await st((s, o) => s.updateSettings(o), { queuePresetId, pickFirst }).catch((e) => log('restore failed:', e.message));
    report.left = { rows: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n - before.n, lists: await st((s) => Object.keys(s.lists).length), cards: await st((s) => s.order.length), tools: tools(), settingsSame: before.settings === JSON.stringify(await st((s) => s.settings)) };
    fs.writeFileSync(path.join(OUT, 'playlist-report.json'), JSON.stringify(report, null, 2));
    log('left behind:', JSON.stringify(report.left), '| report in playlist-report.json; files left in', tmp);
  }
}

/** Collections on other sites (round10 P1; default: a media.ccc.de conference, CC BY). A: the download finds out, B: the prefetch does,
 * then the list it makes, C: everything into one card, cancelled once the first file is coming in. */
async function album(page) {
  const url = process.argv[3] || 'https://media.ccc.de/c/30c3';
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dlp-album-'));
  const before = { settings: JSON.stringify(await st((s) => s.settings)), n: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n, cards: await st((s) => s.order.length) };
  const old = JSON.parse(before.settings);
  const report = {};
  let listId = null;
  const find = () => st((s, u) => { const t = Object.values(s.tasks).find((x) => x.url === u); return t ? { id: t.id, status: t.status, title: t.meta.title, collection: t.collection, files: t.files.length, stage: t.stage } : null; }, url);
  const until = async (ok, ms = 60000) => {
    const end = Date.now() + ms;
    for (;;) {
      const t = await find();
      if (ok(t)) return t;
      if (Date.now() > end) throw new Error(`the card did not get there: ${JSON.stringify(t)}`);
      await page.waitForTimeout(50);
    }
  };
  const add = async (settings) => {
    await st((s, o) => { s.setView('queue'); return s.updateSettings(o); }, { queuePresetId: 'music-compat', musicDir: tmp, ...settings });
    const t0 = Date.now();
    await st((s, u) => s.addFromText(u), url);
    const t = await until((x) => x?.status === 'awaiting-collection');
    return { ms: Date.now() - t0, ...t, tools: tools(), disk: listing(tmp) };
  };
  const drop = async () => { await st((s, u) => { for (const t of Object.values(s.tasks)) if (t.url === u) s.cancel(t.id); }, url); await until((t) => t === null); };
  try {
    report.A = await add({ pickFirst: false, prefetch: false });
    log('A. the download found out:', JSON.stringify(report.A));
    await shot(page, 'album-asks');
    await drop();

    report.B = await add({ pickFirst: true, prefetch: true });
    log('B. the prefetch found out:', JSON.stringify(report.B));
    const card = page.locator('article[data-status="awaiting-collection"]');
    await card.getByRole('button', { name: '建成列表' }).click();
    const d = page.getByRole('dialog', { name: '新建列表' });
    report.draft = { name: await d.getByLabel('名字').inputValue(), preset: await d.getByLabel('预设').inputValue(), urls: await d.getByLabel('频道', { exact: true }).inputValue() };
    await shot(page, 'album-new-list');
    await d.getByLabel('名字').fill('dlp 合集测试');
    await d.getByLabel('保存到').fill(path.join(tmp, 'list'));
    await d.getByRole('button', { name: '创建' }).click();
    await d.waitFor({ state: 'detached' });
    listId = await st((s) => Object.values(s.lists).find((l) => l.name === 'dlp 合集测试')?.id ?? null);
    const end = Date.now() + 60000;
    const run = () => st((s, id) => { const c = s.channelIds[id][0]; return { phase: s.runs[c]?.phase, total: s.channels[c].total, fresh: s.channels[c].fresh }; }, listId);
    while (!['checked', 'error', 'failed'].includes((report.list = await run()).phase) && Date.now() < end) await page.waitForTimeout(100);
    report.cardLeft = await find();
    log('   as a list:', JSON.stringify(report.draft), JSON.stringify(report.list), 'card:', JSON.stringify(report.cardLeft));

    await add({ pickFirst: false, prefetch: false });
    await card.getByRole('button', { name: '全部下到这里' }).click();
    const t = await until((x) => x?.stage?.kind === 'download' || x?.status !== 'running');
    report.C = { ...t, tools: tools() };
    log('C. everything here:', JSON.stringify(report.C));
    await shot(page, 'album-all-here');
    await drop();
  } finally {
    await st((s) => s.closeNewList()).catch(() => {});
    await drop().catch((e) => log('card not dropped:', e.message));
    if (listId) await st((s, id) => s.deleteList(id), listId).catch((e) => log('list not deleted:', e.message));
    const { queuePresetId, pickFirst, prefetch, musicDir } = old;
    await st((s, o) => s.updateSettings(o), { queuePresetId, pickFirst, prefetch, musicDir }).catch((e) => log('restore failed:', e.message));
    await page.waitForTimeout(500);
    report.left = { rows: (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n - before.n, lists: await st((s) => Object.keys(s.lists).length), cards: (await st((s) => s.order.length)) - before.cards, tools: tools(), disk: listing(tmp), settingsSame: before.settings === JSON.stringify(await st((s) => s.settings)) };
    fs.writeFileSync(path.join(OUT, 'album-report.json'), JSON.stringify(report, null, 2));
    log('left behind:', JSON.stringify(report.left), '| report in album-report.json; files in', tmp);
  }
}

/** The language setting: follows Windows, switches at once, survives a reload, and a failure kept in the database reads in either. */
async function lang(page) {
  const http = require('http');
  const st = (fn, arg) => page.evaluate(`(${fn})(window.__dlp.store.app.getState(), ${JSON.stringify(arg ?? null)})`);
  const set = async (language) => { await st((s, language) => s.updateSettings({ language }), language); await page.waitForTimeout(300); };
  const htmlLang = () => page.evaluate(() => document.documentElement.lang);
  const n = async () => (await sql(page, 'select', 'SELECT count(*) AS n FROM history'))[0].n;
  const before = { language: await st((s) => s.settings.language), n: await n() };
  const server = http.createServer((_, res) => { res.statusCode = 404; res.end(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/watch/gone`;
  const report = { before, windows: pwsh('(Get-UICulture).Name').trim(), navigator: await page.evaluate(() => navigator.language) };
  try {
    await set('system');
    report.system = await htmlLang();
    await set('en');
    await st((s) => s.setView('queue'));
    await st((s, u) => s.addFromText(u), url);
    const card = page.locator('article[data-status="failed"]').filter({ hasText: '127.0.0.1' });
    await card.waitFor({ timeout: 60000 });
    const line = async (l) => (await l.innerText()).replace(/\s+/g, ' ');
    report.cardEn = await line(card);
    await shot(page, 'lang-en');
    await set('zh-Hans');
    report.cardZh = await line(card);
    await shot(page, 'lang-zh');

    await page.waitForTimeout(500);
    report.db = await sql(page, 'select', 'SELECT id, error, error_msg FROM history WHERE url = $1', [url]);
    await page.reload();
    await page.waitForFunction(() => window.__dlp?.store.app.getState().boot === 'ready', null, { timeout: 60000 });
    report.afterReload = await htmlLang();
    await st((s) => s.setView('history'));
    const row = page.locator(`[data-history="${report.db[0].id}"]`);
    await row.waitFor({ timeout: 10000 });
    report.rowZh = await line(row);
    await set('en');
    report.rowEn = await line(row);
    await shot(page, 'lang-history-en');
  } finally {
    server.close();
    await st((s, u) => { for (const t of Object.values(s.tasks)) if (t.url === u) s.cancel(t.id); s.clearFinished(); }, url).catch(() => {});
    await sql(page, 'execute', 'DELETE FROM history WHERE url = $1', [url]).catch((e) => log('row not deleted:', e));
    await set(before.language);
    report.left = { rows: (await n()) - before.n, language: await st((s) => s.settings.language), tools: tools() };
    fs.writeFileSync(path.join(OUT, 'lang-report.json'), JSON.stringify(report, null, 2));
    log(JSON.stringify(report, null, 2));
  }
}

const COMMANDS = { lang, album, exit, playlist, setup, update, pick, paste, m3u8, cmd, persist, sysclose, cc, format, lists, history, presets, platforms, shot: (page) => shot(page, process.argv[3] || 'shot') };

(async () => {
  const cmd = COMMANDS[process.argv[2]];
  if (!cmd) throw new Error(`usage: node scripts/drive-real.cjs <${Object.keys(COMMANDS).join('|')}>`);
  fs.mkdirSync(OUT, { recursive: true });
  const page = await connect();
  log('connected', page.url());
  // The steps find buttons by their Chinese text.
  const language = cmd === lang ? null : await appState(page, (s) => s.settings.language);
  const setLanguage = (p, l) => p.evaluate((language) => window.__dlp.store.app.getState().updateSettings({ language }), l);
  if (language) await setLanguage(page, 'zh-Hans');
  try {
    await cmd(page);
  } finally {
    // Some steps restart the app, so this page may be gone.
    if (language) await setLanguage(page, language).catch(async () => setLanguage(await connect(), language));
  }
  log('screenshots in', OUT);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
