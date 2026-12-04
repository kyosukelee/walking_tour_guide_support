// 登録と保存の処理。画面からはこのクラスだけを呼ぶ。
import { newId } from './ids';
import type { Storage, WriteOp } from './ports';
import {
  LANGS,
  type Lang,
  type Localized,
  type Route,
  type SequenceItem,
  type Settings,
  type Spot,
  type TableMap,
  type TableName,
  type Talk,
  type Turn,
  type TurnDirection,
} from './types';

export const DEFAULT_NOTIFY_DISTANCE_M = 50;
export const DEFAULT_STAY_MINUTES = 10;
export const DEFAULT_PLANNED_MINUTES = 120;
/** 要点1行の目安(設計書: 1行20〜30字) */
export const POINT_SOFT_LIMIT: Record<Lang, number> = { ja: 30, en: 70, ko: 35 };

export const BACKUP_APP = 'walking-tour-guide-support';
/** 以前の名前(仮称ガイドナビ、Tour Guide Support、Walking Guide Support)のバックアップも読み込めるようにする */
const LEGACY_BACKUP_APPS: readonly string[] = ['guide-navi', 'tour-guide-support', 'walking-guide-support'];
export const BACKUP_VERSION = 1;

/** バックアップに入れるテーブル。settings は端末ごとの設定なので入れない */
const CONTENT_TABLES = ['routes', 'spots', 'talks', 'turns', 'tours', 'tour_logs'] as const;
type ContentTable = (typeof CONTENT_TABLES)[number];

export interface Backup {
  app: string;
  version: number;
  exportedAt: string;
  tables: { [K in ContentTable]: TableMap[K][] };
}

export interface RouteSummary {
  route: Route;
  spotCount: number;
  turnCount: number;
}

export type IssueKind = 'no-spots' | 'no-position' | 'no-name' | 'no-talk';

export interface Issue {
  kind: IssueKind;
  /** 対象の地点・通知点(ルート全体の問題なら null) */
  targetId: string | null;
  targetType: 'spot' | 'turn' | 'route';
}

export function emptyLocalized(init?: Partial<Localized>): Localized {
  return { ja: init?.ja ?? '', en: init?.en ?? '', ko: init?.ko ?? '' };
}

/** 指定の言語で名前を出す。空なら他の言語で代わりに出す */
export function pickName(name: Localized, lang: Lang): string {
  if (name[lang].trim()) return name[lang];
  for (const l of LANGS) if (name[l].trim()) return name[l];
  return '';
}

export function defaultSettings(uiLang: Lang): Settings {
  return {
    id: 'device',
    uiLang,
    guideLang: uiLang,
    voices: {
      ja: { voiceURI: null, rate: 1 },
      en: { voiceURI: null, rate: 1 },
      ko: { voiceURI: null, rate: 1 },
    },
    theme: 'sun',
    sunLocation: null,
    oneEar: false,
    autoReadPoints: false,
  };
}

const byOrder = (a: { order: number }, b: { order: number }) => a.order - b.order;

export class Repo {
  private readonly s: Storage;
  private readonly now: () => string;
  /** 書き込みを1つずつ順に行うための待ち行列 */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(storage: Storage, now: () => string = () => new Date().toISOString()) {
    this.s = storage;
    this.now = now;
  }

  // ---------- ルート ----------

  async listRoutes(): Promise<RouteSummary[]> {
    const [routes, spots, turns] = await Promise.all([
      this.s.list('routes'),
      this.s.list('spots'),
      this.s.list('turns'),
    ]);
    return routes
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((route) => ({
        route,
        spotCount: spots.filter((x) => x.routeId === route.id).length,
        turnCount: turns.filter((x) => x.routeId === route.id).length,
      }));
  }

  getRoute(id: string): Promise<Route | undefined> {
    return this.s.get('routes', id);
  }

  createRoute(name?: Partial<Localized>): Promise<Route> {
    return this.lock(async () => {
      const t = this.now();
      const route: Route = {
        id: newId(),
        name: emptyLocalized(name),
        plannedMinutes: DEFAULT_PLANNED_MINUTES,
        createdAt: t,
        updatedAt: t,
      };
      await this.s.apply([{ type: 'put', table: 'routes', record: route }]);
      return route;
    });
  }

