import { describe, expect, it, vi } from 'vitest';
import { Announcer, type ChimePort, type SpeechPort } from '../src/core/announcer';
import { buildGuideItems, GuidanceEngine, type GuideItem } from '../src/core/guidance';
import { arrivePhrase, nextTargetPhrase, pointPhrase, turnPhrase } from '../src/core/phrases';
import { mapMediaAction, TourController } from '../src/core/tour';
import type { SequenceItem, Talk } from '../src/core/types';

// 北へまっすぐ歩くルート。緯度0.001度 ≒ 111m
const BASE = { lat: 34.39, lng: 132.45 };
const north = (m: number) => ({ lat: BASE.lat + m / 111_195, lng: BASE.lng });
const at = (m: number, accuracyM = 5) => ({ ...north(m), accuracyM });

const items: GuideItem[] = [
  { kind: 'spot', id: 's1', name: '原爆ドーム', notifyM: 50, points: ['1915年に完成', '設計はヤン・レツル'], ...north(200) },
  { kind: 'turn', id: 't1', direction: 'left', ...north(400) },
  { kind: 'spot', id: 's2', name: '本川小', notifyM: 30, points: ['爆心地から約410m'], ...north(600) },
];

describe('通知の判定', () => {
  it('地点の50m手前で「まもなく」、曲がり角の30m手前で道順を知らせる', () => {
    const e = new GuidanceEngine(items, 'ja');
    expect(e.onPosition(at(0))).toEqual([]);
    expect(e.onPosition(at(140))).toEqual([]); // 60m 手前
    const arrive = e.onPosition(at(155)); // 45m 手前
    expect(arrive.map((u) => [u.kind, u.text, u.chime])).toEqual([
      ['arrive', 'まもなく原爆ドーム。要点は2つ', 'arrive'],
    ]);
    expect(e.onPosition(at(200))).toEqual([]); // 同じ地点で繰り返さない
    expect(e.onPosition(at(360))).toEqual([]); // 角の40m手前
    expect(e.onPosition(at(375)).map((u) => u.text)).toEqual(['次の角を左']);
  });

  it('最後の地点では「最後の地点」と添える', () => {
    const e = new GuidanceEngine(items, 'ja');
    e.onPosition(at(200));
    e.onPosition(at(400));
    expect(e.onPosition(at(590))[0].text).toBe('まもなく本川小。最後の地点。要点は1つ');
  });

  it('誤差の大きい位置は判定に使わない', () => {
    const e = new GuidanceEngine(items, 'ja');
    expect(e.onPosition(at(200, 80))).toEqual([]);
    expect(e.status().lowAccuracy).toBe(true);
    expect(e.onPosition(at(200, 10))).toHaveLength(1);
    expect(e.status().lowAccuracy).toBe(false);
  });

  it('通知点を取りこぼしても、先の地点で追いつく', () => {
    const e = new GuidanceEngine(items, 'ja');
    e.onPosition(at(200));
    // 角を通り過ぎて、いきなり次の地点の近く
    expect(e.onPosition(at(590)).map((u) => u.kind)).toEqual(['arrive']);
    expect(e.status().finished).toBe(false); // 要点が残っている
  });

  it('メインの操作: 要点を1つずつ → 以上 → 次の目的地と距離', () => {
    const e = new GuidanceEngine(items, 'ja');
    expect(e.primary()[0].text).toBe('位置を確認しています');
    e.onPosition(at(160));
    expect(e.primary()[0].text).toBe('1つ目、1915年に完成');
    expect(e.primary()[0].text).toBe('2つ目、設計はヤン・レツル');
    expect(e.primary()[0].text).toBe('要点は以上');
    expect(e.primary()[0].text).toBe('次は本川小、あと440メートル');
  });

  it('飛ばす: 今の地点を終える / 着く前の地点を飛ばす / 最後は「すべて回りました」', () => {
    const e = new GuidanceEngine(items, 'ja');
    expect(e.skip().map((u) => u.text)).toEqual(['原爆ドームを飛ばします', '位置を確認しています']);
    e.onPosition(at(590));
    expect(e.status().current?.id).toBe('s2');
    expect(e.skip().map((u) => u.text)).toEqual(['すべての地点を回りました']);
    expect(e.status().finished).toBe(true);
  });

  it('要点の自動読み上げを有効にすると、到着に続けて全部読む', () => {
    const e = new GuidanceEngine(items, 'en', { autoReadPoints: true });
    const out = e.onPosition(at(160));
    expect(out.map((u) => u.kind)).toEqual(['arrive', 'point', 'point']);
    expect(out[1].text).toBe('Point 1. 1915年に完成');
  });

  it('登録データから案内の並びを作る。位置のないものは外し、案内の言語の要点だけを使う', () => {
    const seq: SequenceItem[] = [
      { kind: 'spot', item: { id: 'a', routeId: 'r', order: 0, name: { ja: 'ドーム', en: 'Dome', ko: '' }, lat: 1, lng: 2, accuracyM: null, notifyDistanceM: 40, stayMinutes: 10 } },
      { kind: 'turn', item: { id: 'b', routeId: 'r', order: 1, lat: null, lng: null, accuracyM: null, direction: 'right', landmark: '' } },
      { kind: 'spot', item: { id: 'c', routeId: 'r', order: 2, name: { ja: '', en: 'School', ko: '' }, lat: 3, lng: 4, accuracyM: null, notifyDistanceM: 50, stayMinutes: 10 } },
    ];
    const talk = (id: string, lang: 'ja' | 'en', order: number, point: string): Talk => ({ id, spotId: 'a', lang, order, point, memo: '' });
    const talks = new Map([['a', [talk('2', 'en', 1, 'second'), talk('1', 'en', 0, 'first'), talk('3', 'ja', 0, '日本語'), talk('4', 'en', 2, '  ')]]]);
    const { items: built, withoutPosition } = buildGuideItems(seq, talks, 'en');
    expect(withoutPosition).toEqual(['b']);
    expect(built.map((i) => i.id)).toEqual(['a', 'c']);
    expect(built[0]).toMatchObject({ name: 'Dome', notifyM: 40, points: ['first', 'second'] });
    // 英語名がなければ他の言語の名前で読む
    expect((built[1] as { name: string }).name).toBe('School');
    const ja = buildGuideItems(seq, talks, 'ja').items;
    expect((ja[1] as { name: string }).name).toBe('School');
  });
});

