import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { IndexedDbStorage, DB_NAME } from '../src/adapters/pwa/indexedDbStorage';
import { BackupFormatError, Repo, parseBackup } from '../src/core/repo';
import { distanceM, parseLatLng } from '../src/core/geo';
import { DICTS, detectLang, makeT } from '../src/core/i18n';

let repo: Repo;
let storage: IndexedDbStorage;
let tick = 0;

beforeEach(async () => {
  storage = await IndexedDbStorage.open(new IDBFactory(), DB_NAME);
  tick = 0;
  repo = new Repo(storage, () => new Date(Date.UTC(2026, 11, 2, 0, 0, tick++)).toISOString());
});

describe('ルートと地点', () => {
  it('ルートを作って一覧に出る', async () => {
    const r = await repo.createRoute({ ja: '平和公園コース' });
    const list = await repo.listRoutes();
    expect(list).toHaveLength(1);
    expect(list[0].route.id).toBe(r.id);
    expect(list[0].route.name).toEqual({ ja: '平和公園コース', en: '', ko: '' });
  });

  it('地点と通知点が通し番号で並び、移動・削除で番号が詰まる', async () => {
    const r = await repo.createRoute({ ja: 'A' });
    const s1 = await repo.addSpot(r.id, { name: { ja: '地点1', en: '', ko: '' } });
    const t1 = await repo.addTurn(r.id, { direction: 'right' });
    const s2 = await repo.addSpot(r.id);
    let seq = await repo.getSequence(r.id);
    expect(seq.map((x) => x.item.id)).toEqual([s1.id, t1.id, s2.id]);
    expect(seq.map((x) => x.item.order)).toEqual([0, 1, 2]);

    await repo.moveInSequence(r.id, s2.id, -1);
    seq = await repo.getSequence(r.id);
    expect(seq.map((x) => x.item.id)).toEqual([s1.id, s2.id, t1.id]);

    await repo.moveInSequence(r.id, s1.id, -1); // 先頭はそのまま
    await repo.deleteSpot(s2.id);
    seq = await repo.getSequence(r.id);
    expect(seq.map((x) => x.item.id)).toEqual([s1.id, t1.id]);
    expect(seq.map((x) => x.item.order)).toEqual([0, 1]);
  });

  it('地点の更新でルートの更新日時が進む', async () => {
    const r = await repo.createRoute();
    const s = await repo.addSpot(r.id);
    const before = (await repo.getRoute(r.id))!.updatedAt;
    await repo.updateSpot(s.id, { lat: 34.3955, lng: 132.4536, accuracyM: 8 });
    expect((await repo.getSpot(s.id))!.lat).toBe(34.3955);
    expect((await repo.getRoute(r.id))!.updatedAt > before).toBe(true);
  });

  it('名前と位置を同時に保存しても、どちらも消えない', async () => {
    const r = await repo.createRoute();
    const s = await repo.addSpot(r.id);
    await Promise.all([
      repo.updateSpot(s.id, { name: { ja: '原爆ドーム', en: 'Atomic Bomb Dome', ko: '' } }),
      repo.updateSpot(s.id, { lat: 34.39547, lng: 132.45362, accuracyM: 6 }),
      repo.updateSpot(s.id, { stayMinutes: 15 }),
    ]);
    const saved = (await repo.getSpot(s.id))!;
    expect(saved.name.ja).toBe('原爆ドーム');
    expect(saved.lat).toBe(34.39547);
    expect(saved.stayMinutes).toBe(15);
  });

  it('途中で失敗しても、後の保存は続けて動く', async () => {
    const r = await repo.createRoute();
    await expect(repo.updateSpot('missing', { stayMinutes: 1 })).rejects.toThrow();
    expect((await repo.updateRoute(r.id, { plannedMinutes: 60 })).plannedMinutes).toBe(60);
  });

  it('ルート削除で地点・ネタ・通知点も消える', async () => {
    const r = await repo.createRoute();
    const keep = await repo.createRoute();
    const s = await repo.addSpot(r.id);
    await repo.addTalk(s.id, 'ja', '要点');
    await repo.addTurn(r.id);
    const k = await repo.addSpot(keep.id);
    await repo.addTalk(k.id, 'ja', '残る');
    await repo.deleteRoute(r.id);
    expect(await storage.list('spots')).toHaveLength(1);
    expect(await storage.list('talks')).toHaveLength(1);
    expect(await storage.list('turns')).toHaveLength(0);
    expect(await storage.list('routes')).toHaveLength(1);
  });

  it('ルートを複製すると地点・ネタ・通知点が別IDで写る', async () => {
    const r = await repo.createRoute({ ja: '晴れ', en: 'Sunny' });
    const s = await repo.addSpot(r.id);
    await repo.addTurn(r.id, { direction: 'u-turn' });
    await repo.addTalk(s.id, 'en', 'p1');
    const copy = await repo.duplicateRoute(r.id, { ja: '(コピー)', en: ' (copy)', ko: ' (복사)' });
    expect(copy.name).toEqual({ ja: '晴れ(コピー)', en: 'Sunny (copy)', ko: '' });
    const seq = await repo.getSequence(copy.id);
    expect(seq.map((x) => x.kind)).toEqual(['spot', 'turn']);
    expect(seq[0].item.id).not.toBe(s.id);
    expect(await repo.listTalks(seq[0].item.id, 'en')).toHaveLength(1);
  });
});

