import './styles/tokens.css';
import './styles/keyframes.css';
import './styles/global.css';

export default function App() {
  return (
    <main style={{ height: '100%' }}>
      <div data-tauri-drag-region style={{ height: 40 }} />
      <div className="glass" style={{ margin: 20, padding: 20, borderRadius: 'var(--r-card)' }}>dlp-studio</div>
    </main>
  );
}
