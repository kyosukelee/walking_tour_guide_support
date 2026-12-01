import { useApp } from '../app/context';
import { go, href } from '../app/router';
import { useLoad } from '../app/useLoad';
import { Header, Loading } from '../components/Header';
import { pickName } from '../core/repo';

export function Home() {
  const { repo, t, settings, track } = useApp();
  const { data } = useLoad(() => repo.listRoutes(), [repo]);
  const fmt = new Intl.DateTimeFormat(settings.uiLang, { dateStyle: 'medium', timeStyle: 'short' });

  const create = async () => {
    const r = await track(repo.createRoute());
    go({ name: 'route', id: r.id });
  };

  return (
    <>
      <Header title={t('appName')} />
      {!data ? (
        <Loading />
      ) : (
        <main className="page">
          <div className="section-head">
            <h2>{t('routes')}</h2>
          </div>
          {data.length === 0 ? (
            <p className="empty">{t('noRoutes')}</p>
          ) : (
            <ul className="cards">
              {data.map(({ route, spotCount, turnCount }) => (
                <li key={route.id}>
                  <a className="card" href={href({ name: 'route', id: route.id })}>
                    <span className="card-title">
                      {pickName(route.name, settings.uiLang) || t('untitledRoute')}
                    </span>
                    <span className="card-meta">
                      {t('routeMeta', {
                        spots: spotCount,
                        turns: turnCount,
                        minutes: route.plannedMinutes,
                      })}
                    </span>
                    <span className="card-meta small">
                      {t('updatedAt', { date: fmt.format(new Date(route.updatedAt)) })}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn primary block" onClick={create}>
            {t('newRoute')}
          </button>
          <p className="note">{t('offlineNote')}</p>
          {import.meta.env.VITE_DEMO === '1' && <p className="note demo-note">{t('demoNote')}</p>}
        </main>
      )}
    </>
  );
}