describe('ネタ帳', () => {
  it('言語別に持ち、順番を入れ替え、削除で詰まる', async () => {
    const r = await repo.createRoute();
    const s = await repo.addSpot(r.id);
    const a = await repo.addTalk(s.id, 'ja', 'A');
    const b = await repo.addTalk(s.id, 'ja', 'B');
    const c = await repo.addTalk(s.id, 'ja', 'C');
    await repo.addTalk(s.id, 'ko', '가');
    expect((await repo.listTalks(s.id, 'ja')).map((t) => t.point)).toEqual(['A', 'B', 'C']);
    expect(await repo.listTalks(s.id, 'ko')).toHaveLength(1);
    expect((await repo.listTalks(s.id, 'ko'))[0].order).toBe(0);

    await repo.moveTalk(c.id, -1);
    expect((await repo.listTalks(s.id, 'ja')).map((t) => t.point)).toEqual(['A', 'C', 'B']);
    await repo.deleteTalk(a.id);
    const rest = await repo.listTalks(s.id, 'ja');
    expect(rest.map((t) => [t.point, t.order])).toEqual([['C', 0], ['B', 1]]);
    await repo.updateTalk(b.id, { memo: 'メモ' });
    expect((await repo.listTalks(s.id, 'ja'))[1].memo).toBe('メモ');
  });

  it('空の要点はネタ数に数えない', async () => {
    const r = await repo.createRoute();
    const s = await repo.addSpot(r.id);
    await repo.addTalk(s.id, 'en', '');
    await repo.addTalk(s.id, 'en', 'x');
    expect((await repo.talkCounts(r.id))[s.id]).toEqual({ ja: 0, en: 1, ko: 0 });
  });
});

describe('登録の抜けの確認', () => {
  it('案内の言語ごとに足りないものを挙げる', async () => {
    const r = await repo.createRoute();
    expect((await repo.checkRoute(r.id, 'ja')).map((i) => i.kind)).toEqual(['no-spots']);
    const s = await repo.addSpot(r.id, { name: { ja: '原爆ドーム', en: '', ko: '' } });
    const t = await repo.addTurn(r.id);
    let issues = await repo.checkRoute(r.id, 'en');
    expect(issues).toEqual(
      expect.arrayContaining([
        { kind: 'no-position', targetId: s.id, targetType: 'spot' },
        { kind: 'no-name', targetId: s.id, targetType: 'spot' },
        { kind: 'no-talk', targetId: s.id, targetType: 'spot' },
        { kind: 'no-position', targetId: t.id, targetType: 'turn' },
      ]),
    );
    await repo.updateSpot(s.id, { lat: 34.39, lng: 132.45 });
    await repo.updateTurn(t.id, { lat: 34.39, lng: 132.45 });
    await repo.addTalk(s.id, 'ja', '要点');
    issues = await repo.checkRoute(r.id, 'ja');
    expect(issues).toEqual([]);
  });
});

