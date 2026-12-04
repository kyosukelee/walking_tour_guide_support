import { useEffect, useRef, useState } from 'react';
import { getSwState, subscribeSw, applyUpdate, type SwState } from '../adapters/pwa/serviceWorker';
import { useApp } from '../app/context';
import { Header } from '../components/Header';
import { LANG_LABEL, type MessageKey } from '../core/i18n';
import { LocationError } from '../adapters/pwa/browserLocation';
import { DEFAULT_SUN_LOCATION, sunDay } from '../core/sun';
import { loadVoices, voicesFor, WebSpeech } from '../adapters/pwa/webSpeech';
import { startPhrase } from '../core/phrases';
import { parseBackup } from '../core/repo';
import { LANGS, THEME_MODES, type Lang, type Settings, type ThemeMode } from '../core/types';

const APP_VERSION = '0.2.0';

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(1)} GB`;
}

export function useSwState(): SwState {
  const [s, setS] = useState(getSwState());
  useEffect(() => subscribeSw(setS), []);
  return s;
}

export function SettingsScreen() {
  const { repo, t, settings, updateSettings, track } = useApp();
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [usage, setUsage] = useState<{ used: number; quota: number } | null>(null);
  const [message, setMessage] = useState<{ text: string; error?: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sw = useSwState();

  useEffect(() => {
    const st = navigator.storage;
    st?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
    st?.estimate?.()
      .then((e) => setUsage({ used: e.usage ?? 0, quota: e.quota ?? 0 }))
      .catch(() => setUsage(null));
  }, []);

  const requestPersist = async () => {
    const ok = await navigator.storage?.persist?.().catch(() => false);
    setPersisted(!!ok);
    if (!ok) setMessage({ text: t('persistDenied'), error: true });
  };

  const exportBackup = async () => {
    const data = await repo.exportAll();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `walking-tour-guide-support-backup-${stamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  const importBackup = async (file: File) => {
    setMessage(null);
    try {
      // 中身を先に確かめてから、読み込むか聞く
      const data = parseBackup(JSON.parse(await file.text()));
      if (!confirm(t('importConfirm'))) return;
      const { routes } = await track(repo.importAll(data));
      setMessage({ text: t('importDone', { n: routes }) });
    } catch {
      setMessage({ text: t('importFailed'), error: true });
    }
  };

  const langSelect = (value: Lang, onChange: (l: Lang) => void, id: string) => (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value as Lang)}>
      {LANGS.map((l) => (
        <option key={l} value={l}>{t(LANG_LABEL[l])}</option>
      ))}
    </select>
  );

  return (
    <>
      <Header title={t('settings')} backHref="#/" />
      <main className="page">
        <section className="panel">
          <div className="field">
            <label htmlFor="ui-lang">{t('uiLanguage')}</label>
            {langSelect(settings.uiLang, (uiLang) => updateSettings({ uiLang }), 'ui-lang')}
          </div>
          <div className="field">
            <label htmlFor="guide-lang">{t('guideLanguage')}</label>
            {langSelect(settings.guideLang, (guideLang) => updateSettings({ guideLang }), 'guide-lang')}
            <p className="help field-help">{t('guideLanguageHelp')}</p>
          </div>
        </section>

        <ThemeSection />

        <SpeechSection />

        <section className="panel">
          <h2>{t('storage')}</h2>
          {persisted !== null && (
            <p className={persisted ? '' : 'muted'}>
              {persisted ? `✓ ${t('storagePersisted')}` : t('storageNotPersisted')}
            </p>
          )}
          {persisted === false && (
            <button type="button" className="btn" onClick={requestPersist}>{t('requestPersist')}</button>
          )}
          {usage && usage.quota > 0 && (
            <p className="small muted">
              {t('storageUsage', { used: formatBytes(usage.used), quota: formatBytes(usage.quota) })}
            </p>
          )}
        </section>

        <section className="panel">
          <h2>{t('backup')}</h2>
          <p className="help">{t('backupHelp')}</p>
          <div className="row wrap">
            <button type="button" className="btn primary" onClick={exportBackup}>{t('exportBackup')}</button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>{t('importBackup')}</button>
            <input
              ref={fileRef}
              type="file"
              accept="application/json,.json"
              hidden
              data-testid="import-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) importBackup(f);
              }}
            />
          </div>
          {message && (
            <p className={message.error ? 'error' : 'success'} role="status">{message.text}</p>
          )}
        </section>

        <section className="panel">
          <h2>{t('about')}</h2>
          <p className="small">{t('version', { v: APP_VERSION })}</p>
          {sw.offlineReady && <p className="small muted">✓ {t('offlineReady')}</p>}
          {sw.updateReady && (
            <p className="small">
              {t('updateReady')}{' '}
              <button type="button" className="btn small" onClick={applyUpdate}>{t('reload')}</button>
            </p>
          )}
        </section>
      </main>
    </>
  );
}

const THEME_LABEL: Record<ThemeMode, MessageKey> = {
  sun: 'themeSun',
  system: 'themeSystem',
  light: 'themeLight',
  dark: 'themeDark',
};

