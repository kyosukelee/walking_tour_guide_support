import { useEffect, useId, useRef, useState } from 'react';
import { LocationError } from '../adapters/pwa/browserLocation';
import { useApp } from '../app/context';
import { formatLatLng, parseLatLng } from '../core/geo';

export interface PositionValue {
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}

/** 位置の登録。「今いる場所で登録」か、座標の貼り付けで入れる */
export function PositionField(props: {
  value: PositionValue;
  onSave: (v: PositionValue) => Promise<unknown>;
  compact?: boolean;
}) {
  const { t, location, track } = useApp();
  const [pos, setPos] = useState(props.value);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [paste, setPaste] = useState('');
  const alive = useRef(true);
  const pasteId = useId();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const save = async (next: PositionValue) => {
    setPos(next);
    await track(props.onSave(next));
  };

  const locate = async () => {
    setBusy(true);
    setMessage(null);
    setProgress(null);
    try {
      const p = await location.locate({
        goodEnoughM: 10,
        timeoutMs: 15000,
        onProgress: (q) => alive.current && setProgress(Math.round(q.accuracyM)),
      });
      if (!alive.current) return;
      await save({ lat: round(p.lat), lng: round(p.lng), accuracyM: Math.round(p.accuracyM) });
    } catch (e) {
      if (!alive.current) return;
      const code = e instanceof LocationError ? e.code : 'failed';
      setMessage(
        code === 'denied' ? t('locationDenied')
          : code === 'unavailable' ? t('locationUnavailable')
            : t('locationTimeout'),
      );
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const applyPaste = async () => {
    const p = parseLatLng(paste);
    if (!p) {
      setMessage(t('invalidPosition'));
      return;
    }
    setMessage(null);
    setPaste('');
    await save({ lat: round(p.lat), lng: round(p.lng), accuracyM: null });
  };

  const has = pos.lat !== null && pos.lng !== null;
  return (
    <div className={`position ${props.compact ? 'compact' : ''}`}>
      <div className="position-now">
        {has ? (
          <>
            <span className="coords">{formatLatLng(pos.lat!, pos.lng!)}</span>
            {pos.accuracyM !== null && (
              <span className="muted"> · {t('accuracy', { m: pos.accuracyM })}</span>
            )}
            <a
              className="map-link"
              href={`https://www.google.com/maps?q=${pos.lat},${pos.lng}`}
              target="_blank"
              rel="noreferrer"
            >
              {t('openMap')}
            </a>
          </>
        ) : (
          <span className="badge warn">{t('noPosition')}</span>
        )}
      </div>
      <div className="row">
        <button type="button" className="btn primary" onClick={locate} disabled={busy}>
          {busy
            ? progress === null ? t('locatingStart') : t('locating', { m: progress })
            : t('useCurrentPosition')}
        </button>
        {has && (
          <button
            type="button"
            className="btn ghost"
            onClick={() => save({ lat: null, lng: null, accuracyM: null })}
          >
            {t('clearPosition')}
          </button>
        )}
      </div>
      <div className="paste">
        <label htmlFor={pasteId} className="small">{t('manualPosition')}</label>
        <div className="row">
          <input
            id={pasteId}
            type="text"
            inputMode="decimal"
            value={paste}
            placeholder="34.3955, 132.4536"
            onChange={(e) => setPaste(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applyPaste()}
          />
          <button type="button" className="btn" onClick={applyPaste} disabled={!paste.trim()}>
            {t('apply')}
          </button>
        </div>
      </div>
      {message && <p className="error" role="alert">{message}</p>}
    </div>
  );
}

/** 小数6桁(約10cm)に丸める */
const round = (n: number) => Math.round(n * 1e6) / 1e6;
