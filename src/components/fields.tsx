import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../app/context';
import { LANG_LABEL } from '../core/i18n';
import { LANGS, type Lang, type Localized } from '../core/types';

/**
 * 入力しながら自動で保存する仕組み。
 * 打ち終わって少し経つか、欄から離れたときに保存する。画面を離れるときも保存する。
 */
function useAutosave<T>(
  initial: T,
  save: (v: T) => Promise<unknown> | null,
  delayMs = 600,
) {
  const { track } = useApp();
  const [value, setValue] = useState(initial);
  const saved = useRef(initial);
  const current = useRef(initial);
  const saveRef = useRef(save);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    saveRef.current = save;
  });

  const flush = () => {
    clearTimeout(timer.current);
    const v = current.current;
    if (Object.is(v, saved.current) || JSON.stringify(v) === JSON.stringify(saved.current)) return;
    const p = saveRef.current(v);
    if (!p) return; // 保存しない値(入力途中など)
    saved.current = v;
    track(p).catch(() => {
      // 失敗したら次の入力で保存し直す
      saved.current = undefined as T;
    });
  };

  const change = (v: T) => {
    current.current = v;
    setValue(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, delayMs);
  };

  useEffect(() => {
    const onHide = () => flush();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { value, change, flush };
}

export function TextField(props: {
  label: string;
  value: string;
  onSave: (v: string) => Promise<unknown>;
  multiline?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  lang?: Lang;
  /** 入力中の値から欄の下の注記を作る(文字数など) */
  hint?: (v: string) => ReactNode;
  rows?: number;
}) {
  const id = useId();
  const { value, change, flush } = useAutosave(props.value, props.onSave);
  const common = {
    id,
    value,
    placeholder: props.placeholder,
    autoFocus: props.autoFocus,
    lang: props.lang,
    onBlur: flush,
  };
  return (
    <div className="field">
      <label htmlFor={id}>{props.label}</label>
      {props.multiline ? (
        <textarea {...common} rows={props.rows ?? 3} onChange={(e) => change(e.target.value)} />
      ) : (
        <input {...common} type="text" onChange={(e) => change(e.target.value)} />
      )}
      {props.hint && <div className="field-hint">{props.hint(value)}</div>}
    </div>
  );
}

export function NumberField(props: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  onSave: (v: number) => Promise<unknown>;
}) {
  const id = useId();
  const min = props.min ?? 0;
  const max = props.max ?? 100000;
  const parse = (s: string) => {
    const n = Number(s);
    return s.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  // 空や範囲外のあいだは保存しない
  const { value, change, flush } = useAutosave(String(props.value), (s) => {
    const n = parse(s);
    return n === null ? null : props.onSave(n);
  });
  return (
    <div className="field field-number">
      <label htmlFor={id}>{props.label}</label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={value}
        aria-invalid={parse(value) === null}
        onChange={(e) => change(e.target.value)}
        onBlur={() => {
          if (parse(value) === null) {
            const n = Math.round(Number(value));
            change(String(value.trim() === '' || !Number.isFinite(n) ? props.value : Math.min(max, Math.max(min, n))));
          }
          flush();
        }}
      />
    </div>
  );
}

/** 名前を日本語・英語・韓国語の3つで入力する */
export function LocalizedFields(props: {
  label: string;
  value: Localized;
  onSave: (v: Localized) => Promise<unknown>;
  autoFocus?: boolean;
  placeholders?: Partial<Localized>;
}) {
  const { t, settings } = useApp();
  const { value, change, flush } = useAutosave(props.value, props.onSave);
  // 画面の言語を先頭に出す
  const order = [settings.uiLang, ...LANGS.filter((l) => l !== settings.uiLang)];
  const baseId = useId();
  return (
    <fieldset className="field localized">
      <legend>{props.label}</legend>
      {order.map((lang, i) => (
        <div className="localized-row" key={lang}>
          <label htmlFor={`${baseId}-${lang}`} className="lang-tag">
            {t(LANG_LABEL[lang])}
          </label>
          <input
            id={`${baseId}-${lang}`}
            type="text"
            lang={lang}
            value={value[lang]}
            autoFocus={props.autoFocus && i === 0}
            placeholder={props.placeholders?.[lang]}
            onChange={(e) => change({ ...value, [lang]: e.target.value })}
            onBlur={flush}
          />
        </div>
      ))}
    </fieldset>
  );
}
