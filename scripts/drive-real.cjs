// Drives the real `npm run tauri dev` window over CDP. See docs/dev-setup.md "真实 App 端到端".
const { chromium } = require('@playwright/test');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const OUT = path.join(__dirname, '..', 'e2e', 'visual', 'out', 'real');
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(6), ...a);
const shot = (page, name) => page.screenshot({ path: path.join(OUT, `${name}.png`) });
const appState = (page, fn) => page.evaluate(`(${fn})(window.__dlp.store.app.getState())`);

async function connect() {
  for (let i = 0; i < 300; i++) {
    try {
      const b = await chromium.connectOverCDP('http://127.0.0.1:9222');
      for (let j = 0; j < 60; j++) {
        const page = b.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('http://localhost:1420'));
        if (page) {
          await page.waitForFunction(() => window.__dlp?.store, null, { timeout: 60000 });
          return page;
        }
        await new Promise((r) => setTimeout(r, 500));
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('no webview on :9222; start tauri dev with WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS');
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
    await page.getByRole('button', { name: '检查更新' }).click();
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
  const original = await appState(page, (s) => s.settings.videoDir);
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
    await page.evaluate((d) => window.__dlp.store.app.getState().updateSettings({ videoDir: d }), original);
    pwsh(clip ? `Set-Clipboard -Value @'\n${clip.replace(/\r?\n$/, '')}\n'@` : 'Set-Clipboard -Value $null');
    server.close();
    log('restored videoDir and clipboard; tmp left at', tmp);
  }
}

const COMMANDS = { setup, update, pick, paste, shot: (page) => shot(page, process.argv[3] || 'shot') };

(async () => {
  const cmd = COMMANDS[process.argv[2]];
  if (!cmd) throw new Error(`usage: node scripts/drive-real.cjs <${Object.keys(COMMANDS).join('|')}>`);
  fs.mkdirSync(OUT, { recursive: true });
  const page = await connect();
  log('connected', page.url());
  await cmd(page);
  log('screenshots in', OUT);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
