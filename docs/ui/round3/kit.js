/* round3 静态 mock 构件。样式全部来自 base.css（= round2/hybrid.html 的 CSS），这里只补画廊和少量新元素。 */
const svg = (p, c = '') => `<svg class="ico ${c}" viewBox="0 0 24 24">${p}</svg>`;
const I = {
  check: '<path d="m5 12 5 5 9-10"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>', alert: '<path d="M12 6v8M12 18v.01"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>', play: '<path d="m8 5 11 7-11 7z"/>',
  retry: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  down: '<path d="m6 9 6 6 6-6"/>', link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', code: '<path d="m8 8-4 4 4 4M16 8l4 4-4 4M14 4l-4 16"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>', warn: '<path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17v.01"/>',
  wifioff: '<path d="M2 8.8a15 15 0 0 1 4.2-2.6M9.5 5.2A15 15 0 0 1 22 8.8M5 12.5a10 10 0 0 1 3.4-2M12.6 9.6a10 10 0 0 1 6.4 2.9M8.5 16a5 5 0 0 1 7 0M12 20h.01M3 3l18 18"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', radio: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4M7.8 16.2a6 6 0 0 1 0-8.4M19 5a10 10 0 0 1 0 14M5 19A10 10 0 0 1 5 5"/>',
};
const GRADS = [['#ff9a6b', '#ffd36b'], ['#7b8cff', '#c48bff'], ['#3fc5a0', '#9be27a'], ['#ff7aa8', '#ffb36b'], ['#5ab0ff', '#7be0e0'], ['#b48cff', '#ff8fb1'], ['#ffb05a', '#ff6a6a']];
let SID = 0;
function scene(g) {
  const [a, b] = GRADS[g % GRADS.length], sx = 30 + (g * 37) % 100, id = 'k' + SID++;
  return `<svg class="sc" viewBox="0 0 160 90" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="160" height="90" fill="url(#${id})"/><circle cx="${sx}" cy="30" r="13" fill="#fff" opacity=".55"/><path d="M0 60 Q40 38 80 56 T160 48 V90 H0Z" fill="#000" opacity=".16"/><path d="M0 72 Q50 56 100 70 T160 66 V90 H0Z" fill="#000" opacity=".3"/></svg>`;
}

