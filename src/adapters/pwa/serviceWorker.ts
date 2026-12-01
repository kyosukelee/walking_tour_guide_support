// service worker の登録と更新の知らせ(PWA だけで使う。Expo 版では不要)

type Listener = (s: SwState) => void;
export interface SwState {
  offlineReady: boolean;
  updateReady: boolean;
}

let state: SwState = { offlineReady: false, updateReady: false };
let waiting: ServiceWorker | null = null;
const listeners = new Set<Listener>();

function set(patch: Partial<SwState>) {
  state = { ...state, ...patch };
  listeners.forEach((l) => l(state));
}

export function getSwState(): SwState {
  return state;
}

export function subscribeSw(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function applyUpdate(): void {
  if (!waiting) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function registerServiceWorker(url: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.register(url);
    const track = (sw: ServiceWorker | null) => {
      if (!sw) return;
      const check = () => {
        if (sw.state === 'installed') {
          if (navigator.serviceWorker.controller) {
            waiting = sw;
            set({ updateReady: true });
          } else {
            set({ offlineReady: true });
          }
        }
        if (sw.state === 'activated') set({ offlineReady: true });
      };
      sw.addEventListener('statechange', check);
      check();
    };
    if (reg.waiting && navigator.serviceWorker.controller) {
      waiting = reg.waiting;
      set({ updateReady: true, offlineReady: true });
    }
    if (reg.active) set({ offlineReady: true });
    track(reg.installing);
    reg.addEventListener('updatefound', () => track(reg.installing));
  } catch {
    // 登録できなくてもアプリ自体は動く(オフライン起動ができないだけ)
  }
}