  updateRoute(
    id: string,
    patch: Partial<Pick<Route, 'name' | 'plannedMinutes'>>,
  ): Promise<Route> {
    return this.lock(async () => {
      const route = await this.mustGet('routes', id);
      const next: Route = { ...route, ...patch, updatedAt: this.now() };
      await this.s.apply([{ type: 'put', table: 'routes', record: next }]);
      return next;
    });
  }

  /** ルートを、地点・ネタ・通知点・ツアー記録ごと消す */
  deleteRoute(id: string): Promise<void> {
    return this.lock(async () => {
      const [spots, turns, tours] = await Promise.all([
        this.s.list('spots', { index: 'routeId', value: id }),
        this.s.list('turns', { index: 'routeId', value: id }),
        this.s.list('tours', { index: 'routeId', value: id }),
      ]);
      const ops: WriteOp[] = [];
      for (const spot of spots) ops.push(...(await this.spotCascadeOps(spot.id)));
      for (const turn of turns) ops.push({ type: 'delete', table: 'turns', id: turn.id });
      for (const tour of tours) {
        const logs = await this.s.list('tour_logs', { index: 'tourId', value: tour.id });
        for (const log of logs) ops.push({ type: 'delete', table: 'tour_logs', id: log.id });
        ops.push({ type: 'delete', table: 'tours', id: tour.id });
      }
      ops.push({ type: 'delete', table: 'routes', id });
      await this.s.apply(dedupe(ops));
    });
  }

  /** ルートを複製する(雨天用の別ルートを作るときなど)。ツアー記録は複製しない */
  duplicateRoute(id: string, suffix: Localized): Promise<Route> {
    return this.lock(async () => {
      const route = await this.mustGet('routes', id);
      const t = this.now();
      const copy: Route = {
        ...route,
        id: newId(),
        name: {
          ja: route.name.ja ? route.name.ja + suffix.ja : '',
          en: route.name.en ? route.name.en + suffix.en : '',
          ko: route.name.ko ? route.name.ko + suffix.ko : '',
        },
        createdAt: t,
        updatedAt: t,
      };
      const ops: WriteOp[] = [{ type: 'put', table: 'routes', record: copy }];
      for (const entry of await this.getSequence(id)) {
        if (entry.kind === 'turn') {
          ops.push({ type: 'put', table: 'turns', record: { ...entry.item, id: newId(), routeId: copy.id } });
          continue;
        }
        const spotId = newId();
        ops.push({ type: 'put', table: 'spots', record: { ...entry.item, id: spotId, routeId: copy.id } });
        for (const talk of await this.s.list('talks', { index: 'spotId', value: entry.item.id })) {
          ops.push({ type: 'put', table: 'talks', record: { ...talk, id: newId(), spotId } });
        }
      }
      await this.s.apply(ops);
      return copy;
    });
  }

  // ---------- 地点と道順の通知点(通し番号で1本に並ぶ) ----------

  async getSequence(routeId: string): Promise<SequenceItem[]> {
    const [spots, turns] = await Promise.all([
      this.s.list('spots', { index: 'routeId', value: routeId }),
      this.s.list('turns', { index: 'routeId', value: routeId }),
    ]);
    const items: SequenceItem[] = [
      ...spots.map((item) => ({ kind: 'spot' as const, item })),
      ...turns.map((item) => ({ kind: 'turn' as const, item })),
    ];
    return items.sort((a, b) => byOrder(a.item, b.item));
  }

  getSpot(id: string): Promise<Spot | undefined> {
    return this.s.get('spots', id);
  }

  addSpot(routeId: string, init?: Partial<Omit<Spot, 'id' | 'routeId' | 'order'>>): Promise<Spot> {
    return this.lock(async () => {
      const route = await this.mustGet('routes', routeId);
      const order = await this.nextOrder(routeId);
      const spot: Spot = {
        id: newId(),
        routeId,
        order,
        name: emptyLocalized(init?.name),
        lat: init?.lat ?? null,
        lng: init?.lng ?? null,
        accuracyM: init?.accuracyM ?? null,
        notifyDistanceM: init?.notifyDistanceM ?? DEFAULT_NOTIFY_DISTANCE_M,
        stayMinutes: init?.stayMinutes ?? DEFAULT_STAY_MINUTES,
      };
      await this.s.apply([
        { type: 'put', table: 'spots', record: spot },
        this.touch(route),
      ]);
      return spot;
    });
  }

