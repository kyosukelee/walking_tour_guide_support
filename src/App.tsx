import { applyUpdate } from './adapters/pwa/serviceWorker';
import { useApp } from './app/context';
import { useThemeSchedule } from './app/theme';
import { usePage } from './app/router';
import { Home } from './screens/Home';
import { RouteEdit } from './screens/RouteEdit';
import { SettingsScreen, useSwState } from './screens/SettingsScreen';
import { SpotEdit } from './screens/SpotEdit';
import { TourScreen } from './screens/TourScreen';

export default function App() {
  const page = usePage();
  const { t, settings } = useApp();
  const sw = useSwState();
  useThemeSchedule(settings);
  return (
    <>
      {page.name === 'home' && <Home />}
      {page.name === 'route' && <RouteEdit key={page.id} id={page.id} />}
      {page.name === 'spot' && <SpotEdit key={page.id} id={page.id} />}
      {page.name === 'tour' && <TourScreen key={page.id} routeId={page.id} />}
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
