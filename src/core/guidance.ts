// ツアー中の通知の判定。位置が届くたびに「今、何を耳に届けるか」を決める。
// 画面にもブラウザにも依存しない(Expo 版でもそのまま使う)。
import { distanceM, type LatLng } from './geo';
import {
  arrivePhrase,
  nextTargetPhrase,
  pointPhrase,
  pointsDonePhrase,
  routeDonePhrase,
  skippedPhrase,
  turnPhrase,
  waitingFixPhrase,
} from './phrases';
import { pickName } from './repo';
import type { Position } from './ports';
import type { Lang, SequenceItem, Talk, TurnDirection } from './types';

export type ChimeKind = 'turn' | 'arrive' | 'info';
export type UtteranceKind = 'turn' | 'arrive' | 'point' | 'info';

/** 耳に届ける1回分 */
export interface Utterance {
  kind: UtteranceKind;
  text: string;
  lang: Lang;
  /** 読み上げの前に鳴らす合図音。null なら鳴らさない */
  chime: ChimeKind | null;
  /** 大きいほど先に流す(設計書: 道順=高、到着・要点=中、その他=低) */
  priority: number;
}

export const PRIORITY: Record<UtteranceKind, number> = { turn: 3, arrive: 2, point: 2, info: 1 };

export interface GuideStop extends LatLng {
  kind: 'spot';
  id: string;
  name: string;
  notifyM: number;
  points: string[];
}

export interface GuideTurn extends LatLng {
  kind: 'turn';
  id: string;
  direction: TurnDirection;
}

export type GuideItem = GuideStop | GuideTurn;

export interface GuidanceOptions {
  /** 曲がり角の何m手前で知らせるか(設計書の初期値: 約30m) */
  turnDistanceM: number;
  /** これより誤差の大きい位置は判定に使わない */
  maxAccuracyM: number;
  /** 次の目標の何個先まで見るか(取りこぼした通知点を飛ばして進めるため) */
  lookahead: number;
  /** 到着したら要点も続けて読むか(既定はボタンを押したときだけ) */
  autoReadPoints: boolean;
}

export const DEFAULT_GUIDANCE: GuidanceOptions = {
  turnDistanceM: 30,
  maxAccuracyM: 40,
  lookahead: 2,
  autoReadPoints: false,
};

/** 登録データから、案内に使う並びを作る。位置のない地点・通知点は外し、その id を返す */
export function buildGuideItems(
  seq: SequenceItem[],
  talksBySpot: Map<string, Talk[]>,
  lang: Lang,
): { items: GuideItem[]; withoutPosition: string[] } {
  const items: GuideItem[] = [];
  const withoutPosition: string[] = [];
  for (const entry of seq) {
    const { item } = entry;
    if (item.lat === null || item.lng === null) {
      withoutPosition.push(item.id);
      continue;
    }
    if (entry.kind === 'turn') {
      items.push({ kind: 'turn', id: item.id, direction: entry.item.direction, lat: item.lat, lng: item.lng });
    } else {
      const points = (talksBySpot.get(item.id) ?? [])
        .filter((t) => t.lang === lang && t.point.trim())
        .sort((a, b) => a.order - b.order)
        .map((t) => t.point.trim());
      items.push({
        kind: 'spot',
        id: item.id,
        name: pickName(entry.item.name, lang),
        notifyM: entry.item.notifyDistanceM,
        points,
        lat: item.lat,
        lng: item.lng,
      });
    }
  }
  return { items, withoutPosition };
}

export interface GuidanceStatus {
  /** 次に向かう地点(通知点は除く) */
  nextStop: GuideStop | null;
  /** 次の地点までの直線距離(位置が未取得なら null) */
  distanceToNextStopM: number | null;
  /** 今いる地点(到着の通知のあと、要点を読み終えるか飛ばすまで) */
  current: GuideStop | null;
  pointsRead: number;
  finished: boolean;
  lastPosition: Position | null;
  /** 直近の位置が誤差の大きさで判定に使われなかった */
  lowAccuracy: boolean;
}

export class GuidanceEngine {
  private readonly items: GuideItem[];
  private readonly lang: Lang;
  private readonly opts: GuidanceOptions;
  /** 次に届く予定の項目の位置 */
  private next = 0;
  private current: GuideStop | null = null;
  private pointsRead = 0;
  private lastPosition: Position | null = null;
  private lowAccuracy = false;

