import { useApp } from '../app/context';

export function Header(props: { title: string; backHref?: string }) {
  const { t, saveStatus } = useApp();
  return (
    <header className="topbar">
      <div className="topbar-inner">
        {props.backHref ? (
          <a className="icon-btn" href={props.backHref} aria-label={t('back')}>
            <span aria-hidden="true">‹</span>
          </a>
        ) : (
          <span className="logo" aria-hidden="true">◉</span>
        )}
        <h1 className="topbar-title">{props.title}</h1>
        <span className={`save-status ${saveStatus}`} role="status" aria-live="polite">
          {saveStatus === 'saving' ? t('saving')
            : saveStatus === 'saved' ? t('saved')
              : saveStatus === 'error' ? t('saveFailed') : ''}
        </span>
        <a className="icon-btn" href="#/settings" aria-label={t('settings')}>
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              fill="currentColor"
              d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7 7 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7 7 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"
              transform="translate(-1 0)"
            />
          </svg>
        </a>
      </div>
    </header>
  );
}

export function NotFound() {
  const { t } = useApp();
  return (
    <>
      <Header title={t('appName')} backHref="#/" />
      <main className="page">
        <p>{t('notFound')}</p>
        <a className="btn" href="#/">{t('goHome')}</a>
      </main>
    </>
  );
}

export function Loading() {
  const { t } = useApp();
  return <main className="page muted">{t('loading')}</main>;
}
