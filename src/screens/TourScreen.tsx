import { useEffect, useMemo, useRef, useState } from 'react';
import { LocationError } from '../adapters/pwa/browserLocation';
import { WebChime } from '../adapters/pwa/webChime';
import { loadVoices, voicesFor, WebSpeech } from '../adapters/pwa/webSpeech';
import { useApp } from '../app/context';
import { go, href } from '../app/router';
import { TourSession, type TourSnapshot } from '../app/tourSession';
import { useLoad } from '../app/useLoad';
import { Header, Loading, NotFound } from '../components/Header';
import { buildGuideItems } from '../core/guidance';
import { LANG_LABEL } from '../core/i18n';
import { startPhrase } from '../core/phrases';
import { pickName } from '../core/repo';
import { LANGS, type Lang, type Talk } from '../core/types';

const SIM_SPEEDS = [1, 5, 10, 20];

export function TourScreen(props: { routeId: string }) {
  const { repo, t, settings } = useApp();
  const [session, setSession] = useState<TourSession | null>(null);
  // 画面を離れたら(戻るボタンなど)ツアーを止める
  useEffect(() => () => session?.stop(), [session]);

  const { data, error } = useLoad(async () => {
    const route = await repo.getRoute(props.routeId);
    if (!route) return null;
    const seq = await repo.getSequence(route.id);
    const talks = new Map<string, Talk[]>();
    for (const e of seq) if (e.kind === 'spot') talks.set(e.item.id, await repo.listTalks(e.item.id));
    return { route, seq, talks };
  }, [repo, props.routeId]);

  if (error || data === null) return <NotFound />;
  if (!data) return <Loading />;
  const routeName = pickName(data.route.name, settings.uiLang) || t('untitledRoute');

  if (session) {
    return (
      <TourRunning
        session={session}
        routeName={routeName}
        onEnd={() => {
          session.stop();
          setSession(null);
          go({ name: 'route', id: data.route.id }, true);
        }}
      />
    );
  }
  return (
    <TourCheck
      routeId={data.route.id}
      routeName={routeName}
      seq={data.seq}
      talks={data.talks}
      onStart={(s) => setSession(s)}
    />
  );
}

// ---------- 開始前チェック ----------

