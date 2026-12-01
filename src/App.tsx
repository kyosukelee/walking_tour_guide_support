import { applyUpdate } from './adapters/pwa/serviceWorker';
import { useApp } from './app/context';
import { usePage } from './app/router';
import { Home } from './screens/Home';
import { RouteEdit } from './screens/RouteEdit';
import { SettingsScreen, useSwState } from './screens/SettingsScreen';
import { SpotEdit } from './screens/SpotEdit';

export default function App() {
  const page = usePage();
  const { t } = useApp();
  const sw = useSwState();
  return (
    <>
      {page.name === 'home' && <Home />}
      {page.name === 'route' && <RouteEdit key={page.id} id={page.id} />}
      {page.name === 'spot' && <SpotEdit key={page.id} id={page.id} />}
      {page.name === 'settings' && <SettingsScreen />}
      {sw.updateReady && (
        <div className="update-bar" role="status">
          {t('updateReady')}
          <button type="button" className="btn small" onClick={applyUpdate}>{t('reload')}</button>
        </div>
      )}
    </>
  );
}