describe('3言語の文言', () => {
  it('道順・到着・要点・距離', () => {
    expect(turnPhrase('en', 'right')).toBe('Turn right at the next corner');
    expect(turnPhrase('ko', 'u-turn')).toBe('여기서 되돌아가기');
    expect(arrivePhrase('en', 'Atomic Bomb Dome', 1, false)).toBe('Atomic Bomb Dome ahead. 1 key point');
    expect(arrivePhrase('ko', '원폭 돔', 3, false)).toBe('곧 원폭 돔. 요점은 3가지');
    expect(arrivePhrase('ja', 'ドーム', 0, false)).toBe('まもなくドーム');
    expect(pointPhrase('ja', 9, 'x')).toBe('10番目、x');
    expect(nextTargetPhrase('ja', 'A', 3)).toBe('次はA、あと10メートル');
    expect(nextTargetPhrase('ko', 'A', 126)).toBe('다음은 A, 130미터 남음');
  });
});

function fakePorts() {
  const log: string[] = [];
  let finish: (() => void) | null = null;
  const speech: SpeechPort = {
    speak: (text) => {
      log.push(`speak:${text}`);
      return new Promise<void>((r) => (finish = r));
    },
    cancel: () => {
      log.push('cancel');
      finish?.();
    },
  };
  const chime: ChimePort = { play: async (k) => void log.push(`chime:${k}`) };
  const done = async () => {
    finish?.();
    finish = null;
    await new Promise((r) => setTimeout(r, 0));
  };
  return { log, speech, chime, done };
}

const u = (text: string, priority = 2, chime: 'turn' | 'arrive' | null = null) => ({ kind: 'info' as const, text, lang: 'ja' as const, chime, priority });