  updateSpot(
    id: string,
    patch: Partial<Omit<Spot, 'id' | 'routeId' | 'order'>>,
  ): Promise<Spot> {
    return this.lock(async () => {
      const spot = await this.mustGet('spots', id);
      const next: Spot = { ...spot, ...patch };
      const route = await this.mustGet('routes', spot.routeId);
      await this.s.apply([{ type: 'put', table: 'spots', record: next }, this.touch(route)]);
      return next;
    });
  }

  deleteSpot(id: string): Promise<void> {
    return this.lock(async () => {
      const spot = await this.mustGet('spots', id);
      const ops = await this.spotCascadeOps(id);
      const rest = (await this.getSequence(spot.routeId)).filter(
        (x) => !(x.kind === 'spot' && x.item.id === id),
      );
      ops.push(...renumberOps(rest));
      const route = await this.mustGet('routes', spot.routeId);
      ops.push(this.touch(route));
      await this.s.apply(ops);
    });
  }

  addTurn(
    routeId: string,
    init?: Partial<Omit<Turn, 'id' | 'routeId' | 'order'>>,
  ): Promise<Turn> {
    return this.lock(async () => {
      const route = await this.mustGet('routes', routeId);
      const order = await this.nextOrder(routeId);
      const turn: Turn = {
        id: newId(),
        routeId,
        order,
        lat: init?.lat ?? null,
        lng: init?.lng ?? null,
        accuracyM: init?.accuracyM ?? null,
        direction: init?.direction ?? 'left',
        landmark: init?.landmark ?? '',
      };
      await this.s.apply([{ type: 'put', table: 'turns', record: turn }, this.touch(route)]);
      return turn;
    });
  }

  updateTurn(
    id: string,
    patch: Partial<Omit<Turn, 'id' | 'routeId' | 'order'>>,
  ): Promise<Turn> {
    return this.lock(async () => {
      const turn = await this.mustGet('turns', id);
      const next: Turn = { ...turn, ...patch };
      const route = await this.mustGet('routes', turn.routeId);
      await this.s.apply([{ type: 'put', table: 'turns', record: next }, this.touch(route)]);
      return next;
    });
  }

  deleteTurn(id: string): Promise<void> {
    return this.lock(async () => {
      const turn = await this.mustGet('turns', id);
      const rest = (await this.getSequence(turn.routeId)).filter(
        (x) => !(x.kind === 'turn' && x.item.id === id),
      );
      const route = await this.mustGet('routes', turn.routeId);
      await this.s.apply([
        { type: 'delete', table: 'turns', id },
        ...renumberOps(rest),
        this.touch(route),
      ]);
    });
  }

  /** 地点・通知点を1つ上(-1)か下(+1)へ動かす */
  moveInSequence(routeId: string, id: string, delta: -1 | 1): Promise<void> {
    return this.lock(async () => {
      const seq = await this.getSequence(routeId);
      const i = seq.findIndex((x) => x.item.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= seq.length) return;
      [seq[i], seq[j]] = [seq[j], seq[i]];
      const route = await this.mustGet('routes', routeId);
      await this.s.apply([...renumberOps(seq), this.touch(route)]);
    });
  }

  // ---------- ネタ帳 ----------

  async listTalks(spotId: string, lang?: Lang): Promise<Talk[]> {
    const talks = await this.s.list('talks', { index: 'spotId', value: spotId });
    return talks.filter((t) => !lang || t.lang === lang).sort(byOrder);
  }

  addTalk(spotId: string, lang: Lang, point = '', memo = ''): Promise<Talk> {
    return this.lock(async () => {
      const spot = await this.mustGet('spots', spotId);
      const same = await this.listTalks(spotId, lang);
      const talk: Talk = {
        id: newId(),
        spotId,
        lang,
        order: same.length ? same[same.length - 1].order + 1 : 0,
        point,
        memo,
      };
      const route = await this.mustGet('routes', spot.routeId);
      await this.s.apply([{ type: 'put', table: 'talks', record: talk }, this.touch(route)]);
      return talk;
    });
  }

  updateTalk(id: string, patch: Partial<Pick<Talk, 'point' | 'memo'>>): Promise<Talk> {
    return this.lock(async () => {
      const talk = await this.mustGet('talks', id);
      const next: Talk = { ...talk, ...patch };
      const spot = await this.mustGet('spots', talk.spotId);
      const route = await this.mustGet('routes', spot.routeId);
      await this.s.apply([{ type: 'put', table: 'talks', record: next }, this.touch(route)]);
      return next;
    });
  }