function TourCheck(props: {
  routeId: string;
  routeName: string;
  seq: Awaited<ReturnType<ReturnType<typeof useApp>['repo']['getSequence']>>;
  talks: Map<string, Talk[]>;
  onStart: (s: TourSession) => void;
}) {
  const { t, settings, updateSettings, location } = useApp();
  const lang = settings.guideLang;
  const langName = t(LANG_LABEL[lang]);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[] | null>(null);
  const [fix, setFix] = useState<string | null>(null);
  const [fixError, setFixError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [simulate, setSimulate] = useState(false);
  const [simX, setSimX] = useState(10);
  const [starting, setStarting] = useState(false);
  const test = useRef<{ speech: WebSpeech; chime: WebChime } | null>(null);

  useEffect(() => {
    void loadVoices().then(setVoices);
    return () => test.current?.chime.close();
  }, []);

  const { items, withoutPosition } = useMemo(
    () => buildGuideItems(props.seq, props.talks, lang),
    [props.seq, props.talks, lang],
  );
  const spots = items.filter((i) => i.kind === 'spot').length;
  const turns = items.length - spots;
  const skippedNames = props.seq
    .filter((e) => withoutPosition.includes(e.item.id))
    .map((e) =>
      e.kind === 'spot' ? pickName(e.item.name, settings.uiLang) || t('untitledSpot') : t('turnLabel'),
    );
  const langVoices = voices ? voicesFor(voices, lang) : [];
  const chosenVoice =
    langVoices.find((v) => v.voiceURI === settings.voices[lang].voiceURI) ?? langVoices[0] ?? null;

  const testListen = async () => {
    if (!test.current) {
      test.current = { speech: new WebSpeech((l) => settings.voices[l]), chime: new WebChime() };
    }
    await test.current.chime.unlock();
    await test.current.chime.play('arrive');
    await test.current.speech.speak(startPhrase(lang), lang);
  };

  const checkLocation = async () => {
    setLocating(true);
    setFixError(null);
    try {
      const p = await location.locate({ goodEnoughM: 20, timeoutMs: 12000 });
      setFix(t('locationOk', { m: Math.round(p.accuracyM) }));
    } catch (e) {
      const code = e instanceof LocationError ? e.code : 'failed';
      setFixError(t(code === 'denied' ? 'locationDenied' : code === 'unavailable' ? 'locationUnavailable' : 'locationTimeout'));
    } finally {
      setLocating(false);
    }
  };

  const start = async () => {
    setStarting(true);
    test.current?.chime.close();
    test.current = null;
    const session = new TourSession({
      items,
      lang,
      settings,
      routeName: props.routeName,
      simulateMultiplier: simulate ? simX : null,
    });
    try {
      await session.start();
      props.onStart(session);
    } catch (e) {
      console.error(e);
      session.stop();
      setStarting(false);
    }
  };

  return (
    <>
      <Header title={t('tourCheck')} backHref={href({ name: 'route', id: props.routeId })} />
      <main className="page">
        <p className="crumb">{props.routeName}</p>

        <section className="panel">
          <div className="field">
            <label htmlFor="tour-lang">{t('guideLanguage')}</label>
            <select
              id="tour-lang"
              value={lang}
              onChange={(e) => updateSettings({ guideLang: e.target.value as Lang })}
            >
              {LANGS.map((l) => (
                <option key={l} value={l}>{t(LANG_LABEL[l])}</option>
              ))}
            </select>
          </div>
          {!WebSpeech.isAvailable() ? (
            <p className="error">{t('noSpeech')}</p>
          ) : voices && langVoices.length === 0 ? (
            <p className="warn-box" data-testid="voice-missing">{t('voiceMissing', { lang: langName })}</p>
          ) : (
            <p className="small muted">
              {t('guideVoice', { lang: langName })}: {chosenVoice ? chosenVoice.name : t('voiceDefault')}
            </p>
          )}
          <div className="row wrap">
            <button type="button" className="btn" onClick={testListen}>{t('testListen')}</button>
          </div>
          <p className="help field-help">{t('testListenHelp')}</p>
        </section>

        <section className="panel">
          <p data-testid="tour-items">{t('tourItems', { spots, turns })}</p>
          {withoutPosition.length > 0 && (
            <p className="warn-box">
              {t('tourSkipped', { n: withoutPosition.length, names: skippedNames.join('、') })}
            </p>
          )}
          {!simulate && (
            <>
              <div className="row wrap">
                <button type="button" className="btn" onClick={checkLocation} disabled={locating}>
                  {locating ? t('locatingStart') : t('checkLocation')}
                </button>
              </div>
              {fix && <p className="success small">{fix}</p>}
              {fixError && <p className="error small">{fixError}</p>}
            </>
          )}
        </section>

        <section className="panel">
          <Toggle
            id="one-ear"
            label={t('oneEar')}
            help={t('oneEarHelp')}
            checked={settings.oneEar}
            onChange={(oneEar) => updateSettings({ oneEar })}
          />
          <Toggle
            id="auto-points"
            label={t('autoPoints')}
            help={t('autoPointsHelp')}
            checked={settings.autoReadPoints}
            onChange={(autoReadPoints) => updateSettings({ autoReadPoints })}
          />
          <Toggle
            id="simulate"
            label={t('simulate')}
            help={t('simulateHelp')}
            checked={simulate}
            onChange={setSimulate}
          />
          {simulate && (
            <div className="field">
              <label htmlFor="sim-speed">{t('simSpeed')}</label>
              <select id="sim-speed" value={simX} onChange={(e) => setSimX(Number(e.target.value))}>
                {SIM_SPEEDS.map((x) => (
                  <option key={x} value={x}>{x === 1 ? t('speedReal') : t('speedTimes', { n: x })}</option>
                ))}
              </select>
            </div>
          )}
        </section>

        {items.length === 0 ? (
          <p className="error">{t('tourNoItems')}</p>
        ) : (
          <button type="button" className="btn primary block big" onClick={start} disabled={starting}>
            {t('start')}
          </button>
        )}
        <p className="note">{settings.oneEar ? t('earbudsOne') : t('earbudsTwo')}</p>
      </main>
    </>
  );
}

function Toggle(props: {
  id: string;
  label: string;
  help: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="toggle">
      <label htmlFor={props.id}>
        <input
          id={props.id}
          type="checkbox"
          checked={props.checked}
          onChange={(e) => props.onChange(e.target.checked)}
        />
        <span>{props.label}</span>
      </label>
      <p className="help">{props.help}</p>
    </div>
  );
}

// ---------- ツアー中 ----------

function TourRunning(props: { session: TourSession; routeName: string; onEnd: () => void }) {
  const { t, settings } = useApp();
  const { session } = props;
  const [snap, setSnap] = useState<TourSnapshot>(() => session.snapshot());
  const [dim, setDim] = useState(false);

  useEffect(() => session.listen(setSnap), [session]);

  const g = snap.guidance;
  const a = snap.announcer;
  const end = () => {
    if (confirm(t('confirmEndTour'))) props.onEnd();
  };

  if (dim) {
    return (
      <button type="button" className="dim-overlay" onClick={() => setDim(false)} aria-label={t('dimHint')}>
        <span>{t('dimHint')}</span>
      </button>
    );
  }

  return (
    <div className="tour-running">
      <header className="tour-top">
        <span className="tour-title">{props.routeName}</span>
        <span className="badge">{session.simulated ? t('simRunning') : t('tourRunning')}</span>
      </header>
      <main className="tour-main">
        {a.outputLost && (
          <div className="warn-box" role="alert" data-testid="output-lost">
            <p>{t('outputLost')}</p>
            <button type="button" className="btn" onClick={() => void session.resumeOutput()}>
              {t('resume')}
            </button>
          </div>
        )}
        {snap.gpsError && <p className="warn-box" role="alert">{t('gpsError')}</p>}

        <section className="tour-card" data-testid="tour-card">
          {g.current ? (
            <>
              <span className="tour-label">{t('atStop')}</span>
              <span className="tour-name">{g.current.name}</span>
              {g.current.points.length > 0 && (
                <span className="tour-sub">
                  {t('pointsProgress', { read: g.pointsRead, total: g.current.points.length })}
                </span>
              )}
            </>
          ) : g.nextStop ? (
            <>
              <span className="tour-label">{t('nextStop')}</span>
              <span className="tour-name">{g.nextStop.name}</span>
              <span className="tour-sub">
                {g.distanceToNextStopM !== null
                  ? t('distanceTo', { m: g.distanceToNextStopM })
                  : g.lowAccuracy
                    ? t('lowAccuracy')
                    : t('waitingFix')}
              </span>
            </>
          ) : (
            <span className="tour-name">{t('allDone')}</span>
          )}
        </section>

        <p className="tour-last" data-testid="last-spoken">
          <span className="tour-label">{t('lastSpoken')}</span>
          <span>{(a.speaking ?? a.last)?.text ?? '—'}</span>
        </p>

        <div className="tour-buttons">
          <button type="button" className="tbtn main" onClick={() => session.command('primary')}>
            {t('cmdPrimary')}
          </button>
          <button type="button" className="tbtn" onClick={() => session.command('repeat')}>
            {t('cmdRepeat')}
          </button>
          <button type="button" className="tbtn" onClick={() => session.command('skip')}>
            {t('cmdSkip')}
          </button>
          <button
            type="button"
            className={`tbtn ${a.muted ? 'on' : ''}`}
            aria-pressed={a.muted}
            onClick={() => session.setMuted(!a.muted)}
          >
            {a.muted ? t('cmdUnmute') : t('cmdMute')}
          </button>
        </div>
        <p className="tour-help">{settings.oneEar ? t('earbudsOne') : t('earbudsTwo')}</p>
        <div className="row between">
          <button type="button" className="btn ghost" onClick={() => setDim(true)}>{t('dimScreen')}</button>
          <button type="button" className="btn danger" onClick={end}>{t('endTour')}</button>
        </div>
      </main>
    </div>
  );
}