describe('読み上げの順番待ち', () => {
  it('1つずつ、優先度の高い順に、合図音のあとで読む', async () => {
    const p = fakePorts();
    const a = new Announcer(p.speech, p.chime, { gapMs: 0, sleep: async () => {} });
    a.enqueue([u('A', 2, 'arrive')]);
    a.enqueue([u('B', 1), u('C', 3, 'turn')]);
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log).toEqual(['chime:arrive', 'speak:A']);
    await p.done();
    await p.done();
    await p.done();
    expect(p.log).toEqual(['chime:arrive', 'speak:A', 'chime:turn', 'speak:C', 'speak:B']);
  });

  it('止める・繰り返す。繰り返しは合図音なしで、すぐ流す', async () => {
    const p = fakePorts();
    const sleep = vi.fn(async () => {});
    const a = new Announcer(p.speech, p.chime, { gapMs: 2000, sleep });
    a.enqueue([u('A'), u('B')]);
    await new Promise((r) => setTimeout(r, 0));
    a.stop();
    a.replayLast();
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log).toEqual(['speak:A', 'cancel', 'speak:A']);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('消音中とイヤホンが外れている間は流さず、捨てる', async () => {
    const p = fakePorts();
    const a = new Announcer(p.speech, p.chime, { gapMs: 0, sleep: async () => {} });
    a.enqueue([u('A')]);
    await new Promise((r) => setTimeout(r, 0));
    a.setOutputLost(true); // 付け替えで接続が切れた
    expect(p.log).toEqual(['speak:A', 'cancel']);
    a.enqueue([u('B')]);
    a.setOutputLost(false);
    a.setMuted(true);
    a.enqueue([u('C')]);
    a.setMuted(false);
    a.enqueue([u('D')]);
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log).toEqual(['speak:A', 'cancel', 'speak:D']);
  });
});

describe('イヤホンの合図と操作', () => {
  it('両耳: 前へ=繰り返す、次へ=飛ばす。片耳: どちらも繰り返す', () => {
    expect(mapMediaAction('playpause', false)).toBe('primary');
    expect(mapMediaAction('previous', false)).toBe('repeat');
    expect(mapMediaAction('next', false)).toBe('skip');
    expect(mapMediaAction('playpause', true)).toBe('primary');
    expect(mapMediaAction('previous', true)).toBe('repeat');
    expect(mapMediaAction('next', true)).toBe('repeat');
  });

  it('読み上げ中のメイン操作は止めるだけ。止まっていれば次の要点', async () => {
    const p = fakePorts();
    const announcer = new Announcer(p.speech, p.chime, { gapMs: 0, sleep: async () => {} });
    const tour = new TourController(new GuidanceEngine(items, 'ja'), announcer);
    tour.onPosition(at(160));
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log).toEqual(['chime:arrive', 'speak:まもなく原爆ドーム。要点は2つ']);
    tour.command('primary'); // 読み上げ中 → 止める
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log.at(-1)).toBe('cancel');
    tour.command('primary'); // 次の要点
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log.at(-1)).toBe('speak:1つ目、1915年に完成');
    tour.command('repeat');
    await new Promise((r) => setTimeout(r, 0));
    expect(p.log.slice(-2)).toEqual(['cancel', 'speak:1つ目、1915年に完成']);
  });
});

describe('試運転の道筋', () => {
  it('地点の手前から歩き始め、各地点を通り、一定の間隔で進む', async () => {
    const { buildTrack } = await import('../src/core/simulate');
    const { distanceM } = await import('../src/core/geo');
    const pts = [north(0), north(300), north(500)];
    const track = buildTrack(pts, 10, 100);
    expect(distanceM(track[0], pts[0])).toBeGreaterThan(99);
    expect(distanceM(track[0], pts[0])).toBeLessThan(101);
    for (const p of pts) expect(track.some((t) => distanceM(t, p) < 0.5)).toBe(true);
    for (let i = 1; i < track.length; i++) expect(distanceM(track[i - 1], track[i])).toBeLessThan(10.5);
  });

  it('試運転で流した位置で、通知が順に出る', async () => {
    const { buildTrack } = await import('../src/core/simulate');
    const e = new GuidanceEngine(items, 'ja');
    const said: string[] = [];
    for (const p of buildTrack(items, 5)) said.push(...e.onPosition({ ...p, accuracyM: 8 }).map((u) => u.text));
    expect(said).toEqual(['まもなく原爆ドーム。要点は2つ', '次の角を左', 'まもなく本川小。最後の地点。要点は1つ']);
  });
});
