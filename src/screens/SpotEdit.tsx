import { useState } from 'react';
import { useApp } from '../app/context';
import { go, href } from '../app/router';
import { useLoad } from '../app/useLoad';
import { LocalizedFields, NumberField, TextField } from '../components/fields';
import { Header, Loading, NotFound } from '../components/Header';
import { PositionField } from '../components/PositionField';
import { DICTS, LANG_LABEL } from '../core/i18n';
import { POINT_SOFT_LIMIT, pickName } from '../core/repo';
import { LANGS, type Lang, type Talk } from '../core/types';

const charCount = (s: string) => Array.from(s).length;

export function SpotEdit(props: { id: string }) {
  const { repo, t, settings, track } = useApp();
  const [lang, setLang] = useState<Lang>(settings.guideLang);
  const [focusTalk, setFocusTalk] = useState<string | null>(null);

  const { data, error, reload } = useLoad(async () => {
    const spot = await repo.getSpot(props.id);
    if (!spot) return null;
    const [route, seq, talks] = await Promise.all([
      repo.getRoute(spot.routeId),
      repo.getSequence(spot.routeId),
      repo.listTalks(spot.id),
    ]);
    return { spot, route, seq, talks };
  }, [repo, props.id]);

  if (error || data === null) return <NotFound />;
  if (!data) return <Loading />;
  const { spot, route, seq, talks } = data;

  const spots = seq.filter((x) => x.kind === 'spot').map((x) => x.item);
  const index = spots.findIndex((s) => s.id === spot.id);
  const prev = spots[index - 1];
  const next = spots[index + 1];
  const routeHref = href({ name: 'route', id: spot.routeId });
  const shown = talks.filter((x) => x.lang === lang);
  const countBy = (l: Lang) => talks.filter((x) => x.lang === l && x.point.trim()).length;

  const run = async (p: Promise<unknown>) => {
    await track(p);
    reload();
  };
  const addTalk = async () => {
    const talk = await track(repo.addTalk(spot.id, lang));
    setFocusTalk(talk.id);
    reload();
  };
  const remove = async () => {
    if (!confirm(t('confirmDeleteSpot'))) return;
    await track(repo.deleteSpot(spot.id));
    go({ name: 'route', id: spot.routeId }, true);
  };

  const title = `${index + 1}. ${pickName(spot.name, settings.uiLang) || t('untitledSpot')}`;

  return (
    <>
      <Header title={title} backHref={routeHref} />
      <main className="page" key={spot.id}>
        {route && (
          <p className="crumb">
            <a href={routeHref}>{pickName(route.name, settings.uiLang) || t('untitledRoute')}</a>
          </p>
        )}

        <section className="panel">
          <LocalizedFields
            label={t('spotName')}
            value={spot.name}
            autoFocus={!spot.name.ja && !spot.name.en && !spot.name.ko}
            onSave={(name) => repo.updateSpot(spot.id, { name })}
          />
          <div className="field">
            <span className="label">{t('position')}</span>
            <PositionField value={spot} onSave={(p) => repo.updateSpot(spot.id, p)} />
          </div>
          <div className="grid-2">
            <NumberField
              label={t('notifyDistance')}
              value={spot.notifyDistanceM}
              min={5}
              max={500}
              onSave={(notifyDistanceM) => repo.updateSpot(spot.id, { notifyDistanceM })}
            />
            <NumberField
              label={t('stayMinutes')}
              value={spot.stayMinutes}
              min={0}
              max={600}
              onSave={(stayMinutes) => repo.updateSpot(spot.id, { stayMinutes })}
            />
          </div>
        </section>

        <section className="panel">
          <h2>{t('talks')}</h2>
          <p className="help">{t('talksHelp')}</p>
          <div className="tabs" role="tablist">
            {LANGS.map((l) => (
              <button
                key={l}
                type="button"
                role="tab"
                aria-selected={lang === l}
                className={lang === l ? 'on' : ''}
                onClick={() => setLang(l)}
              >
                {t(LANG_LABEL[l])} <span className="count">{countBy(l)}</span>
              </button>
            ))}
          </div>
          {shown.length === 0 ? (
            <p className="empty">{t('noTalks')}</p>
          ) : (
            <ol className="talks">
              {shown.map((talk, i) => (
                <TalkCard
                  key={talk.id}
                  talk={talk}
                  number={i + 1}
                  first={i === 0}
                  last={i === shown.length - 1}
                  autoFocus={focusTalk === talk.id}
                  onMove={(d) => run(repo.moveTalk(talk.id, d))}
                  onSaved={reload}
                  onDelete={async () => {
                    if (!confirm(t('confirmDeleteTalk'))) return;
                    await run(repo.deleteTalk(talk.id));
                  }}
                />
              ))}
            </ol>
          )}
          <button type="button" className="btn primary" onClick={addTalk}>{t('addTalk')}</button>
        </section>

        <nav className="row between spot-nav">
          {prev ? <a className="btn ghost" href={href({ name: 'spot', id: prev.id })}>{t('prevSpot')}</a> : <span />}
          {next ? <a className="btn ghost" href={href({ name: 'spot', id: next.id })}>{t('nextSpot')}</a> : <span />}
        </nav>

        <section className="row danger-zone">
          <button type="button" className="btn danger" onClick={remove}>{t('deleteSpot')}</button>
        </section>
      </main>
    </>
  );
}

function TalkCard(props: {
  talk: Talk;
  number: number;
  first: boolean;
  last: boolean;
  autoFocus: boolean;
  onMove: (d: -1 | 1) => void;
  onDelete: () => void;
  onSaved: () => void;
}) {
  const { repo, t } = useApp();
  const { talk } = props;
  const limit = POINT_SOFT_LIMIT[talk.lang];
  return (
    <li className="talk">
      <div className="talk-head">
        <span className="seq-num small">{props.number}</span>
        <div className="moves">
          <button type="button" className="icon-btn small" disabled={props.first} onClick={() => props.onMove(-1)} aria-label={t('moveUp')}>▲</button>
          <button type="button" className="icon-btn small" disabled={props.last} onClick={() => props.onMove(1)} aria-label={t('moveDown')}>▼</button>
          <button type="button" className="icon-btn small danger" onClick={props.onDelete} aria-label={t('delete')}>✕</button>
        </div>
      </div>
      <TextField
        label={t('point')}
        value={talk.point}
        lang={talk.lang}
        autoFocus={props.autoFocus}
        placeholder={DICTS[talk.lang].pointPlaceholder}
        multiline
        rows={2}
        onSave={async (point) => {
          await repo.updateTalk(talk.id, { point });
          props.onSaved(); // タブのネタ数を更新
        }}
        hint={(v) => {
          const n = charCount(v);
          return (
            <span className={n > limit ? 'warn-text' : 'muted'}>
              {n} / {limit}{n > limit ? ` · ${t('tooLong')}` : ''}
            </span>
          );
        }}
      />
      <TextField
        label={t('memo')}
        value={talk.memo}
        lang={talk.lang}
        placeholder={DICTS[talk.lang].memoPlaceholder}
        multiline
        rows={3}
        onSave={(memo) => repo.updateTalk(talk.id, { memo })}
      />
    </li>
  );
}
