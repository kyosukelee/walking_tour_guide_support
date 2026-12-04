// 試運転: 登録した地点と通知点の位置をつないだ線の上を、歩いたことにして位置を流す。
// 机の上で通知の流れを確かめるため(現地に行く前のバグ出し、デモ用)。
import { distanceM, type LatLng } from './geo';
import type { LocationWatcher, Position } from './ports';

/** 2点の間を t(0〜1)で結ぶ */
const lerp = (a: LatLng, b: LatLng, t: number): LatLng => ({
  lat: a.lat + (b.lat - a.lat) * t,
  lng: a.lng + (b.lng - a.lng) * t,
});

/**
 * 歩く道筋を、stepM ごとの点の並びにする。
 * 最初の地点に近づくところから聞けるよう、leadInM 手前から歩き始める。
 */
export function buildTrack(points: LatLng[], stepM: number, leadInM = 100): LatLng[] {
  if (points.length === 0) return [];
  const path = [...points];
  if (points.length >= 2) {
    const d = distanceM(points[0], points[1]) || 1;
    path.unshift(lerp(points[0], points[1], -leadInM / d));
  }
  const track: LatLng[] = [path[0]];
  for (let i = 1; i < path.length; i++) {
    const d = distanceM(path[i - 1], path[i]);
    const n = Math.max(1, Math.round(d / stepM));
    for (let k = 1; k <= n; k++) track.push(lerp(path[i - 1], path[i], k / n));
  }
  return track;
}

export interface SimulationOptions {
  /** 歩く速さ(m/秒)。人の歩きはおよそ1.2 */
  speedMps: number;
  /** 何倍速で流すか */
  multiplier: number;
  /** 何ミリ秒ごとに位置を出すか(実機の GPS はおよそ1秒ごと) */
  tickMs: number;
}

export class SimulatedWatcher implements LocationWatcher {
  private readonly points: LatLng[];
  private readonly opts: SimulationOptions;
  private readonly onEnd?: () => void;

  constructor(points: LatLng[], opts: SimulationOptions, onEnd?: () => void) {
    this.points = points;
    this.opts = opts;
    this.onEnd = onEnd;
  }

  watch(onPosition: (p: Position) => void): () => void {
    const { speedMps, multiplier, tickMs } = this.opts;
    const stepM = (speedMps * multiplier * tickMs) / 1000;
    const track = buildTrack(this.points, Math.max(0.5, stepM));
    let i = 0;
    const timer = setInterval(() => {
      if (i >= track.length) {
        clearInterval(timer);
        this.onEnd?.();
        return;
      }
      onPosition({ ...track[i], accuracyM: 8 });
      i++;
    }, tickMs);
    return () => clearInterval(timer);
  }
}
