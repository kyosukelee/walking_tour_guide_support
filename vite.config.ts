import { createHash } from 'node:crypto';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * service worker をビルド時に作る。
 * ビルドで出たファイルをすべて先にキャッシュし、2回目以降は電波がなくても開けるようにする。
 */
function serviceWorker(): Plugin {
  return {
    name: 'walking-tour-guide-support-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((f) => !f.endsWith('.map'));
      const extra = ['manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
      const precache = ['./', ...[...files, ...extra].map((f) => `./${f}`)];
      const version = createHash('sha256').update(precache.join('|')).digest('hex').slice(0, 12);
      const source = `// ビルド時に自動生成。手で編集しない
const CACHE = 'walking-tour-guide-support-${version}';
const PRECACHE = ${JSON.stringify(precache)};

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll(PRECACHE.map((p) => new Request(new URL(p, self.registration.scope), { cache: 'reload' }))),
    ),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('walking-tour-guide-support-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  if (req.mode === 'navigate') {
    // 画面はキャッシュから即座に出す(圏外でも開ける)
    const index = new URL('./', self.registration.scope).href;
    event.respondWith(caches.match(index).then((hit) => hit || fetch(req)));
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) =>
      hit ||
      fetch(req).then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }),
    ),
  );
});
`;
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

/** 公開デモ(npm run build:demo)は検索エンジンに出さない */
function noindexInDemo(mode: string): Plugin {
  return {
    name: 'walking-tour-guide-support-noindex',
    transformIndexHtml: (html) =>
      mode === 'demo' ? html.replace('<head>', '<head>\n    <meta name="robots" content="noindex" />') : html,
  };
}

export default defineConfig(({ mode }) => ({
  // GitHub Pages のサブパスや別ドメインでもそのまま動くよう相対パスにする
  base: './',
  plugins: [react(), serviceWorker(), noindexInDemo(mode)],
  build: { outDir: mode === 'demo' ? 'dist-demo' : 'dist' },
}));
