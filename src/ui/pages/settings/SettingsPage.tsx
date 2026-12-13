import { useLayoutEffect, useRef } from 'react';
import { LIMITS, type Settings } from '../../../core/settings';
import type { Dep } from '../../../shared/events';
import { useActions, useApp } from '../../../store/context';
import { DEPS } from '../../../store/slices/deps';
import { Button, OptRow, Seg, Stepper, Toggle } from '../../components/controls';
import { Enter } from '../../motion/Enter';
import s from './SettingsPage.module.css';

const SKINS = [['warm', '暖色'], ['neutral', '中性'], ['dark', '深色'], ['system', '跟随系统']] as const;

const DEP_NOTE: Partial<Record<Dep, string>> = {
  'yt-dlp': '有新版本时提醒。下载进行中不能更新，队列空闲后才替换',
};

export function SettingsPage() {
  const st = useApp((a) => a.settings);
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
        <h2>设置</h2>
      </Enter>
      <Enter i={1}>
        <section className={`glass ${s.card}`}>
          <h4>下载</h4>
          <OptRow label="同时下载" desc="同时运行几个 yt-dlp。列表同步也占这些名额">
            <Stepper label="同时下载" value={st.downloadLimit} min={LIMITS.downloadLimit[0]} max={LIMITS.downloadLimit[1]} onChange={(v) => set({ downloadLimit: v })} />
          </OptRow>
          <OptRow label="同时获取预览" desc="粘贴后后台跑 -J 取标题和预览图，不占下载名额">
            <Stepper label="同时获取预览" value={st.prefetchLimit} min={LIMITS.prefetchLimit[0]} max={LIMITS.prefetchLimit[1]} onChange={(v) => set({ prefetchLimit: v })} />
          </OptRow>
          <DirRow label="视频保存到" desc="粘贴即下载的默认位置。列表有自己的位置" field="videoDir" />
          <DirRow label="音乐保存到" field="musicDir" />
          <OptRow label="下载完成后通知" desc="Windows 系统通知">
            <Toggle label="下载完成后通知" on={st.notifyOnDone} onChange={(v) => set({ notifyOnDone: v })} />
          </OptRow>
        </section>
      </Enter>
      <Enter i={2}>
        <section className={`glass ${s.card}`}>
          <h4>外观</h4>
          <OptRow label="皮肤">
            <Seg label="皮肤" value={st.skin} options={SKINS} onChange={(v) => set({ skin: v })} />
          </OptRow>
        </section>
      </Enter>
      <Enter i={3}>
        <section ref={depsCard} className={`glass ${s.card}`} data-anchor="deps">
          <h4>组件</h4>
          {DEPS.map((d) => (
            <DepRow key={d} dep={d} />
          ))}
        </section>
      </Enter>
      <Enter i={4}>
        <section className={`glass ${s.card}`}>
          <h4>隐私</h4>
          <OptRow label="粘贴后预取信息" desc="关掉后排队中的任务只显示链接，开始下载时才有标题和预览图">
            <Toggle label="粘贴后预取信息" on={st.prefetch} onChange={(v) => set({ prefetch: v })} />
          </OptRow>
          <OptRow label="剪贴板" desc="只在 App 窗口里按 Ctrl+V 时读取，不监听全局剪贴板">
            <span className={s.fixed}>固定</span>
          </OptRow>
        </section>
      </Enter>
    </div>
  );
}

function DirRow({ label, desc, field }: { label: string; desc?: string; field: 'videoDir' | 'musicDir' }) {
  const dir = useApp((a) => a.settings[field]);
  const { pickFolder, updateSettings } = useActions();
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
        更改
      </Button>
    </OptRow>
  );
}

function DepRow({ dep }: { dep: Dep }) {
  const status = useApp((a) => a.deps[dep].status);
  const version = status?.version?.tag;
  const desc = [version, DEP_NOTE[dep]].filter(Boolean).join(' · ');
  return (
    <OptRow label={dep} desc={desc || undefined}>
      {status?.installed ? <span className={s.ok}>已校验</span> : <span className={s.err}>未安装</span>}
    </OptRow>
  );
}

