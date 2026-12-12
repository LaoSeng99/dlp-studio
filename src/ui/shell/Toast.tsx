import { useState } from 'react';
import { useApp } from '../../store/context';
import s from './Toast.module.css';

export function Toast() {
  const toast = useApp((st) => st.toast);
  // Keep the last text after the toast clears so it fades out instead of going blank first.
  const [text, setText] = useState('');
  if (toast && toast.text !== text) setText(toast.text);
  return (
    <div className={toast ? `glass ${s.toast} ${s.show}` : `glass ${s.toast}`} role="status" aria-live="polite">
      {text}
    </div>
  );
}
