import './styles/tokens.css';
import './styles/keyframes.css';
import './styles/global.css';
import { useEffect, useLayoutEffect } from 'react';
import { useActions, useApp } from '../store/context';

export default function App() {
  const boot = useApp((s) => s.boot);
  const bootError = useApp((s) => s.bootError);
  const view = useApp((s) => s.view);
  const skin = useApp((s) => s.resolvedSkin);
  const { reveal } = useActions();

  useLayoutEffect(() => {
    document.documentElement.dataset.skin = skin;
  }, [skin]);

  // Show even on error, otherwise a failed boot leaves an invisible window.
  useEffect(() => {
    if (boot !== 'booting') reveal();
  }, [boot, reveal]);

  return (
    <main style={{ height: '100%' }}>
      <div data-tauri-drag-region style={{ height: 40 }} />
      <div className="glass" style={{ margin: 20, padding: 20, borderRadius: 'var(--r-card)' }}>
        dlp-studio · {boot} · {view}
        {bootError && <pre style={{ color: 'var(--err)', marginTop: 8, whiteSpace: 'pre-wrap' }}>{bootError}</pre>}
      </div>
    </main>
  );
}