  deleteTalk(id: string): Promise<void> {
    return this.lock(async () => {
      const talk = await this.mustGet('talks', id);
      const rest = (await this.listTalks(talk.spotId, talk.lang)).filter((t) => t.id !== id);
      const ops: WriteOp[] = [{ type: 'delete', table: 'talks', id }];
      rest.forEach((t, i) => {
        if (t.order !== i) ops.push({ type: 'put', table: 'talks', record: { ...t, order: i } });
      });
      await this.s.apply(ops);
    });
  }

  moveTalk(id: string, delta: -1 | 1): Promise<void> {
    return this.lock(async () => {
      const talk = await this.mustGet('talks', id);
      const list = await this.listTalks(talk.spotId, talk.lang);
      const i = list.findIndex((t) => t.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= list.length) return;
      [list[i], list[j]] = [list[j], list[i]];
      const ops: WriteOp[] = [];
      list.forEach((t, k) => {
        if (t.order !== k) ops.push({ type: 'put', table: 'talks', record: { ...t, order: k } });
      });
      await this.s.apply(ops);
    });
  }

  /** 地点ごと・言語ごとのネタの数 */
  async talkCounts(routeId: string): Promise<Record<string, Record<Lang, number>>> {
    const spots = await this.s.list('spots', { index: 'routeId', value: routeId });
    const out: Record<string, Record<Lang, number>> = {};
    for (const spot of spots) {
      const counts: Record<Lang, number> = { ja: 0, en: 0, ko: 0 };
      for (const t of await this.s.list('talks', { index: 'spotId', value: spot.id })) {
        if (t.point.trim()) counts[t.lang] += 1;
      }
      out[spot.id] = counts;
    }
    return out;
  }

  // ---------- 登録の抜けの確認 ----------

  /** 案内の言語で回るのに足りないものを挙げる(第2段階の開始前チェックでも使う) */
  async checkRoute(routeId: string, guideLang: Lang): Promise<Issue[]> {
    const seq = await this.getSequence(routeId);
    const issues: Issue[] = [];
    if (!seq.some((x) => x.kind === 'spot')) {
      issues.push({ kind: 'no-spots', targetId: null, targetType: 'route' });
    }
    const counts = await this.talkCounts(routeId);
    for (const entry of seq) {
      const { item } = entry;
      if (item.lat === null || item.lng === null) {
        issues.push({ kind: 'no-position', targetId: item.id, targetType: entry.kind });
      }
      if (entry.kind === 'spot') {
        if (!entry.item.name[guideLang].trim()) {
          issues.push({ kind: 'no-name', targetId: item.id, targetType: 'spot' });
        }
        if (!counts[item.id]?.[guideLang]) {
          issues.push({ kind: 'no-talk', targetId: item.id, targetType: 'spot' });
        }
      }
    }
    return issues;
  }

  // ---------- 設定 ----------

  async getSettings(fallbackLang: Lang): Promise<Settings> {
    const base = defaultSettings(fallbackLang);
    const stored = await this.s.get('settings', 'device');
    // 項目が増える前に保存した設定にも、新しい項目の初期値を足す
    return stored ? { ...base, ...stored, voices: { ...base.voices, ...stored.voices } } : base;
  }

  saveSettings(settings: Settings): Promise<void> {
    return this.lock(async () => {
      await this.s.apply([{ type: 'put', table: 'settings', record: settings }]);
    });
  }

  // ---------- バックアップ ----------

  async exportAll(): Promise<Backup> {
    const tables = {} as Backup['tables'];
    for (const t of CONTENT_TABLES) {
      (tables as Record<string, unknown[]>)[t] = await this.s.list(t);
    }
    return { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: this.now(), tables };
  }

  /** バックアップを読み込む。同じIDのデータは上書きし、それ以外は残す */
  importAll(data: unknown): Promise<{ routes: number }> {
    return this.lock(async () => {
      const backup = parseBackup(data);
      const ops: WriteOp[] = [];
      for (const t of CONTENT_TABLES) {
        for (const record of backup.tables[t]) {
          ops.push({ type: 'put', table: t, record } as WriteOp);
        }
      }
      await this.s.apply(ops);
      return { routes: backup.tables.routes.length };
    });
  }

  // ---------- 内部 ----------

  /**
   * 読んでから書く処理を1つずつ順番に行う。
   * 名前の自動保存と位置の登録が同時に走っても、互いの変更を上書きしないようにする。
   */
  private lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async mustGet<K extends TableName>(table: K, id: string): Promise<TableMap[K]> {
    const rec = await this.s.get(table, id);
    if (!rec) throw new NotFoundError(table, id);
    return rec;
  }

