import { useEffect, useRef, useState } from 'react';
import { getSwState, subscribeSw, applyUpdate, type SwState } from '../adapters/pwa/serviceWorker';
import { useApp } from '../app/context';
import { Header } from '../components/Header';
import { LANG_LABEL } from '../core/i18n';
import { parseBackup } from '../core/repo';
import { LANGS, type Lang } from '../core/types';

const APP_VERSION = '0.1.0';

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
    a.download = `tour-guide-support-backup-${stamp}.json`;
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
            <div className="field-hint muted">{t('guideLanguageHelp')}</div>
          </div>
        </section>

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