/* ---------- 外壳 ---------- */
const NAV = [
  ['queue', I.dl, '下载'], ['lists', I.list, '列表'], ['history', I.clock, '历史'],
  ['presets', '<path d="M4 6h16M4 12h10M4 18h6"/>', '预设'],
  ['platforms', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', '支持的平台'],
];
function nav(view, o = {}) {
  const item = ([v, ico, label]) => {
    let tail = '';
    if (v === 'queue' && o.badge) tail = `<span class="b">${o.badge}</span>`;
    if (v === 'lists' && o.listBusy) tail = `<i class="mini" style="margin-left:auto"></i>`;
    return `<div class="ni ${v === view ? 'on' : ''}">${svg(ico)}${label}${tail}</div>`;
  };
  const idx = NAV.findIndex((n) => n[0] === view);
  return `<nav>${NAV.map(item).join('')}<div class="navsep"></div>
    ${idx >= 0 ? `<div id="navind" style="top:${6 + idx * 40 + 11}px"></div>` : ''}
    <div class="ni ${view === 'components' ? 'on' : ''}">${svg('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6H9z"/>')}组件<span class="dot" style="${o.netDot ? 'background:var(--err)' : ''}" title="${o.netDot ? '网络不可用' : '全部最新'}"></span></div>
    <div class="ni ${view === 'settings' ? 'on' : ''}">${svg('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>')}设置</div>
    ${o.navFoot || ''}</nav>`;
}
function frame({ skin = 'dark', view = 'queue', main = '', overlay = '', banner = '', navOpts = {} }) {
  return `<div class="win" data-skin="${skin}">
    <div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
    <div class="tb"><div class="logo"></div><span style="font-weight:600">dlp-studio</span><div class="sp"></div>
      <div class="wc"><span>—</span><span>☐</span><span>✕</span></div></div>
    ${banner}
    <div class="body">${nav(view, navOpts)}<main>${main}</main></div>${overlay}</div>`;
}

/* ---------- 下载页 ---------- */
function queueTop({ pills = true, right = '', bar = '', sub, below = '' } = {}) {
  const p = pills
    ? `<div class="pills"><button>${svg(I.music)}音乐</button><button class="on">${svg(I.film)}视频</button></div>
       <div class="pills"><button class="on">车机兼容</button><button>最高规格</button></div>` : '';
  const s = sub ?? `<span><b>视频·车机兼容</b> · H.264 + AAC，最高 1080p，MP4 · 保存到 <b>视频</b></span>`;
  return `<div class="top"><div class="bar glass">${svg(I.link)}
      <input placeholder="粘贴链接，或在任意位置按 Ctrl+V" value="${bar}">${p}${right}
      <button class="go">下载${svg(I.arrow)}</button></div>
    <div class="subbar">${s}<label class="toggle-pill" style="margin-left:auto"><span class="sw"></span>粘贴后先选规格</label>
      <div class="pill glass" style="margin-left:0">${svg(I.code)}命令</div></div>${below}</div>`;
}
const STAGES = { music: ['解析', '音频', '转换', '完成'], video: ['解析', '视频', '音频', '合并', '完成'] };
function timeline(names, cur, err) {
  return `<div class="tl ${err ? 'err' : ''}">` + names.map((n, i) => {
    const c = cur === 'done' || i < cur ? 'past' : i === cur ? 'cur' : '';
    return `<div class="s ${c}"><div class="dot"></div>${n}</div>`;
  }).join('') + '</div>';
}
const X = `<button class="cb" title="取消">${svg(I.x)}</button>`;
/* t.state: dl | pp | queued | pick | done | error | live | wait */
function card(t) {
  if (t.__raw) return t.__raw;
  const kind = t.kind || 'video', names = t.stages || STAGES[kind];
  let cls = [], img = '', over = '', foot = '', corner = '', cur = 0, err = false;
  if (t.g !== undefined) img = kind === 'music' ? `<div class="blur">${scene(t.g)}</div><div class="cover">${scene(t.g)}</div>` : scene(t.g);
  else { cls.push('ph'); if (t.loading) cls.push('loading'); img = `<div class="phic">${svg(kind === 'music' ? I.music : I.film)}<span>example.com</span></div>`; }
  switch (t.state) {
    case 'dl': cls.push('dim'); over = `<div class="big">${t.pct}<small>%</small></div>`; foot = `<span>${t.speed}</span><span>·</span><span>剩 ${t.eta}</span><span class="sp"></span>${X}`; cur = t.stage ?? 1; break;
    case 'pp': cls.push('dim'); over = `<div class="shimmer"></div><div class="lab">合并中…</div>`; foot = `<span>ffmpeg 处理中，没有百分比</span><span class="sp"></span>${X}`; cur = names.length - 2; break;
    case 'queued': corner = `<span class="q">${svg(I.clock)}排队 #${t.n || 1}</span>`; foot = `<span>等待空位</span><span class="sp"></span><button class="pb soft">规格</button>${X}`; break;
    case 'pick': corner = `<span class="q">${svg(I.clock)}等你选规格</span>`; foot = `<button class="pb">选择规格</button><span class="sp"></span>${X}`; break;
    case 'done': over = `<div class="badge" style="background:var(--ok);animation:none">${svg(I.check)}</div>`; foot = `<button class="pb">${svg(I.play)}打开</button><button class="pb soft">${svg(I.folder)}位置</button>`; cur = 'done'; break;
    case 'error': cls.push('gray'); over = `<div class="badge" style="background:var(--err);animation:none">${svg(I.alert)}</div>`; foot = `<span class="e">${t.err}</span><button class="pb soft">${svg(I.retry)}重试</button>`; err = true; cur = t.stage ?? 0; break;
  }
  if (t.foot !== undefined) foot = t.foot;
  if (t.corner !== undefined) corner = t.corner;
  if (t.over !== undefined) over = t.over;
  if (t.cur !== undefined) cur = t.cur;
  if (t.thumbCls) cls.push(t.thumbCls);
  const title = t.title ? `<div class="t" style="animation:none">${t.title}</div>` : `<div class="t url" style="animation:none">${t.url}</div>`;
  const sub = t.sub ?? ['example.com', t.dur, t.size].filter(Boolean).join(' · ');
  return `<div class="card glass ${err ? 'errc' : ''} ${t.cardCls || ''}" style="animation:none;${t.style || ''}">
    <div class="thumb ${cls.join(' ')}">${img}<span class="chip">${t.chip || '视频·车机'}</span>${t.dur ? `<span class="dur" style="animation:none">${t.dur}</span>` : ''}${corner}${over}</div>
    <div class="info"><div>${title}<div class="sub">${sub}</div></div>${t.noTl ? '' : timeline(names, cur, err)}<div class="foot">${foot}</div></div>${t.extra || ''}</div>`;
}
const SAMPLE = {
  run1: { title: 'Sintel', dur: '14:48', size: '486 MB', g: 1, state: 'dl', pct: 42, speed: '3.1 MiB/s', eta: '1:05', chip: '视频·最高' },
  run2: { title: 'Tears of Steel', dur: '12:14', size: '9.4 MB', g: 4, state: 'pp', chip: '视频·车机' },
  q1: { title: 'Elephants Dream', dur: '10:54', size: '约 301 MB', g: 5, state: 'queued', n: 1 },
  done1: { title: 'Spring', dur: '7:44', size: '7.2 MB', g: 2, kind: 'music', state: 'done', chip: '音乐·车机' },
  err1: { url: 'https://example.com/watch?v=members-only', state: 'error', err: '需要登录才能观看，v1 暂不支持 cookies', sub: 'example.com' },
};
function queueBody({ active = [SAMPLE.run1, SAMPLE.run2, SAMPLE.q1], finished = [SAMPLE.done1], slots = '下载 2/2 · 预取 0/3', before = '' } = {}) {
  return `${before}<div class="scroll">
    <div class="sec">进行中<small>${active.length}</small><span class="r">${slots}</span></div>
    <div class="grid">${active.map(card).join('')}</div>
    ${finished.length ? `<div class="sec">已结束<small>${finished.length}</small><span class="r"><a>清除已完成</a></span></div>
    <div class="grid">${finished.map(card).join('')}</div>` : ''}</div>`;
}
function queuePage(o = {}) { return queueTop(o.top) + queueBody(o.body); }

/* ---------- 菜单、弹层 ---------- */
function menu(items, style = '') {
  return `<div class="hmenu" style="${style}">` + items.map((it) => it === '-' ? '<hr>'
    : typeof it === 'string' ? `<button>${it}</button>`
    : `<button class="${it.danger ? 'danger' : ''}" style="${it.on ? 'background:var(--sel);font-weight:600' : ''}">${it.t}${it.s ? `<small>${it.s}</small>` : ''}</button>`).join('') + '</div>';
}
function modal({ title, sub = '', head = '', body, foot, width = 560, cls = '' }) {
  return `<div class="modal-bg" style="animation:none"><div class="modal ${cls}" style="width:${width}px;animation:none">
    <div class="mh">${head}<div><h3>${title}</h3>${sub ? `<small>${sub}</small>` : ''}</div><button class="cb">${svg(I.x)}</button></div>
    <div class="mbody">${body}</div><div class="mfoot">${foot}</div></div></div>`;
}

/* ---------- 列表页 ---------- */
function chCard(c) {
  const foot = c.foot ?? `<span>上次同步 ${c.last || '昨天'}</span><span class="sp"></span><button class="pb soft">检查</button><button class="pb">同步</button>`;
  return `<div class="card glass ch" style="animation:none;${c.style || ''}">
    <div class="banner">${scene(c.g)}<div class="av">${scene(c.g + 3)}</div></div>
    <div class="info"><div><div class="t" style="animation:none">${c.name}</div><div class="sub" style="font-family:Cascadia Mono,Consolas,monospace">${c.url}</div></div>
      <div class="stats"><div class="stat"><b>${c.total}</b><span>频道共有</span></div><div class="stat"><b>${c.done}</b><span>已下载</span></div><div class="stat new"><b>${c.total - c.done}</b><span>新视频</span></div></div>
      <div class="chst"><span>${c.st || '没有新视频'}</span></div><div class="foot">${foot}</div></div>${c.extra || ''}</div>`;
}
const CHANNELS = [
  { name: 'Blender Studio', url: 'example.com/@blender', total: 214, done: 206, g: 0 },
  { name: 'Open Movie Archive', url: 'example.com/@openmovies', total: 58, done: 58, g: 2 },
  { name: 'CC Music Sessions', url: 'example.com/@ccmusic', total: 131, done: 120, g: 5 },
];
function listsPage({ tabs, headBtns, headExtra = '', channels = CHANNELS.map(chCard), after = '' } = {}) {
  const t = tabs ?? `<button class="ltab on">开放电影<small>3</small></button><button class="ltab">CC 音乐<small>5</small></button><button class="ltab add">${svg(I.plus)}新建列表</button>`;
  const b = headBtns ?? `<button class="pb soft">${svg(I.code)}命令</button><button class="pb soft">检查更新</button><button class="pb">${svg(I.retry)}同步全部</button>`;
  return `<div class="lp-tabs">${t}</div>
    <div class="lhead glass" style="position:relative;overflow:visible;z-index:4"><div style="min-width:0"><h2>开放电影<span class="chip2">视频·最高画质</span></h2>
      <div class="lmeta"><span>保存到 <code>视频\\开放电影\\&lt;上传者&gt;\\&lt;标题&gt;</code></span><span>archive 已记录 <b style="color:var(--ink2)">384</b> 个视频 · 上次同步 昨天 21:40</span></div></div>
      <div class="lact"><div class="lbtns" style="position:relative">${b}</div>
      <label class="chk"><i>${svg(I.check)}</i>重新下载（忽略 archive，只对下一次同步有效）</label></div>${headExtra}</div>
    <div class="scroll"><div class="sec">频道<small>${channels.length}</small><div class="addch glass"><input placeholder="添加频道或播放列表链接"><button>添加</button></div></div>
    <div class="grid">${channels.join('')}</div>${after}</div>`;
}

/* ---------- 预设页 ---------- */
const SCENES = [
  ['music-compat', '音乐·车机兼容', 'AAC，优先拿原生 m4a，拿不到才转码', '-f bestaudio[ext=m4a]/bestaudio -x --audio-format m4a'],
  ['music-best', '音乐·最高音质', '保留原始编码（通常是 Opus）', '-f bestaudio/best -x'],
  ['video-compat', '视频·车机兼容', 'H.264 + AAC，最高 1080p，MP4', '-f bestvideo[vcodec^=avc1][height<=1080]+…'],
  ['video-best', '视频·最高画质', '任意编码，MKV 封装，不转码', '-f bestvideo+bestaudio/best --merge-output-format mkv'],
  ['video-recode', '视频·强制转码', '慢，兼容性最好', '--recode-video mp4'],
];
function tg(label, desc, flag, on) {
  return `<div class="opt2"><div class="ol"><b>${label}</b><span>${desc}</span></div><span class="flag ${on ? '' : 'off'}">${flag}</span><label class="toggle-pill ${on ? 'on' : ''}"><span class="sw"></span></label></div>`;
}
function presetsPage({ head, formatGroup, after = '' }) {
  const list = `<div class="pgh">内置</div>` + SCENES.map(([, n, d]) => `<button class="pli"><b>${n}</b><small>${d}</small></button>`).join('')
    + `<div class="pgh">我的</div><button class="pli on"><b>我的 · 车机 + 字幕</b><small>基于 视频·车机兼容</small></button><button class="pli"><b>我的 · 播客</b><small>基于 音乐·车机兼容</small></button>`;
  const h = head ?? `<h2>我的 · 车机 + 字幕</h2><button class="pb soft" style="margin-left:auto">删除</button>`;
  return `<div class="pg"><div class="plist">${list}</div>
    <div class="peditor glass" style="position:relative"><div class="pe-head">${h}</div>
      <div class="pe-body">${formatGroup}
        <div class="grp"><h4>嵌入到文件里</h4>${tg('元数据', '标题、作者、日期写进文件，媒体库能自动整理', '--embed-metadata', true)}${tg('封面', '把预览图写成文件封面', '--embed-thumbnail', true)}${tg('字幕', '写进视频文件，播放器里能开关', '--embed-subs', true)}</div>${after}</div>
      <div class="pe-cmd"><span>yt-dlp</span><span class="iso">隔离参数 ×11</span><span class="scene">-f</span><span class="scene">bestvideo[vcodec^=avc1][height&lt;=1080]+bestaudio[acodec^=mp4a]/best[ext=mp4]</span><span class="scene">--merge-output-format</span><span class="scene">mp4</span><span>--embed-metadata</span><span>--embed-thumbnail</span><span>--embed-subs</span><span class="url">&lt;url&gt;</span></div></div></div>`;
}

/* ---------- 画廊页 ---------- */
document.head.insertAdjacentHTML('beforeend', `<style>
body{display:block;height:auto;background:#0b0b0e;color:#e8e8ee;padding:28px 36px 80px;font-size:13px}
.gh{max-width:1000px;margin:0 auto 26px}.gh h1{font-size:22px;font-weight:750;margin-bottom:6px}.gh p{color:#a0a0aa;line-height:1.7}
.gh .back{color:#ff8a5c;text-decoration:none;font-size:12px}
.vr{max-width:1000px;margin:0 auto 40px}
.vr h2{font-size:16px;font-weight:700;display:flex;align-items:center;gap:10px;margin-bottom:4px}
.vr h2 .rec{font-size:11px;padding:2px 8px;border-radius:9px;background:#ff8a5c;color:#111}
.vr .d{color:#a0a0aa;line-height:1.7;margin-bottom:12px}
.vr .win{box-shadow:0 20px 60px rgba(0,0,0,.5)}
.notice{margin:0 20px 6px 216px;padding:8px 14px;border-radius:12px;font-size:12.5px;display:flex;align-items:center;gap:8px;flex-shrink:0}
.notice.err{background:color-mix(in srgb,var(--err) 16%,transparent);color:var(--ink)}.notice.err .ico{color:var(--err)}
.notice.acc{background:color-mix(in srgb,var(--accent) 14%,transparent)}.notice.acc .ico{color:var(--accent)}
.notice .pb{margin-left:auto}
.ddbtn{all:unset;cursor:pointer;height:26px;padding:0 10px;border-radius:13px;background:var(--sel);color:var(--ink);font-weight:600;display:inline-flex;align-items:center;gap:6px;font-size:12px}
.ddbtn .ico{width:13px;height:13px}
.live{background:#e5484d!important;color:#fff!important}
.ltab input{all:unset;width:70px;border-bottom:1.5px solid var(--accent)}
.top,.lp-tabs{position:relative;z-index:5}
.bar{position:relative;z-index:2}
.pb,.foot span,.stat b{white-space:nowrap}
.hmenu{color:var(--ink);font-weight:400}
</style>`);
function page(title, intro, variants) {
  document.body.innerHTML = `<div class="gh"><a class="back" href="index.html">← 全部决策点</a><h1>${title}</h1><p>${intro}</p></div>`
    + variants.map((v) => `<section class="vr" id="${v.id}"><h2>${v.id} · ${v.title}${v.rec ? '<span class="rec">推荐</span>' : ''}</h2><div class="d">${v.desc}</div>${v.html}</section>`).join('');
}
