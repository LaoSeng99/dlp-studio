import { motion } from "motion/react";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Backdrop } from "../../ui/shell/Backdrop";
import s from "./FlipBench.module.css";
import { summarize, type Summary } from "./stats";

type Mode = "motion" | "flip";
interface Group { mode: Mode; blur: boolean }
interface Sample { deltas: number[]; anim: boolean[]; hidden: boolean }

const GROUPS: Group[] = [
  { mode: "motion", blur: true },
  { mode: "flip", blur: true },
  { mode: "motion", blur: false },
  { mode: "flip", blur: false },
];
const SCHEDULE = [...GROUPS, ...[...GROUPS].reverse()];
const CARDS = 40;
const LIVE_CARDS = 4;
const SHUFFLE_MS = 1000;
const TICK_MS = 100;
const WARMUP_MS = 2000;
const MEASURE_MS = 15000;
const ANIM_WINDOW_MS = 500;
const DURATION_MS = 320;
const EASE: [number, number, number, number] = [0.2, 0.9, 0.2, 1];
const EASE_CSS = "cubic-bezier(.2,.9,.2,1)";

const DRIFT = new URLSearchParams(location.search).get("drift") === "on";

const label = (g: Group) => `${g.mode} / blur ${g.blur ? "on" : "off"}${DRIFT ? " / drift" : ""}`;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(a: number[], rand: () => number) {
  const b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

function CardBody({ id, pct }: { id: number; pct?: number }) {
  return (
    <div className={s.card}>
      <div className={s.thumb} style={{ "--h": (id * 47) % 360 } as React.CSSProperties}>
        <div className={s.blur} />
        {pct === undefined ? <span className={s.lab}>#{id + 1}</span> : <span className={s.big}>{pct}%</span>}
      </div>
      <div className={s.info}>
        <div className={s.t}>Sample clip {id + 1}</div>
        <div className={s.sub}>local-test · 12:34</div>
        {pct !== undefined && (
          <div className={s.track}>
            <div className={s.fill} style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
    </div>
  );
}

const StaticCard = memo(function StaticCard({ id }: { id: number }) {
  return <CardBody id={id} />;
});

const LiveCard = memo(function LiveCard({ id }: { id: number }) {
  const [pct, setPct] = useState(id * 20);
  useEffect(() => {
    const t = setInterval(() => setPct((p) => (p + 1) % 100), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return <CardBody id={id} pct={pct} />;
});

const Card = ({ id }: { id: number }) => (id < LIVE_CARDS ? <LiveCard id={id} /> : <StaticCard id={id} />);

function Scene({ group, onDone }: { group: Group; onDone: (x: Sample) => void }) {
  const [order, setOrder] = useState(() => Array.from({ length: CARDS }, (_, i) => i));
  const els = useRef(new Map<number, HTMLElement>());
  const firstRects = useRef<Map<number, DOMRect> | null>(null);
  const lastShuffle = useRef(-Infinity);

  useEffect(() => {
    const rand = mulberry32(42);
    const shuffleTimer = setInterval(() => {
      if (group.mode === "flip") {
        const m = new Map<number, DOMRect>();
        els.current.forEach((el, id) => m.set(id, el.getBoundingClientRect()));
        firstRects.current = m;
      }
      lastShuffle.current = performance.now();
      setOrder((o) => shuffled(o, rand));
    }, SHUFFLE_MS);

    const deltas: number[] = [];
    const anim: boolean[] = [];
    let raf = 0;
    let prev = 0;
    let recording = false;
    let hidden = false;
    const loop = (t: number) => {
      if (recording) {
        if (prev) {
          deltas.push(t - prev);
          anim.push(t - lastShuffle.current < ANIM_WINDOW_MS);
        }
        if (document.hidden) hidden = true;
      }
      prev = t;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const startTimer = setTimeout(() => {
      recording = true;
      prev = 0;
    }, WARMUP_MS);
    const stopTimer = setTimeout(() => {
      recording = false;
      onDone({ deltas, anim, hidden });
    }, WARMUP_MS + MEASURE_MS);

    return () => {
      clearInterval(shuffleTimer);
      clearTimeout(startTimer);
      clearTimeout(stopTimer);
      cancelAnimationFrame(raf);
    };
  }, [group, onDone]);

  useLayoutEffect(() => {
    const first = firstRects.current;
    if (!first) return;
    firstRects.current = null;
    const moved: [HTMLElement, number, number][] = [];
    els.current.forEach((el, id) => {
      const a = first.get(id);
      if (!a) return;
      const b = el.getBoundingClientRect();
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (dx || dy) moved.push([el, dx, dy]);
    });
    for (const [el, dx, dy] of moved) {
      el.style.transition = "none";
      el.style.transform = `translate(${dx}px,${dy}px)`;
    }
    void document.body.offsetHeight;
    for (const [el] of moved) {
      el.style.transition = `transform ${DURATION_MS}ms ${EASE_CSS}`;
      el.style.transform = "";
    }
  }, [order]);

  const flipRef = (id: number) => (el: HTMLDivElement | null) => {
    if (el) els.current.set(id, el);
    else els.current.delete(id);
  };

  return (
    <div className={s.scroll}>
      <div className={s.grid}>
        {order.map((id) =>
          group.mode === "motion" ? (
            <motion.div key={id} layout transition={{ duration: DURATION_MS / 1000, ease: EASE }} className={s.slot}>
              <Card id={id} />
            </motion.div>
          ) : (
            <div key={id} ref={flipRef(id)} className={s.slot}>
              <Card id={id} />
            </div>
          ),
        )}
      </div>
    </div>
  );
}

interface Row { group: string; all: Summary; anim: Summary; hidden: boolean }

function aggregate(samples: Sample[]): Row[] {
  return GROUPS.map((g, gi) => {
    const runs = samples.filter((_, i) => SCHEDULE[i] === GROUPS[gi]);
    const deltas = runs.flatMap((r) => r.deltas);
    const anim = runs.flatMap((r) => r.deltas.filter((_, i) => r.anim[i]));
    return { group: label(g), all: summarize(deltas), anim: summarize(anim), hidden: runs.some((r) => r.hidden) };
  });
}

export function FlipBench() {
  const [samples, setSamples] = useState<Sample[]>([]);
  const done = samples.length === SCHEDULE.length;
  const group = SCHEDULE[samples.length];
  const rows = done ? aggregate(samples) : null;
  const onDone = useRef((x: Sample) => setSamples((p) => [...p, x])).current;

  useEffect(() => {
    if (!rows) return;
    const report = new URLSearchParams(location.search).get("report");
    if (!report) return;
    const payload = {
      userAgent: navigator.userAgent,
      devicePixelRatio: devicePixelRatio,
      viewport: [innerWidth, innerHeight],
      schedule: SCHEDULE.map(label),
      perRun: samples.map((x, i) => ({ group: label(SCHEDULE[i]), all: summarize(x.deltas), hidden: x.hidden })),
      rows,
    };
    fetch(report, { method: "POST", body: JSON.stringify(payload) }).catch(() => {});
  }, [done]);

  return (
    <div className={s.bench} data-blur={group?.blur === false ? "off" : "on"}>
      <Backdrop drift={DRIFT} />
      {group && <Scene key={samples.length} group={group} onDone={onDone} />}
      <div className={s.hud}>
        {rows ? (
          <table>
            <thead>
              <tr><th>group</th><th>p50</th><th>p95</th><th>p95 anim</th><th>max</th><th>&gt;20ms anim</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.group}>
                  <td>{r.group}{r.hidden ? " (hidden!)" : ""}</td>
                  <td>{r.all.p50.toFixed(1)}</td>
                  <td>{r.all.p95.toFixed(1)}</td>
                  <td>{r.anim.p95.toFixed(1)}</td>
                  <td>{r.all.max.toFixed(1)}</td>
                  <td>{(r.anim.over20 * 100).toFixed(1)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <span>run {samples.length + 1}/{SCHEDULE.length}: {label(group)}</span>
        )}
      </div>
    </div>
  );
}
