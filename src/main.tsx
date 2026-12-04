import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserLocation } from './adapters/pwa/browserLocation';
import { DB_NAME, IndexedDbStorage } from './adapters/pwa/indexedDbStorage';
import { registerServiceWorker } from './adapters/pwa/serviceWorker';
import App from './App';
import { AppProvider } from './app/context';
import { detectLang } from './core/i18n';
import { Repo } from './core/repo';
import { applyTheme, resolveTheme } from './app/theme';
import './index.css';

async function boot() {
  const root = createRoot(document.getElementById('root')!);
  try {
    // 公開デモは本番と同じドメイン(GitHub Pages)に置くため、保存先を分ける
    const demo = import.meta.env.VITE_DEMO === '1';
    const storage = await IndexedDbStorage.open(undefined, demo ? `${DB_NAME}-demo` : DB_NAME);
    const repo = new Repo(storage);
    if (import.meta.env.VITE_DEMO === '1') {
      const { seedDemo } = await import('./demo');
      await seedDemo(repo);
    }
    const settings = await repo.getSettings(detectLang(navigator.languages ?? [navigator.language]));
    document.documentElement.lang = settings.uiLang;
    // 描画の前に明るさを当てて、一瞬白く光るのを防ぐ
    applyTheme(resolveTheme(settings, new Date()).theme);
    root.render(
      <StrictMode>
        <AppProvider repo={repo} location={new BrowserLocation()} initialSettings={settings}>
          <App />
        </AppProvider>
      </StrictMode>,
    );
  } catch (e) {
    console.error(e);
    root.render(
      <main className="page">
        <h1>Walking Tour Guide Support</h1>
        <p className="error">
          この端末のブラウザでは保存領域(IndexedDB)を開けませんでした。プライベートブラウズを解除するか、別のブラウザで開いてください。
        </p>
        <p className="error" lang="en">Could not open on-device storage (IndexedDB). Turn off private browsing or try another browser.</p>
      </main>,
    );
  }
  if (import.meta.env.PROD) registerServiceWorker('./sw.js');
}

boot();
