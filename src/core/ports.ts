// 差し替え口(インターフェース)。PWA用とExpo用の実装を入れ替えられるようにする。
import type { TableMap, TableName } from './types';

/** 外部キーでの絞り込み条件(例: spots を routeId で) */
export interface IndexQuery {
  index: string;
  value: string;
}

export type WriteOp =
  | { type: 'put'; table: TableName; record: TableMap[TableName] }
  | { type: 'delete'; table: TableName; id: string };

/**
 * 保存先。PWAでは IndexedDB、Expo版では expo-sqlite で実装する。
 * apply は渡した書き込みをすべて成功させるか、すべて取り消す(1トランザクション)。
 */
export interface Storage {
  get<K extends TableName>(table: K, id: string): Promise<TableMap[K] | undefined>;
  list<K extends TableName>(table: K, query?: IndexQuery): Promise<TableMap[K][]>;
  apply(ops: WriteOp[]): Promise<void>;
}

export interface Position {
  lat: number;
  lng: number;
  /** 誤差(m) */
  accuracyM: number;
}

export interface LocateOptions {
  /** この誤差(m)以下になったら打ち切る */
  goodEnoughM: number;
  /** 最長の待ち時間(ms) */
  timeoutMs: number;
  /** 測位が更新されるたびに呼ぶ(画面に誤差を出すため) */
  onProgress?: (p: Position) => void;
}

/** 位置情報。PWAは Geolocation API、Expo版は expo-location */
export interface LocationProvider {
  isAvailable(): boolean;
  /** 一定時間測って、いちばん誤差の小さい値を返す */
  locate(options: LocateOptions): Promise<Position>;
}

export type WatchErrorCode = 'denied' | 'unavailable' | 'timeout' | 'failed';

/** ツアー中の位置の監視。PWA は watchPosition、Expo 版は expo-location(画面オフにも対応) */
export interface LocationWatcher {
  /** 監視を始め、止める関数を返す */
  watch(onPosition: (p: Position) => void, onError: (code: WatchErrorCode) => void): () => void;
}
