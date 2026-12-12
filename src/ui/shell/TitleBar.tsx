import { useActions } from '../../store/context';
import s from './TitleBar.module.css';

/** "deep" makes the whole subtree draggable; tauri's drag.js still skips buttons. */
export function TitleBar() {
  const { minimize, toggleMaximize, requestClose } = useActions();
  return (
    <div className={s.tb} data-tauri-drag-region="deep">
      <div className={s.logo} />
      <span className={s.name}>dlp-studio</span>
      <div className={s.sp} />
      <div className={s.wc}>
        <button title="最小化" onClick={() => minimize()}>—</button>
        <button title="最大化" onClick={() => toggleMaximize()}>☐</button>
        <button title="关闭" className={s.close} onClick={() => requestClose()}>✕</button>
      </div>
    </div>
  );
}
