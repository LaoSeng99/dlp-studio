import { MotionConfig } from 'motion/react';
import { useEffect, useLayoutEffect } from 'react';
import { useT } from '../../i18n/react';
import { useActions, useApp } from '../../store/context';
import { Enter } from '../motion/Enter';
import s from './AppShell.module.css';
import { Backdrop } from './Backdrop';
import { CommandSheet } from './CommandSheet';
import { ExitModal } from './ExitModal';
import { Nav } from './Nav';
import { PageHost } from './PageHost';
import { TitleBar } from './TitleBar';
import { Toast } from './Toast';

export function AppShell() {
  const boot = useApp((st) => st.boot);
  const view = useApp((st) => st.view);
  const skin = useApp((st) => st.resolvedSkin);
  const { lang } = useT();
  const { reveal } = useActions();

  // On <html> so anything portaled to body still gets the skin variables.
  useLayoutEffect(() => {
    document.documentElement.dataset.skin = skin;
  }, [skin]);

  useLayoutEffect(() => {
    document.documentElement.lang = lang === 'zh-Hans' ? 'zh-CN' : lang;
  }, [lang]);

  // Show even on error, otherwise a failed boot leaves an invisible window.
  useEffect(() => {
    if (boot !== 'booting') reveal();
  }, [boot, reveal]);

  return (
    <MotionConfig reducedMotion="user">
      <div className={s.win}>
        <Backdrop />
        <TitleBar />
        <div className={s.body}>
          {boot !== 'booting' && view !== 'setup' && <Nav />}
          {boot === 'ready' && <PageHost />}
          {boot === 'error' && <BootError />}
        </div>
        {boot === 'ready' && <CommandSheet />}
        <ExitModal />
        <Toast />
      </div>
    </MotionConfig>
  );
}

function BootError() {
  const message = useApp((st) => st.bootError);
  const { bootstrap } = useActions();
  const { t } = useT();
  return (
    <main className={s.main}>
      <Enter i={0} className={`glass ${s.error}`}>
        <b>{t('window.bootFailed')}</b>
        <pre>{message}</pre>
        <button className={s.retry} onClick={() => bootstrap()}>
          {t('common.retry')}
        </button>
      </Enter>
    </main>
  );
}