describe('設定とバックアップ', () => {
  it('設定は初期値を返し、保存後は保存した値を返す', async () => {
    const s = await repo.getSettings('ko');
    expect(s.uiLang).toBe('ko');
    await repo.saveSettings({ ...s, uiLang: 'en', guideLang: 'ja' });
    expect((await repo.getSettings('ko')).uiLang).toBe('en');
  });

  it('書き出したものを別の端末(空のDB)に読み込める', async () => {
    const r = await repo.createRoute({ ja: 'R' });
    const s = await repo.addSpot(r.id, { lat: 1, lng: 2 });
    await repo.addTalk(s.id, 'ja', '要点', 'メモ');
    await repo.addTurn(r.id, { direction: 'straight', landmark: '橋' });
    await repo.saveSettings(await repo.getSettings('ja'));
    const backup = JSON.parse(JSON.stringify(await repo.exportAll()));
    expect(backup.tables.settings).toBeUndefined();

    const other = new Repo(await IndexedDbStorage.open(new IDBFactory(), DB_NAME));
    expect(await other.importAll(backup)).toEqual({ routes: 1 });
    const seq = await other.getSequence(r.id);
    expect(seq.map((x) => x.kind)).toEqual(['spot', 'turn']);
    expect((await other.listTalks(s.id, 'ja'))[0].memo).toBe('メモ');
    // 2回読み込んでも増えない
    await other.importAll(backup);
    expect(await other.listRoutes()).toHaveLength(1);
  });

  it.each(['guide-navi', 'tour-guide-support', 'walking-guide-support'])('以前の名前(%s)のバックアップも読み込める', async (app) => {
    const data = { app, version: 1, exportedAt: '', tables: { routes: [], spots: [], talks: [], turns: [], tours: [], tour_logs: [] } };
    expect(await repo.importAll(data)).toEqual({ routes: 0 });
  });

  it('壊れたファイルや別アプリのファイルは読み込まない', async () => {
    expect(() => parseBackup({ app: 'other' })).toThrow(BackupFormatError);
    expect(() => parseBackup({ app: 'walking-tour-guide-support', version: 99, tables: {} })).toThrow(BackupFormatError);
    expect(() =>
      parseBackup({ app: 'walking-tour-guide-support', version: 1, tables: { spots: [{ id: 'x', routeId: 1 }] } }),
    ).toThrow(BackupFormatError);
    const backup = await repo.exportAll();
    backup.tables.talks.push({ id: 'bad', spotId: 's', lang: 'fr' as never, order: 0, point: '', memo: '' });
    await expect(repo.importAll(backup)).rejects.toThrow(BackupFormatError);
    expect(await storage.list('talks')).toHaveLength(0);
  });

  it('途中で失敗した書き込みはすべて取り消される', async () => {
    const r = await repo.createRoute({ ja: 'before' });
    await expect(
      storage.apply([
        { type: 'put', table: 'routes', record: { ...r, name: { ja: 'after', en: '', ko: '' } } },
        { type: 'put', table: 'spots', record: { notAnId: true } as never },
      ]),
    ).rejects.toBeTruthy();
    expect((await repo.getRoute(r.id))!.name.ja).toBe('before');
  });
});

