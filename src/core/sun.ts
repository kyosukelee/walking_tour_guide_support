// 日の出・日の入りの計算(ネットにつながずに端末内で計算する)
// 方式: NOAA(米国海洋大気庁)の太陽位置の計算式。大気の屈折と太陽の半径を見込んで
// 太陽の中心が高度 -0.833° になる時刻を日の出・日の入りとする。国立天文台の暦と1分以内で合う。

import type { LatLng } from './geo';

/** 位置が分からないときの基準: 広島市(平和記念公園付近) */
export const DEFAULT_SUN_LOCATION: LatLng = { lat: 34.3853, lng: 132.4553 };

export type SunDay =
  | { kind: 'normal'; sunrise: Date; sunset: Date }
  | { kind: 'polar-day' } // 一日中沈まない
  | { kind: 'polar-night' }; // 一日中昇らない

const DAY_MS = 86_400_000;
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

/** ユリウス世紀(2000年1月1日12時からの経過) */
const century = (ms: number) => (ms / DAY_MS + 2440587.5 - 2451545) / 36525;

function solar(t: number) {
  const L0 = (280.46646 + t * (36000.76983 + 0.0003032 * t)) % 360;
  const M = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const C =
    Math.sin(rad(M)) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * t) +
    Math.sin(rad(3 * M)) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps0 = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(rad(omega));
  const decl = Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda)));
  const y = Math.tan(rad(eps / 2)) ** 2;
  const E =
    y * Math.sin(2 * rad(L0)) -
    2 * e * Math.sin(rad(M)) +
    4 * e * y * Math.sin(rad(M)) * Math.cos(2 * rad(L0)) -
    0.5 * y * y * Math.sin(4 * rad(L0)) -
    1.25 * e * e * Math.sin(2 * rad(M));
  return { decl, eqTimeMin: 4 * deg(E) };
}

/** cos(時角)。1を超えると一日中昇らず、-1を下回ると一日中沈まない */
function cosHourAngle(lat: number, decl: number): number {
  return (
    Math.cos(rad(90.833)) / (Math.cos(rad(lat)) * Math.cos(decl)) -
    Math.tan(rad(lat)) * Math.tan(decl)
  );
}

/** 日の出(rise=true)か日の入りの時刻を、その日の0時(UTC)からの分で返す */
function eventMinutes(rise: boolean, dayStartMs: number, at: number, { lat, lng }: LatLng): number | null {
  const { decl, eqTimeMin } = solar(century(dayStartMs + at * 60_000));
  const c = cosHourAngle(lat, decl);
  if (c > 1 || c < -1) return null;
  const ha = deg(Math.acos(c)) * (rise ? 1 : -1);
  return 720 - 4 * (lng + ha) - eqTimeMin;
}

/** date の日(端末の暦の日付)の日の出・日の入り */
export function sunDay(date: Date, where: LatLng): SunDay {
  const dayStart = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const noon = solar(century(dayStart + 720 * 60_000 - where.lng * 4 * 60_000));
  const c = cosHourAngle(where.lat, noon.decl);
  if (c < -1) return { kind: 'polar-day' };
  if (c > 1) return { kind: 'polar-night' };
  const refine = (rise: boolean) => {
    // 1回目の時刻で太陽の位置を計算し直して精度を上げる
    const first = eventMinutes(rise, dayStart, 720 - 4 * where.lng, where) ?? 720;
    return eventMinutes(rise, dayStart, first, where) ?? first;
  };
  return {
    kind: 'normal',
    sunrise: new Date(dayStart + refine(true) * 60_000),
    sunset: new Date(dayStart + refine(false) * 60_000),
  };
}

export interface SunState {
  /** 今が夜(日の入りから日の出まで)か */
  dark: boolean;
  /** 次に昼夜が切り替わる時刻。白夜・極夜の日は翌日の0時(次の確認時刻) */
  next: Date;
}

/** now の時点で昼か夜か、次に切り替わるのはいつか */
export function sunState(now: Date, where: LatLng): SunState {
  const today = sunDay(now, where);
  const nextMidnight = new Date(now);
  nextMidnight.setHours(24, 0, 0, 0);
  if (today.kind === 'polar-day') return { dark: false, next: nextMidnight };
  if (today.kind === 'polar-night') return { dark: true, next: nextMidnight };
  if (now < today.sunrise) return { dark: true, next: today.sunrise };
  if (now < today.sunset) return { dark: false, next: today.sunset };
  const tomorrow = sunDay(new Date(now.getTime() + DAY_MS), where);
  return { dark: true, next: tomorrow.kind === 'normal' ? tomorrow.sunrise : nextMidnight };
}
