import { memo, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { type Extractor, filterExtractors, groupByInitial, highlight, INITIALS } from '../../../core/platforms';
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
        <SearchBox wide label="搜索平台" placeholder="搜索平台名" value={q} onChange={setQ} />
        <span className={s.count}>{shown.trim() ? `${hits.length} / ${all.list.length} 个` : `共 ${all.list.length} 个`}</span>
      </Enter>
      <Enter i={1} className={s.note}>
        yt-dlp {all.version} 自带的解析器列表。在列表里不代表一定能下载（可能要登录、有地区限制）。灰色的是 yt-dlp 标注为暂时不可用的。不在列表里的网站，通用解析器有时也能处理，可以直接粘贴试试。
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
                没有找到「{shown.trim()}」
                <br />
                不在列表里的网站，通用解析器有时也能处理，可以直接粘贴链接试试
              </div>
            )}
          </Enter>
        </div>
        <Enter i={3} className={s.rail}>
          {INITIALS.map((k) => (
            <button key={k} type="button" aria-label={`跳到 ${k}`} disabled={!groups.some((g) => g.initial === k)} onClick={() => jump(k)}>
              {k}
            </button>
          ))}
        </Enter>
      </div>
    </>
  );
}

const Group = memo(function Group({ initial, items, q }: { initial: string; items: Extractor[]; q: string }) {
  return (
    <section className={s.grp} data-initial={initial} aria-label={initial}>
      <h4>{initial}</h4>
      <div className={s.cols}>
        {items.map((e) => (
          <div key={e.name} className={e.broken ? s.broken : undefined} title={e.broken ? `${e.name}：yt-dlp 标注为暂时不可用` : e.name}>
            {highlight(e.name, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}
          </div>
        ))}
      </div>
    </section>
  );
});

const Loading = () => (
  <div className={l.qempty}>
    <span className={s.load}>
      <i className={c.mini} />
      正在问 yt-dlp 支持哪些平台
    </span>
  </div>
);

function Failed({ error }: { error: string }) {
  const { loadExtractors } = useActions();
  const [busy, setBusy] = useState(false);
  return (
    <div className={l.qempty}>
      <div className={l.ic}>
        <Icon name="alert" />
      </div>
      <b>没能读取平台列表</b>
      <div role="alert">{error}</div>
      <Button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void loadExtractors().finally(() => setBusy(false));
        }}
      >
        <Icon name="retry" />
        重试
      </Button>
    </div>
  );
}