describe('座標と文言', () => {
  it('貼り付けた座標を読み取る', () => {
    expect(parseLatLng('34.3955, 132.4536')).toEqual({ lat: 34.3955, lng: 132.4536 });
    expect(parseLatLng('34.3955 132.4536')).toEqual({ lat: 34.3955, lng: 132.4536 });
    expect(parseLatLng('34.3955，132.4536')).toEqual({ lat: 34.3955, lng: 132.4536 });
    expect(parseLatLng('https://www.google.com/maps/place/x/@34.3955,132.4536,17z')).toEqual({ lat: 34.3955, lng: 132.4536 });
    expect(parseLatLng('https://maps.google.com/?q=34.39,132.45')).toEqual({ lat: 34.39, lng: 132.45 });
    expect(parseLatLng('原爆ドーム')).toBeNull();
    expect(parseLatLng('134, 500')).toBeNull();
  });

  it('距離をおおよそ正しく出す', () => {
    // 緯度0.001度 ≒ 111m
    const d = distanceM({ lat: 34.395, lng: 132.45 }, { lat: 34.396, lng: 132.45 });
    expect(d).toBeGreaterThan(110);
    expect(d).toBeLessThan(112);
  });

  it('3言語の辞書のキーがそろい、空の文言がない', () => {
    const keys = Object.keys(DICTS.ja).sort();
    for (const lang of ['en', 'ko'] as const) {
      expect(Object.keys(DICTS[lang]).sort()).toEqual(keys);
      for (const k of keys) expect(DICTS[lang][k as keyof typeof DICTS.ja].length).toBeGreaterThan(0);
    }
    expect(makeT('en')('routeMeta', { spots: 3, turns: 2, minutes: 90 })).toBe('3 stops · 2 turns · 90 min planned');
    expect(detectLang(['ko-KR', 'en'])).toBe('ko');
    expect(detectLang(['fr-FR'])).toBe('ja');
  });
});

describe('同梱のサンプルルート', () => {
  it('samples/peace-route1.json をそのまま読み込める', async () => {
    const { readFileSync } = await import('node:fs');
    const data = JSON.parse(readFileSync('samples/peace-route1.json', 'utf8'));
    expect(await repo.importAll(data)).toEqual({ routes: 1 });
    const [{ route }] = await repo.listRoutes();
    const seq = await repo.getSequence(route.id);
    expect(seq.map((x) => (x.kind === 'spot' ? x.item.name.ja : ''))).toEqual([
      '原爆ドーム', '本川小学校平和資料館', '慈仙寺跡の墓石',
      '平和記念公園レストハウス', '袋町小学校平和資料館', '旧日本銀行広島支店',
    ]);
    // 位置とネタは現地と本人で入れるので、抜けとして出る
    const kinds = (await repo.checkRoute(route.id, 'ja')).map((i) => i.kind);
    expect(kinds.filter((k) => k === 'no-position')).toHaveLength(6);
    expect(kinds.filter((k) => k === 'no-talk')).toHaveLength(6);
    expect(kinds).not.toContain('no-name');
  });
});

describe('公開デモの見本', () => {
  it('samples/demo-route.json をそのまま読み込め、ネタと通知点が入っている', async () => {
    const { readFileSync } = await import('node:fs');
    const data = JSON.parse(readFileSync('samples/demo-route.json', 'utf8'));
    expect(await repo.importAll(data)).toEqual({ routes: 1 });
    const [{ route, spotCount, turnCount }] = await repo.listRoutes();
    expect([spotCount, turnCount]).toEqual([6, 1]);
    const seq = await repo.getSequence(route.id);
    expect(seq.map((x) => x.kind)).toEqual(['spot', 'turn', 'spot', 'spot', 'spot', 'spot', 'spot']);
    expect(seq.map((x) => x.item.order)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const counts = await repo.talkCounts(route.id);
    expect(counts[seq[0].item.id]).toEqual({ ja: 3, en: 3, ko: 3 });
  });
});
