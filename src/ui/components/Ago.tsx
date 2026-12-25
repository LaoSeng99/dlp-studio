import { useEffect, useState } from 'react';
import { fmtAgo } from '../../core/fmt';

/** A time in the past, kept current. Only this leaf ticks. */
export function Ago({ at }: { at: number | null }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [at]);
  return at === null ? '从未' : <span title={new Date(at).toLocaleString('zh-CN')}>{fmtAgo(at, now)}</span>;
}
