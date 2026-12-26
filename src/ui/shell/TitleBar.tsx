import { useT } from '../../i18n/react';
import { useActions } from '../../store/context';
import s from './TitleBar.module.css';

/** "deep" makes the whole subtree draggable; tauri's drag.js still skips buttons. */
export function TitleBar() {
  const { minimize, toggleMaximize, requestClose } = useActions();
  const { t } = useT();
  return (
    <div className={s.tb} data-tauri-drag-region="deep">
      <div className={s.logo} />
      <span className={s.name}>dlp-studio</span>
      <div className={s.sp} />
      <div className={s.wc}>
        <button title={t('window.minimize')} onClick={() => minimize()}>—</button>
        <button title={t('window.maximize')} onClick={() => toggleMaximize()}>☐</button>
        <button title={t('common.close')} className={s.close} onClick={() => requestClose()}>✕</button>
      </div>
    </div>
  );
}
