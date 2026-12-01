import { describe, expect, it } from 'vitest';
import { sunDay, sunState } from '../src/core/sun';

// 国立天文台 暦計算室「日の出入り 広島」(緯度34.3833° 経度132.4500°)の値と比べる
// https://eco.mtk.nao.ac.jp/koyomi/dni/2026/s3512.html など
const HIROSHIMA = { lat: 34.3833, lng: 132.45 };
const hm = (d: Date) => d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
const at = (s: string) => new Date(s + '+09:00');

describe('日の出・日の入り', () => {
  it.each([
    ['2026-12-02', '6:59', '17:00'],
    ['2026-10-01', '6:04', '17:55'],
    ['2026-02-01', '7:08', '17:40'],
    ['2026-11-15', '6:43', '17:06'],
  ])('%s の広島は 日の出 %s・日の入り %s(誤差1分以内)', (day, rise, set) => {
    const r = sunDay(at(`${day}T12:00:00`), HIROSHIMA);
    if (r.kind !== 'normal') throw new Error(r.kind);
    const toMin = (t: string) => Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]);
    expect(Math.abs(hm(r.sunrise) - toMin(rise))).toBeLessThanOrEqual(1);
    expect(Math.abs(hm(r.sunset) - toMin(set))).toBeLessThanOrEqual(1);
  });

  it('日付の境目に近い時刻でも、その日の値を返す', () => {
    const a = sunDay(at('2026-12-02T00:05:00'), HIROSHIMA);
    const b = sunDay(at('2026-12-02T23:55:00'), HIROSHIMA);
    expect(a).toEqual(b);
  });

  it('昼・夜と、次に切り替わる時刻', () => {
    const morning = sunState(at('2026-12-02T05:00:00'), HIROSHIMA);
    expect(morning.dark).toBe(true);
    expect(Math.abs(hm(morning.next) - (6 * 60 + 59))).toBeLessThanOrEqual(1);
    const noon = sunState(at('2026-12-02T12:00:00'), HIROSHIMA);
    expect(noon.dark).toBe(false);
    expect(Math.abs(hm(noon.next) - 17 * 60)).toBeLessThanOrEqual(1);
    const night = sunState(at('2026-12-02T20:00:00'), HIROSHIMA);
    expect(night.dark).toBe(true);
    expect(night.next.getDate()).toBe(3); // 翌朝の日の出
    expect(Math.abs(hm(night.next) - (6 * 60 + 59))).toBeLessThanOrEqual(1);
  });

  it('白夜・極夜でも止まらない', () => {
    const tromso = { lat: 69.65, lng: 18.96 };
    expect(sunDay(at('2026-06-21T12:00:00'), tromso).kind).toBe('polar-day');
    expect(sunDay(at('2026-12-21T12:00:00'), tromso).kind).toBe('polar-night');
    expect(sunState(at('2026-12-21T12:00:00'), tromso).dark).toBe(true);
  });
});
