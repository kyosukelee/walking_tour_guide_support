import { useState } from 'react';
import { useApp } from '../app/context';
import { go, href } from '../app/router';
import { useLoad } from '../app/useLoad';
import { LocalizedFields, NumberField, TextField } from '../components/fields';
import { Header, Loading, NotFound } from '../components/Header';
import { PositionField } from '../components/PositionField';
import { DICTS, DIRECTION_LABEL, LANG_LABEL } from '../core/i18n';
import { pickName, type Issue } from '../core/repo';
import { TURN_DIRECTIONS, type SequenceItem, type Turn, type TurnDirection } from '../core/types';

export const DIRECTION_GLYPH: Record<TurnDirection, string> = {
  left: '←',
  right: '→',
  straight: '↑',
  'slight-left': '↖',
  'slight-right': '↗',
  'u-turn': '↩',
};

export function RouteEdit(props: { id: string }) {
  const { repo, t, settings, track } = useApp();
  const [openTurn, setOpenTurn] = useState<string | null>(null);
  const { data, error, reload } = useLoad(async () => {
    const route = await repo.getRoute(props.id);
    if (!route) return null;
    const [seq, counts, issues] = await Promise.all([
      repo.getSequence(props.id),
      repo.talkCounts(props.id),
      repo.checkRoute(props.id, settings.guideLang),
    ]);
    return { route, seq, counts, issues };
  }, [repo, props.id, settings.guideLang]);

  if (error || data === null) return <NotFound />;
  if (!data) return <Loading />;
  const { route, seq, counts, issues } = data;
  const guideLangName = t(LANG_LABEL[settings.guideLang]);
  const spotNumber = new Map<string, number>();
  seq.filter((x) => x.kind === 'spot').forEach((x, i) => spotNumber.set(x.item.id, i + 1));

  const run = async (p: Promise<unknown>) => {
    await track(p);
    reload();
  };

  const addSpot = async () => {
    const s = await track(repo.addSpot(route.id));
    go({ name: 'spot', id: s.id });
  };
  const addTurn = async () => {
    const turn = await track(repo.addTurn(route.id));
    setOpenTurn(turn.id);
    reload();
  };
  const duplicate = async () => {
    const copy = await track(
      repo.duplicateRoute(route.id, {
        ja: DICTS.ja.duplicateSuffix,
        en: DICTS.en.duplicateSuffix,
        ko: DICTS.ko.duplicateSuffix,
      }),
    );
    go({ name: 'route', id: copy.id });
  };
  const remove = async () => {
    if (!confirm(t('confirmDeleteRoute'))) return;
    await track(repo.deleteRoute(route.id));
    go({ name: 'home' }, true);
  };

  const issueLabel = (issue: Issue) => {
    const entry = seq.find((x) => x.item.id === issue.targetId);
    const target = !entry
      ? ''
      : entry.kind === 'spot'
        ? `${spotNumber.get(entry.item.id)}. ${pickName(entry.item.name, settings.uiLang) || t('untitledSpot')}`
        : `${t('turnLabel')} ${DIRECTION_GLYPH[entry.item.direction]} ${DIRECTION_LABEL[settings.uiLang][entry.item.direction]}`;
    const text = {
      'no-spots': t('issueNoSpots'),
      'no-position': t('issueNoPosition'),
      'no-name': t('issueNoName', { lang: guideLangName }),
      'no-talk': t('issueNoTalk', { lang: guideLangName }),
    }[issue.kind];
    return { target, text, entry };
  };

  return (
    <>
      <Header title={pickName(route.name, settings.uiLang) || t('untitledRoute')} backHref="#/" />
      <main className="page">
        <a className="btn primary block start-tour" href={href({ name: 'tour', id: route.id })}>
          {t('startTour')}
        </a>

        <section className="panel">
          <h2>{t('routeBasics')}</h2>
          <LocalizedFields
            key={route.id}
            label={t('routeName')}
            value={route.name}
            autoFocus={!route.name.ja && !route.name.en && !route.name.ko}
            onSave={(name) => repo.updateRoute(route.id, { name })}
          />
          <NumberField
            key={`${route.id}-min`}
            label={t('plannedMinutes')}
            value={route.plannedMinutes}
            min={1}
            max={1440}
            onSave={(plannedMinutes) => repo.updateRoute(route.id, { plannedMinutes })}
          />
        </section>

        <section className="panel">
          <h2>{t('sequence')}</h2>
          <p className="help">{t('sequenceHelp')}</p>
          {seq.length === 0 ? (
            <p className="empty">{t('emptySequence')}</p>
          ) : (
            <ol className="sequence">
              {seq.map((entry, i) => (
                <SequenceRow
                  key={entry.item.id}
                  entry={entry}
                  number={spotNumber.get(entry.item.id)}
                  counts={entry.kind === 'spot' ? counts[entry.item.id] : undefined}
                  first={i === 0}
                  last={i === seq.length - 1}
                  open={openTurn === entry.item.id}
                  onToggle={() => setOpenTurn(openTurn === entry.item.id ? null : entry.item.id)}
                  onMove={(d) => run(repo.moveInSequence(route.id, entry.item.id, d))}
                  onChanged={reload}
                />
              ))}
            </ol>
          )}
          <div className="row wrap">
            <button type="button" className="btn primary" onClick={addSpot}>{t('addSpot')}</button>
            <button type="button" className="btn" onClick={addTurn}>{t('addTurn')}</button>
          </div>
        </section>

        <section className={`panel check ${issues.length ? 'has-issues' : 'ok'}`}>
          {issues.length === 0 ? (
            <p>✓ {t('checkOk', { lang: guideLangName })}</p>
          ) : (
            <>
              <h2>{t('checkTitle', { lang: guideLangName })}</h2>
              <ul className="issues">
                {issues.map((issue, i) => {
                  const { target, text, entry } = issueLabel(issue);
                  return (
                    <li key={i}>
                      {entry?.kind === 'spot' ? (
                        <a href={href({ name: 'spot', id: entry.item.id })}>{target}</a>
                      ) : entry ? (
                        <button type="button" className="linklike" onClick={() => setOpenTurn(entry.item.id)}>
                          {target}
                        </button>
                      ) : null}
                      {target && ': '}
                      {text}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </section>

        <section className="row wrap danger-zone">
          <button type="button" className="btn ghost" onClick={duplicate}>{t('duplicateRoute')}</button>
          <button type="button" className="btn danger" onClick={remove}>{t('deleteRoute')}</button>
        </section>
      </main>
    </>
  );
}

function SequenceRow(props: {
  entry: SequenceItem;
  number?: number;
  counts?: Record<'ja' | 'en' | 'ko', number>;
  first: boolean;
  last: boolean;
  open: boolean;
  onToggle: () => void;
  onMove: (d: -1 | 1) => void;
  onChanged: () => void;
}) {
  const { t, settings } = useApp();
  const { entry } = props;
  const hasPos = entry.item.lat !== null && entry.item.lng !== null;

  const moves = (
    <div className="moves">
      <button type="button" className="icon-btn small" disabled={props.first} onClick={() => props.onMove(-1)} aria-label={t('moveUp')}>▲</button>
      <button type="button" className="icon-btn small" disabled={props.last} onClick={() => props.onMove(1)} aria-label={t('moveDown')}>▼</button>
    </div>
  );

  if (entry.kind === 'spot') {
    const spot = entry.item;
    return (
      <li className="seq-item spot">
        <a className="seq-main" href={href({ name: 'spot', id: spot.id })}>
          <span className="seq-num">{props.number}</span>
          <span className="seq-body">
            <span className="seq-title">{pickName(spot.name, settings.uiLang) || t('untitledSpot')}</span>
            <span className="seq-meta">
              <span className={`badge ${hasPos ? 'ok' : 'warn'}`}>{hasPos ? t('hasPosition') : t('noPosition')}</span>
              <span className="badge plain">
                {t('talkCount')} {(['ja', 'en', 'ko'] as const).map((l) => `${l} ${props.counts?.[l] ?? 0}`).join(' · ')}
              </span>
            </span>
          </span>
        </a>
        {moves}
      </li>
    );
  }

  const turn = entry.item;
  return (
    <li className={`seq-item turn ${props.open ? 'open' : ''}`}>
      <button type="button" className="seq-main" onClick={props.onToggle} aria-expanded={props.open}>
        <span className="seq-glyph" aria-hidden="true">{DIRECTION_GLYPH[turn.direction]}</span>
        <span className="seq-body">
          <span className="seq-title">
            {t('turnLabel')}: {DIRECTION_LABEL[settings.uiLang][turn.direction]}
            {turn.landmark && <span className="muted"> · {turn.landmark}</span>}
          </span>
          {!hasPos && (
            <span className="seq-meta"><span className="badge warn">{t('noPosition')}</span></span>
          )}
        </span>
      </button>
      {moves}
      {props.open && <TurnEditor turn={turn} onChanged={props.onChanged} onClose={props.onToggle} />}
    </li>
  );
}

function TurnEditor(props: { turn: Turn; onChanged: () => void; onClose: () => void }) {
  const { repo, t, settings, track } = useApp();
  const { turn } = props;
  const remove = async () => {
    if (!confirm(t('confirmDeleteTurn'))) return;
    await track(repo.deleteTurn(turn.id));
    props.onChanged();
  };
  return (
    <div className="turn-editor">
      <div className="field">
        <span className="label">{t('direction')}</span>
        <div className="segmented" role="radiogroup" aria-label={t('direction')}>
          {TURN_DIRECTIONS.map((d) => (
            <button
              key={d}
              type="button"
              role="radio"
              aria-checked={turn.direction === d}
              className={turn.direction === d ? 'on' : ''}
              onClick={async () => {
                await track(repo.updateTurn(turn.id, { direction: d }));
                props.onChanged();
              }}
            >
              <span aria-hidden="true">{DIRECTION_GLYPH[d]}</span> {DIRECTION_LABEL[settings.uiLang][d]}
            </button>
          ))}
        </div>
      </div>
      <TextField
        key={`${turn.id}-landmark`}
        label={t('landmark')}
        placeholder={t('landmarkPlaceholder')}
        value={turn.landmark}
        onSave={async (landmark) => {
          await repo.updateTurn(turn.id, { landmark });
          props.onChanged();
        }}
      />
      <div className="field">
        <span className="label">{t('position')}</span>
        <PositionField
          key={`${turn.id}-pos`}
          compact
          value={turn}
          onSave={async (p) => {
            await repo.updateTurn(turn.id, p);
            props.onChanged();
          }}
        />
      </div>
      <div className="row between">
        <button type="button" className="btn danger ghost" onClick={remove}>{t('delete')}</button>
        <button type="button" className="btn" onClick={props.onClose}>{t('close')}</button>
      </div>
    </div>
  );
}