function ThemeSection() {
  const { t, settings, updateSettings, location } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const where = settings.sunLocation ?? DEFAULT_SUN_LOCATION;
  const today = sunDay(new Date(), where);
  const fmt = new Intl.DateTimeFormat(settings.uiLang, { hour: 'numeric', minute: '2-digit' });
  // 暦(国立天文台)と同じく、分は四捨五入で出す
  const time = { format: (d: Date) => fmt.format(new Date(d.getTime() + 30_000)) };
  const date = new Intl.DateTimeFormat(settings.uiLang, { dateStyle: 'medium' });

  const useHere = async () => {
    setBusy(true);
    setError(null);
    try {
      // 日の出・日の入りの計算には大まかな位置で足りる
      const p = await location.locate({ goodEnoughM: 1000, timeoutMs: 10000 });
      await updateSettings({
        sunLocation: { lat: p.lat, lng: p.lng, measuredAt: new Date().toISOString() },
      });
    } catch (e) {
      const code = e instanceof LocationError ? e.code : 'failed';
      setError(t(code === 'denied' ? 'locationDenied' : code === 'unavailable' ? 'locationUnavailable' : 'locationTimeout'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="panel">
      <div className="field">
        <label htmlFor="theme">{t('theme')}</label>
        <select
          id="theme"
          value={settings.theme}
          onChange={(e) => updateSettings({ theme: e.target.value as ThemeMode })}
        >
          {THEME_MODES.map((m) => (
            <option key={m} value={m}>{t(THEME_LABEL[m])}</option>
          ))}
        </select>
      </div>
      {settings.theme === 'sun' && (
        <>
          <p className="help">{t('themeHelp')}</p>
          <p className="sun-times" data-testid="sun-times">
            {today.kind === 'normal'
              ? t('sunToday', { rise: time.format(today.sunrise), set: time.format(today.sunset) })
              : t(today.kind === 'polar-day' ? 'sunPolarDay' : 'sunPolarNight')}
          </p>
          <p className="small muted">
            {settings.sunLocation
              ? t('sunBasisDevice', { date: date.format(new Date(settings.sunLocation.measuredAt)) })
              : t('sunBasisDefault')}
          </p>
          <div className="row wrap">
            <button type="button" className="btn" onClick={useHere} disabled={busy}>
              {busy ? t('locatingStart') : t('sunUseHere')}
            </button>
            {settings.sunLocation && (
              <button type="button" className="btn ghost" onClick={() => updateSettings({ sunLocation: null })}>
                {t('sunUseDefault')}
              </button>
            )}
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </>
      )}
    </section>
  );
}

function SpeechSection() {
  const { t, settings, updateSettings } = useApp();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[] | null>(null);
  const speech = useRef<WebSpeech | null>(null);

  useEffect(() => {
    void loadVoices().then(setVoices);
    return () => speech.current?.cancel();
  }, []);

  if (!WebSpeech.isAvailable()) {
    return (
      <section className="panel">
        <h2>{t('speechSection')}</h2>
        <p className="muted">{t('noSpeech')}</p>
      </section>
    );
  }

  const setVoice = (lang: Lang, patch: Partial<Settings['voices'][Lang]>) =>
    updateSettings({ voices: { ...settings.voices, [lang]: { ...settings.voices[lang], ...patch } } });

  const test = (lang: Lang) => {
    // 最新の設定で読むよう、毎回作り直す
    speech.current?.cancel();
    speech.current = new WebSpeech((l) => settings.voices[l]);
    void speech.current.speak(startPhrase(lang), lang);
  };

  return (
    <section className="panel">
      <h2>{t('speechSection')}</h2>
      {LANGS.map((lang) => {
        const list = voices ? voicesFor(voices, lang) : [];
        const v = settings.voices[lang];
        return (
          <fieldset key={lang} className="field voice-row">
            <legend>{t(LANG_LABEL[lang])}</legend>
            {voices && list.length === 0 ? (
              <p className="warn-box">{t('voiceMissing', { lang: t(LANG_LABEL[lang]) })}</p>
            ) : (
              <div className="field">
                <label htmlFor={`voice-${lang}`}>{t('voice')}</label>
                <select
                  id={`voice-${lang}`}
                  value={v.voiceURI ?? ''}
                  onChange={(e) => setVoice(lang, { voiceURI: e.target.value || null })}
                >
                  <option value="">{t('voiceDefault')}</option>
                  {list.map((x) => (
                    <option key={x.voiceURI} value={x.voiceURI}>{x.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="field">
              <label htmlFor={`rate-${lang}`}>
                {t('speechRate')}: {v.rate.toFixed(1)}
              </label>
              <input
                id={`rate-${lang}`}
                type="range"
                min={0.6}
                max={1.6}
                step={0.1}
                value={v.rate}
                onChange={(e) => setVoice(lang, { rate: Number(e.target.value) })}
              />
            </div>
            <button type="button" className="btn small" onClick={() => test(lang)}>{t('testListen')}</button>
          </fieldset>
        );
      })}
    </section>
  );
}