  private async nextOrder(routeId: string): Promise<number> {
    const seq = await this.getSequence(routeId);
    return seq.length ? seq[seq.length - 1].item.order + 1 : 0;
  }

  private touch(route: Route): WriteOp {
    return { type: 'put', table: 'routes', record: { ...route, updatedAt: this.now() } };
  }

  private async spotCascadeOps(spotId: string): Promise<WriteOp[]> {
    const [talks, logs] = await Promise.all([
      this.s.list('talks', { index: 'spotId', value: spotId }),
      this.s.list('tour_logs', { index: 'spotId', value: spotId }),
    ]);
    return [
      ...talks.map((t): WriteOp => ({ type: 'delete', table: 'talks', id: t.id })),
      ...logs.map((l): WriteOp => ({ type: 'delete', table: 'tour_logs', id: l.id })),
      { type: 'delete', table: 'spots', id: spotId },
    ];
  }
}

export class NotFoundError extends Error {
  constructor(table: string, id: string) {
    super(`${table}/${id} not found`);
    this.name = 'NotFoundError';
  }
}

export class BackupFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupFormatError';
  }
}

function renumberOps(seq: SequenceItem[]): WriteOp[] {
  const ops: WriteOp[] = [];
  seq.forEach((entry, i) => {
    if (entry.item.order === i) return;
    if (entry.kind === 'spot') {
      ops.push({ type: 'put', table: 'spots', record: { ...entry.item, order: i } });
    } else {
      ops.push({ type: 'put', table: 'turns', record: { ...entry.item, order: i } });
    }
  });
  return ops;
}

function dedupe(ops: WriteOp[]): WriteOp[] {
  const seen = new Set<string>();
  return ops.filter((op) => {
    const key = `${op.type}:${op.table}:${op.type === 'delete' ? op.id : op.record.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isNumOrNull = (v: unknown) => v === null || isNum(v);
const isLang = (v: unknown): v is Lang => LANGS.includes(v as Lang);
const isLocalized = (v: unknown) => isObj(v) && LANGS.every((l) => isStr(v[l]));
const DIRECTIONS: readonly TurnDirection[] = [
  'left', 'right', 'straight', 'slight-left', 'slight-right', 'u-turn',
];

const validators: { [K in ContentTable]: (r: Record<string, unknown>) => boolean } = {
  routes: (r) => isLocalized(r.name) && isNum(r.plannedMinutes) && isStr(r.createdAt) && isStr(r.updatedAt),
  spots: (r) =>
    isStr(r.routeId) && isNum(r.order) && isLocalized(r.name) && isNumOrNull(r.lat) &&
    isNumOrNull(r.lng) && isNumOrNull(r.accuracyM) && isNum(r.notifyDistanceM) && isNum(r.stayMinutes),
  talks: (r) => isStr(r.spotId) && isLang(r.lang) && isNum(r.order) && isStr(r.point) && isStr(r.memo),
  turns: (r) =>
    isStr(r.routeId) && isNum(r.order) && isNumOrNull(r.lat) && isNumOrNull(r.lng) &&
    isNumOrNull(r.accuracyM) && DIRECTIONS.includes(r.direction as TurnDirection) && isStr(r.landmark),
  tours: (r) => isStr(r.routeId) && isStr(r.startedAt) && isLang(r.guideLang),
  tour_logs: (r) => isStr(r.tourId) && isStr(r.spotId),
};

export function parseBackup(data: unknown): Backup {
  if (!isObj(data) || (data.app !== BACKUP_APP && !LEGACY_BACKUP_APPS.includes(String(data.app)))) {
    throw new BackupFormatError('not-walking-tour-guide-support');
  }
  if (!isNum(data.version) || data.version > BACKUP_VERSION) {
    throw new BackupFormatError('unsupported-version');
  }
  if (!isObj(data.tables)) throw new BackupFormatError('broken');
  const tables = data.tables;
  for (const t of CONTENT_TABLES) {
    const rows = tables[t] ?? [];
    if (!Array.isArray(rows)) throw new BackupFormatError('broken');
    for (const row of rows) {
      if (!isObj(row) || !isStr(row.id) || !validators[t](row)) {
        throw new BackupFormatError('broken');
      }
    }
    tables[t] = rows;
  }
  return data as unknown as Backup;
}
