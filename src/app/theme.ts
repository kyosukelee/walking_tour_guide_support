// 画面の明るさの切り替え(日の出・日の入り、端末の設定、固定)
import { useEffect } from 'react';
import { DEFAULT_SUN_LOCATION, sunState } from '../core/sun';
import type { Settings } from '../core/types';

export type AppliedTheme = 'light' | 'dark' | null; // null = 端末の設定に任せる

/** 今の明るさと、次に見直す時刻 */
export function resolveTheme(settings: Pick<Settings, 'theme' | 'sunLocation'>, now: Date) {
  switch (settings.theme) {
    case 'light':
    case 'dark':
      return { theme: settings.theme as AppliedTheme, next: null };
    case 'system':
      return { theme: null as AppliedTheme, next: null };
    default: {
      const s = sunState(now, settings.sunLocation ?? DEFAULT_SUN_LOCATION);
      return { theme: (s.dark ? 'dark' : 'light') as AppliedTheme, next: s.next };
    }
  }
}

const BAR_COLOR = { light: '#c2410c', dark: '#241d19' };

export function applyTheme(theme: AppliedTheme): void {
  const root = document.documentElement;
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
  const dark = theme === 'dark' || (theme === null && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? BAR_COLOR.dark : BAR_COLOR.light);
}

/** 最長でもこの間隔で見直す(端末のスリープや時計の変更に備える) */
const MAX_WAIT_MS = 15 * 60_000;

/** 設定に従って明るさを当て、日の出・日の入りの時刻に切り替える */
export function useThemeSchedule(settings: Pick<Settings, 'theme' | 'sunLocation'>): void {
  const { theme, sunLocation } = settings;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      clearTimeout(timer);
      const now = new Date();
      const r = resolveTheme({ theme, sunLocation }, now);
      applyTheme(r.theme);
      if (r.next) {
        const wait = Math.min(Math.max(r.next.getTime() - now.getTime() + 1000, 1000), MAX_WAIT_MS);
        timer = setTimeout(tick, wait);
      }
    };
    tick();
    // 画面を開き直したときにも見直す
    const onVisible = () => document.visibilityState === 'visible' && tick();
    document.addEventListener('visibilitychange', onVisible);
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', tick);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      mq.removeEventListener('change', tick);
    };
  }, [theme, sunLocation]);
}
