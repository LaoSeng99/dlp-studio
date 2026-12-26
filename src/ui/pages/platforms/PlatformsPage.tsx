import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { type Extractor, filterExtractors, groupByInitial, highlight, INITIALS } from '../../../core/platforms';
import { useT } from '../../../i18n/react';
import { useActions, useApp } from '../../../store/context';
import c from '../../components/Card.module.css';
import { Button } from '../../components/controls';
import { Icon } from '../../components/Icon';
import l from '../../components/layout.module.css';
import { SearchBox } from '../../components/SearchBox';
import { Enter } from '../../motion/Enter';
import s from './PlatformsPage.module.css';

/** mock hybrid.html main#v-platforms */
export function PlatformsPage() {
  const { t } = useT();
  const all = useApp((a) => a.extractors);
  const error = useApp((a) => a.extractorsError);
  const { loadExtractors } = useActions();
  const [q, setQ] = useState('');
  // Typing stays quick while some 1700 names filter behind it.
  const shown = useDeferredValue(q);
  const hits = useMemo(() => filterExtractors(all?.list ?? [], shown), [all, shown]);
  const groups = useMemo(() => groupByInitial(hits), [hits]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => void loadExtractors(), [loadExtractors]);
  useEffect(() => {
    box.current?.scrollTo(0, 0);
  }, [shown]);

  if (!all) return error === null ? <Loading /> : <Failed error={error} />;
  const jump = (initial: string) => {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    box.current?.querySelector(`[data-initial="${initial}"]`)?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
  };
  return (
    <>
      <Enter i={0} className={s.bar}>
        <SearchBox wide label={t('platforms.search')} placeholder={t('platforms.searchPlaceholder')} value={q} onChange={setQ} />
        <span className={s.count}>{shown.trim() ? t('platforms.matched', { matched: hits.length, all: all.list.length }) : t('platforms.total', { count: all.list.length })}</span>
      </Enter>
      <Enter i={1} className={s.note}>
        {t('platforms.note', { version: all.version ?? '' })}
      </Enter>
      <div className={s.wrap}>
        <div ref={box} className={l.scroll}>
          <Enter i={2}>
            {groups.length > 0 ? (
              <div className={`glass ${s.panel}`}>
                {groups.map((g) => (
                  <Group key={g.initial} initial={g.initial} items={g.items} q={shown} />
                ))}
              </div>
            ) : (
              <div className={s.none}>
                {t('platforms.noMatch', { q: shown.trim() })}
                <br />
                {t('platforms.noMatchHint')}
              </div>
            )}
          </Enter>
        </div>
        <Enter i={3} className={s.rail}>
          {INITIALS.map((k) => (
            <button key={k} type="button" aria-label={t('platforms.jump', { initial: k })} disabled={!groups.some((g) => g.initial === k)} onClick={() => jump(k)}>
              {k}
            </button>
          ))}
        </Enter>
      </div>
    </>
  );
}

const Group = memo(function Group({ initial, items, q }: { initial: string; items: Extractor[]; q: string }) {
  const { t } = useT();
  return (
    <section className={s.grp} data-initial={initial} aria-label={initial}>
      <h4>{initial}</h4>
      <div className={s.cols}>
        {items.map((e) => (
          <div key={e.name} className={e.broken ? s.broken : undefined} title={e.broken ? t('platforms.broken', { name: e.name }) : e.name}>
            {highlight(e.name, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
          </div>
        ))}
      </div>
    </section>
  );
});

function Loading() {
  const { t } = useT();
  return (
    <div className={l.qempty}>
      <span className={s.load}>
        <i className={c.mini} />
        {t('platforms.loading')}
      </span>
    </div>
  );
}

function Failed({ error }: { error: string }) {
  const { t } = useT();
  const { loadExtractors } = useActions();
  const [busy, setBusy] = useState(false);
  return (
    <div className={l.qempty}>
      <div className={l.ic}>
        <Icon name="alert" />
      </div>
      <b>{t('platforms.failed')}</b>
      <div role="alert">{error}</div>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void loadExtractors().finally(() => setBusy(false));
        }}
      >
        <Icon name="retry" />
        {t('common.retry')}
      </Button>
    </div>
  );
}
