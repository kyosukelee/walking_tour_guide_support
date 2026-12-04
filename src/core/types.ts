// データの型。設計書「データ設計」の7テーブルに対応する。
// 画面(React)にもブラウザ固有APIにも依存しない。Expo版でもそのまま使う。

export type Lang = 'ja' | 'en' | 'ko';
export const LANGS: readonly Lang[] = ['ja', 'en', 'ko'];

/** 言語ごとの名前(地点名・ルート名の差し込み用) */
export type Localized = Record<Lang, string>;

export interface Route {
  id: string;
  name: Localized;
  /** 予定所要時間(分) */
  plannedMinutes: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * ルート上の見どころ。
 * order は同じルートの turns と通し番号で、地点と道順の通知点を1本の順番で並べる。
 */
export interface Spot {
  id: string;
  routeId: string;
  order: number;
  name: Localized;
  lat: number | null;
  lng: number | null;
  /** 登録時の位置の誤差(m)。手入力なら null */
  accuracyM: number | null;
  /** 到着通知を出す距離(m) */
  notifyDistanceM: number;
  /** 予定滞在時間(分) */
  stayMinutes: number;
}

/** 地点ごとのネタ。同じ地点に言語別で複数持てる */
export interface Talk {
  id: string;
  spotId: string;
  lang: Lang;
  /** 同じ地点・同じ言語の中での順番 */
  order: number;
  /** 読み上げ用の要点(短文) */
  point: string;
  /** 画面用の詳細メモ */
  memo: string;
}

export type TurnDirection =
  | 'left'
  | 'right'
  | 'straight'
  | 'slight-left'
  | 'slight-right'
  | 'u-turn';

export const TURN_DIRECTIONS: readonly TurnDirection[] = [
  'left',
  'right',
  'straight',
  'slight-left',
  'slight-right',
  'u-turn',
];

/** 曲がり角などの道順の通知点。案内文は向きから3言語で組み立てる */
export interface Turn {
  id: string;
  routeId: string;
  order: number;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  direction: TurnDirection;
  /** 自分用の目印メモ(例: コンビニの角)。読み上げない */
  landmark: string;
}

/** 実施したツアー1回分(第3段階で使う。型と保存先だけ先に用意) */
export interface Tour {
  id: string;
  routeId: string;
  startedAt: string;
  endedAt: string | null;
  participants: number | null;
  weather: string;
  guideLang: Lang;
}

/** 地点ごとの実績と振り返りメモ(第3段階で使う) */
export interface TourLog {
  /** `${tourId}:${spotId}` */
  id: string;
  tourId: string;
  spotId: string;
  arrivedAt: string | null;
  leftAt: string | null;
  memo: string;
}

export interface VoiceSetting {
  /** 端末の音声の識別子。null は端末の既定 */
  voiceURI: string | null;
  rate: number;
}

/**
 * 画面の明るさ。
 * sun: 日の入りで暗い表示、日の出で明るい表示に切り替える / system: 端末の設定に合わせる
 */
export type ThemeMode = 'sun' | 'system' | 'light' | 'dark';
export const THEME_MODES: readonly ThemeMode[] = ['sun', 'system', 'light', 'dark'];

/** 日の出・日の入りの計算に使う場所。null なら広島市 */
export interface SunLocation {
  lat: number;
  lng: number;
  measuredAt: string;
}

/** 端末ごとの設定。1件だけ持つ */
export interface Settings {
  id: 'device';
  uiLang: Lang;
  guideLang: Lang;
  voices: Record<Lang, VoiceSetting>;
  theme: ThemeMode;
  sunLocation: SunLocation | null;
  /** イヤホンを片耳だけで使う(左右どちらのトリプルタップも「繰り返す」) */
  oneEar: boolean;
  /** 到着したら要点も続けて読む(既定はボタンを押したときだけ) */
  autoReadPoints: boolean;
}

export interface TableMap {
  routes: Route;
  spots: Spot;
  talks: Talk;
  turns: Turn;
  tours: Tour;
  tour_logs: TourLog;
  settings: Settings;
}

export type TableName = keyof TableMap;

export const TABLES: readonly TableName[] = [
  'routes',
  'spots',
  'talks',
  'turns',
  'tours',
  'tour_logs',
  'settings',
];

/** 地点と通知点を1本に並べたときの1行 */
export type SequenceItem =
  | { kind: 'spot'; item: Spot }
  | { kind: 'turn'; item: Turn };
