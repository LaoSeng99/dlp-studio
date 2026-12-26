import { useLayoutEffect, useRef } from 'react';
import { type TileState, tileProgress } from '../../../core/deps';
import { LIMITS, type Settings } from '../../../core/settings';
import { useT } from '../../../i18n/react';
import type { Dep } from '../../../shared/events';
import { type Msg, msg } from '../../../shared/msg';
import { useActions, useApp } from '../../../store/context';
import { DEPS, UPDATE_DEP } from '../../../store/slices/deps';
import { Button, OptRow, Seg, Stepper, Toggle } from '../../components/controls';
import { Enter } from '../../motion/Enter';
import s from './SettingsPage.module.css';

const SKINS = [['warm', 'settings.skinWarm'], ['neutral', 'settings.skinNeutral'], ['dark', 'settings.skinDark'], ['system', 'settings.skinSystem']] as const;

/** Each language in its own words, so it can be found from any other. */
const LANGUAGES = [['zh-Hans', '简体中文'], ['en', 'English']] as const;

const DEP_NOTE: Partial<Record<Dep, Msg>> = { 'yt-dlp': msg('settings.ytdlpNote') };

export function SettingsPage() {
  const st = useApp((a) => a.settings);
  const { t } = useT();
  const anchor = useApp((a) => a.anchor);
  const { updateSettings, clearAnchor } = useActions();
  const depsCard = useRef<HTMLElement>(null);
  const set = (patch: Partial<Settings>) => void updateSettings(patch);

  useLayoutEffect(() => {
    if (anchor !== 'deps') return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    depsCard.current?.scrollIntoView({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    clearAnchor();
  }, [anchor, clearAnchor]);

  return (
    <div className={s.set}>
      <Enter i={0}>
        <h2>{t('settings.title')}</h2>
      </Enter>
      <Enter i={1}>
        <section className={`glass ${s.card}`}>
          <h4>{t('settings.download')}</h4>
          <OptRow label={t('settings.downloadLimit')} desc={t('settings.downloadLimitDesc')}>
            <Stepper label={t('settings.downloadLimit')} value={st.downloadLimit} min={LIMITS.downloadLimit[0]} max={LIMITS.downloadLimit[1]} onChange={(v) => set({ downloadLimit: v })} />
          </OptRow>
          <OptRow label={t('settings.prefetchLimit')} desc={t('settings.prefetchLimitDesc')}>
            <Stepper label={t('settings.prefetchLimit')} value={st.prefetchLimit} min={LIMITS.prefetchLimit[0]} max={LIMITS.prefetchLimit[1]} onChange={(v) => set({ prefetchLimit: v })} />
          </OptRow>
          <DirRow label={t('settings.videoDir')} desc={t('settings.videoDirDesc')} field="videoDir" />
          <DirRow label={t('settings.musicDir')} field="musicDir" />
          <OptRow label={t('settings.autoSkip')} desc={t('settings.autoSkipDesc')}>
            <Toggle label={t('settings.autoSkip')} on={st.autoSkipFragments} onChange={(v) => set({ autoSkipFragments: v })} />
          </OptRow>
          <OptRow label={t('settings.notify')} desc={t('settings.notifyDesc')}>
            <Toggle label={t('settings.notify')} on={st.notifyOnDone} onChange={(v) => set({ notifyOnDone: v })} />
          </OptRow>
        </section>
      </Enter>
      <Enter i={2}>
        <section className={`glass ${s.card}`}>
          <h4>{t('settings.appearance')}</h4>
          <OptRow label={t('settings.skin')}>
            <Seg label={t('settings.skin')} value={st.skin} options={SKINS.map(([k, m]) => [k, t(m)] as const)} onChange={(v) => set({ skin: v })} />
          </OptRow>
          <OptRow label={t('settings.language')}>
            <Seg label={t('settings.language')} value={st.language} options={[...LANGUAGES, ['system', t('settings.languageSystem')] as const]} onChange={(v) => set({ language: v })} />
          </OptRow>
        </section>
      </Enter>
      <Enter i={3}>
        <section ref={depsCard} className={`glass ${s.card}`} data-anchor="deps">
          <h4>{t('settings.deps')}</h4>
          {DEPS.map((d) => (
            <DepRow key={d} dep={d} />
          ))}
          <AppRow />
        </section>
      </Enter>
      <Enter i={4}>
        <section className={`glass ${s.card}`}>
          <h4>{t('settings.privacy')}</h4>
          <OptRow label={t('settings.prefetch')} desc={t('settings.prefetchDesc')}>
            <Toggle label={t('settings.prefetch')} on={st.prefetch} onChange={(v) => set({ prefetch: v })} />
          </OptRow>
          <OptRow label={t('settings.clipboard')} desc={t('settings.clipboardDesc')}>
            <span className={s.fixed}>{t('settings.fixed')}</span>
          </OptRow>
        </section>
      </Enter>
    </div>
  );
}

function DirRow({ label, desc, field }: { label: string; desc?: string; field: 'videoDir' | 'musicDir' }) {
  const dir = useApp((a) => a.settings[field]);
  const { pickFolder, updateSettings } = useActions();
  const { t } = useT();
  const change = async () => {
    const picked = await pickFolder(dir);
    if (picked && picked !== dir) await updateSettings({ [field]: picked });
  };
  return (
    <OptRow label={label} desc={desc}>
      <code className={s.path} title={dir}>
        {dir}
      </code>
      <Button variant="soft" onClick={change}>
        {t('common.change')}
      </Button>
    </OptRow>
  );
}

function DepRow({ dep }: { dep: Dep }) {
  const { t, tr } = useT();
  const status = useApp((a) => a.deps[dep].status);
  const desc = [status?.version?.tag, DEP_NOTE[dep]].filter((x) => x !== undefined).map(tr).join(' · ');
  return (
    <OptRow label={dep} desc={desc || undefined}>
      {dep === UPDATE_DEP ? (
        <UpdateControl />
      ) : status?.installed ? (
        <span className={s.ok}>{t('settings.verified')}</span>
      ) : (
        <span className={s.err}>{t('settings.notInstalled')}</span>
      )}
    </OptRow>
  );
}

function AppRow() {
  const { t } = useT();
  const version = useApp((a) => a.appVersion);
  const update = useApp((a) => a.appUpdate);
  const checking = useApp((a) => a.checkingApp);
  const { checkApp, openReleases } = useActions();
  return (
    <OptRow label="dlp-studio" desc={[version, t('settings.appNote')].filter(Boolean).join(' · ')}>
      {update ? (
        <Button onClick={openReleases}>{t('settings.getVersion', { tag: update })}</Button>
      ) : (
        <Button variant="soft" disabled={checking} onClick={() => checkApp()}>
          {t(checking ? 'settings.checking' : 'settings.checkUpdates')}
        </Button>
      )}
    </OptRow>
  );
}

function UpdateControl() {
  const state = useApp((a) => a.updateState);
  const latest = useApp((a) => a.deps[UPDATE_DEP].latest);
  const tile = useApp((a) => a.deps[UPDATE_DEP].tile);
  const { checkUpdates, update } = useActions();
  const { t, tr } = useT();
  switch (state) {
    case 'checking':
      return (
        <Button variant="soft" disabled>
          {t('settings.checking')}
        </Button>
      );
    case 'available':
      return <Button onClick={() => update(UPDATE_DEP)}>{t('settings.updateTo', { tag: latest?.tag ?? '' })}</Button>;
    case 'blocked':
      return <span className={s.wait}>{t('settings.updateWaiting')}</span>;
    case 'updating':
      return <span className={s.wait}>{tr(updatingText(tile))}</span>;
    default:
      return (
        <Button variant="soft" onClick={() => checkUpdates()}>
          {t('settings.checkUpdates')}
        </Button>
      );
  }
}

function updatingText(t: TileState): Msg {
  switch (t.kind) {
    case 'downloading':
      return msg('settings.updating', { percent: Math.round(tileProgress(t) * 100) });
    case 'verifying':
      return msg('settings.updateVerifying');
    case 'extracting':
      return msg('settings.updateReplacing');
    default:
      return msg('settings.updatePreparing');
  }
}