  constructor(items: GuideItem[], lang: Lang, opts: Partial<GuidanceOptions> = {}) {
    this.items = items;
    this.lang = lang;
    this.opts = { ...DEFAULT_GUIDANCE, ...opts };
  }

  /** 位置が届いたとき。知らせることがあれば返す(1回の位置で知らせるのは1項目まで) */
  onPosition(p: Position): Utterance[] {
    if (p.accuracyM > this.opts.maxAccuracyM) {
      this.lowAccuracy = true;
      return [];
    }
    this.lowAccuracy = false;
    this.lastPosition = p;
    const end = Math.min(this.items.length, this.next + 1 + this.opts.lookahead);
    for (let k = this.next; k < end; k++) {
      const item = this.items[k];
      const limit = item.kind === 'turn' ? this.opts.turnDistanceM : item.notifyM;
      if (distanceM(p, item) > limit) continue;
      // 手前の項目は取りこぼしたものとして黙って進める
      this.next = k + 1;
      return item.kind === 'turn' ? [this.turn(item)] : this.arrive(item);
    }
    return [];
  }

  /**
   * メインの操作(イヤホンのダブルタップ)。
   * 地点にいれば次の要点、読み終えたら「以上」、それ以外は次の目的地と距離。
   */
  primary(): Utterance[] {
    const cur = this.current;
    if (cur) {
      if (this.pointsRead < cur.points.length) {
        const i = this.pointsRead++;
        return [this.say('point', pointPhrase(this.lang, i, cur.points[i]), null)];
      }
      this.current = null;
      if (cur.points.length) return [this.say('info', pointsDonePhrase(this.lang), null)];
    }
    return [this.nextTargetInfo()];
  }

  /** 今の地点、またはまだ着いていない次の地点を飛ばす */
  skip(): Utterance[] {
    if (this.current) {
      this.current = null;
      return [this.nextTargetInfo()];
    }
    const idx = this.items.findIndex((it, i) => i >= this.next && it.kind === 'spot');
    if (idx < 0) return [this.say('info', routeDonePhrase(this.lang), null)];
    const stop = this.items[idx] as GuideStop;
    this.next = idx + 1;
    return [this.say('info', skippedPhrase(this.lang, stop.name), null), this.nextTargetInfo()];
  }

  status(): GuidanceStatus {
    const nextStop = this.nextStop();
    return {
      nextStop,
      distanceToNextStopM:
        nextStop && this.lastPosition ? Math.round(distanceM(this.lastPosition, nextStop)) : null,
      current: this.current,
      pointsRead: this.pointsRead,
      finished: this.next >= this.items.length && !this.current,
      lastPosition: this.lastPosition,
      lowAccuracy: this.lowAccuracy,
    };
  }

  // ---------- 内部 ----------

  private nextStop(): GuideStop | null {
    for (let i = this.next; i < this.items.length; i++) {
      const it = this.items[i];
      if (it.kind === 'spot') return it;
    }
    return null;
  }

  private nextTargetInfo(): Utterance {
    const stop = this.nextStop();
    if (!stop) return this.say('info', routeDonePhrase(this.lang), null);
    if (!this.lastPosition) return this.say('info', waitingFixPhrase(this.lang), null);
    return this.say('info', nextTargetPhrase(this.lang, stop.name, distanceM(this.lastPosition, stop)), null);
  }

  private turn(item: GuideTurn): Utterance {
    return this.say('turn', turnPhrase(this.lang, item.direction), 'turn');
  }

  private arrive(stop: GuideStop): Utterance[] {
    this.current = stop;
    this.pointsRead = 0;
    const last = !this.items.slice(this.next).some((it) => it.kind === 'spot');
    const out = [this.say('arrive', arrivePhrase(this.lang, stop.name, stop.points.length, last), 'arrive')];
    if (this.opts.autoReadPoints) {
      stop.points.forEach((p, i) => out.push(this.say('point', pointPhrase(this.lang, i, p), null)));
      this.pointsRead = stop.points.length;
    }
    return out;
  }

  private say(kind: UtteranceKind, text: string, chime: ChimeKind | null): Utterance {
    return { kind, text, lang: this.lang, chime, priority: PRIORITY[kind] };
  }
}
