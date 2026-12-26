import { useEffect, useState } from 'react';
import { fmtAgo } from '../../core/fmt';
import { useT } from '../../i18n/react';

/** A time in the past, kept current. Only this leaf ticks. */
export function Ago({ at }: { at: number | null }) {
  const { t, tr, lang } = useT();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [at]);
  return at === null ? t('common.never') : <span title={new Date(at).toLocaleString(lang)}>{tr(fmtAgo(at, now, lang))}</span>;
}
