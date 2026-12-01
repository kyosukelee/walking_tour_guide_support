import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { makeT, type Translate } from '../core/i18n';
import type { LocationProvider } from '../core/ports';
import type { Repo } from '../core/repo';
import type { Settings } from '../core/types';

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

interface AppValue {
  repo: Repo;
  location: LocationProvider;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  t: Translate;
  saveStatus: SaveStatus;
  /** 保存処理を渡すと、画面上部の「保存中/保存しました」に反映する */
  track: <T>(p: Promise<T>) => Promise<T>;
}

const Ctx = createContext<AppValue | null>(null);

export function AppProvider(props: {
  repo: Repo;
  location: LocationProvider;
  initialSettings: Settings;
  children: ReactNode;
}) {
  const { repo, location } = props;
  const [settings, setSettings] = useState(props.initialSettings);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const pending = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const track = useCallback(<T,>(p: Promise<T>): Promise<T> => {
    pending.current += 1;
    clearTimeout(timer.current);
    setSaveStatus('saving');
    return p.then(
      (v) => {
        pending.current -= 1;
        if (pending.current === 0) {
          setSaveStatus('saved');
          timer.current = setTimeout(() => setSaveStatus('idle'), 1800);
        }
        return v;
      },
      (e) => {
        pending.current -= 1;
        setSaveStatus('error');
        console.error(e);
        throw e;
      },
    );
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      document.documentElement.lang = next.uiLang;
      await track(repo.saveSettings(next));
    },
    [repo, settings, track],
  );

  const t = useMemo(() => makeT(settings.uiLang), [settings.uiLang]);

  const value = useMemo(
    () => ({ repo, location, settings, updateSettings, t, saveStatus, track }),
    [repo, location, settings, updateSettings, t, saveStatus, track],
  );
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}

export function useApp(): AppValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('AppProvider missing');
  return v;
}
