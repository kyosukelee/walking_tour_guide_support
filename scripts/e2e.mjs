// ビルド済みアプリをブラウザで実際に操作して確かめる(机上の完了確認)
// 使い方: npm run build && node scripts/e2e.mjs
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;
const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && resolve());
  server.stderr.on('data', (d) => reject(new Error('preview server: ' + d)));
});

mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  locale: 'ja-JP',
  permissions: ['geolocation'],
  geolocation: { latitude: 34.39547, longitude: 132.45362, accuracy: 6 },
  acceptDownloads: true,
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
page.on('dialog', (d) => d.accept());

let step = 0;
const ok = (msg) => console.log(`✓ ${++step}. ${msg}`);
const assert = (cond, msg) => {
  if (!cond) throw new Error(`NG: ${msg}`);
};
const shot = (name) => page.screenshot({ path: `screenshots/${name}.png`, fullPage: true });
const waitSaved = async () => {
  await page.waitForTimeout(800);
  await page.locator('.save-status.saving').waitFor({ state: 'detached', timeout: 5000 }).catch(() => {});
};

await page.goto(BASE);
await page.getByText('まだルートがありません').waitFor();
await shot('01-home-empty');
ok('空のホームが日本語で出る');

// ルートを作る
await page.getByRole('button', { name: '＋ ルートを作る' }).click();
await page.getByText('ルートの基本').waitFor();
await page.locator('input[lang=ja]').first().fill('平和公園 定番コース');
await page.locator('input[lang=en]').first().fill('Peace Park Classic');
await page.locator('input[lang=ko]').first().fill('평화공원 기본 코스');
await page.getByLabel('予定所要時間(分)').fill('90');
await page.getByLabel('予定所要時間(分)').blur();
await waitSaved();
ok('ルート名を3言語で入れ、所要時間を保存');

// 地点1: 今いる場所で登録
await page.getByRole('button', { name: '＋ 地点を追加' }).click();
await page.getByText('地点名').waitFor();
await page.locator('input[lang=ja]').first().fill('原爆ドーム');
await page.locator('input[lang=en]').first().fill('Atomic Bomb Dome');
await page.locator('input[lang=ko]').first().fill('원폭 돔');
await page.getByRole('button', { name: '今いる場所で登録' }).click();
await page.getByText('34.395470, 132.453620').waitFor();
await page.getByText('誤差 約6m').waitFor();
ok('「今いる場所で登録」で座標と誤差が入る');

// ネタ(日本語2つ、英語1つ)
await page.getByRole('button', { name: '＋ 要点を追加' }).click();
await page.locator('.talk textarea').nth(0).fill('1915年に県の物産陳列館として建った');
await page.locator('.talk textarea').nth(1).fill('設計はチェコの建築家ヤン・レツル');
await page.getByRole('button', { name: '＋ 要点を追加' }).click();
await page.locator('.talk').nth(1).locator('textarea').first().fill('爆心地から約160m。骨組みが残ったのは爆風がほぼ真上から来たためと言われる');
await waitSaved();
assert(await page.locator('.talk').nth(1).locator('.warn-text').count() === 1, '30字超えで「長め」が出る');
ok('日本語の要点を2つ。30字を超えると「長め」と出る');
await page.locator('.talk').nth(1).getByRole('button', { name: '上へ' }).click();
await page.waitForTimeout(300);
assert((await page.locator('.talk').nth(0).locator('textarea').first().inputValue()).startsWith('爆心地'), '要点の並べ替え');
ok('要点の順番を入れ替え');
await page.getByRole('tab', { name: /English/ }).click();
await page.getByRole('button', { name: '＋ 要点を追加' }).click();
await page.locator('.talk textarea').first().fill('Built in 1915 as an exhibition hall');
await waitSaved();
await shot('02-spot');
ok('英語タブで要点を追加');

// ルートへ戻り、通知点と地点2(座標貼り付け)
await page.getByRole('link', { name: '戻る' }).click();
await page.getByText('ルートの基本').waitFor();
await page.getByRole('button', { name: '＋ 道順の通知点を追加' }).click();
await page.getByRole('radio', { name: /右/ }).first().click();
await page.getByLabel('目印のメモ(読み上げません)').fill('元安橋の手前');
await page.getByRole('button', { name: '今いる場所で登録' }).click();
await page.locator('.turn-editor .coords').waitFor();
await waitSaved();
await page.getByRole('button', { name: '閉じる' }).click();
ok('道順の通知点(右・目印・位置)を登録');

await page.getByRole('button', { name: '＋ 地点を追加' }).click();
await page.getByText('地点名').waitFor();
await page.locator('input[lang=ja]').first().fill('原爆の子の像');
await page.getByLabel(/座標を貼り付け/).fill('https://www.google.com/maps/place/x/@34.3935,132.4524,17z');
await page.getByRole('button', { name: '反映' }).click();
await page.getByText('34.393500, 132.452400').waitFor();
await page.getByLabel('到着通知の距離(m)').fill('30');
await page.getByLabel('到着通知の距離(m)').blur();
await waitSaved();
ok('2つ目の地点は Googleマップの URL を貼って座標を入れる');
const nameIs = (v) =>
  page.waitForFunction((x) => document.querySelector('input[lang=ja]')?.value === x, v, { timeout: 5000 }).catch(async (e) => { console.log('DEBUG', page.url(), await page.locator('h1').allInnerTexts(), await page.locator('input[lang=ja]').first().inputValue().catch(()=>'-')); await shot('debug'); throw e; });
await page.getByRole('link', { name: '← 前の地点' }).click();
await nameIs('原爆ドーム');
await page.getByRole('link', { name: '次の地点 →' }).click();
await nameIs('原爆の子の像');
ok('前後の地点へ移動できる');

await page.getByRole('link', { name: '戻る' }).click();
await page.locator('.seq-item').nth(2).waitFor();
const titles = await page.locator('.seq-title').allInnerTexts();
assert(titles[0].includes('原爆ドーム') && titles[1].includes('右') && titles[2].includes('原爆の子の像'), '順番: ' + titles);
const issuesText = await page.locator('.check').innerText();
assert(issuesText.includes('原爆の子の像') && issuesText.includes('日本語の要点がありません'), '抜けの確認: ' + issuesText);
await shot('03-route');
ok('地点・通知点が歩く順に並び、抜け(2つ目の要点なし)が出る');

// 並べ替え
await page.locator('.seq-item').nth(2).getByRole('button', { name: '上へ' }).click();
await page.waitForTimeout(300);
const titles2 = await page.locator('.seq-title').allInnerTexts();
assert(titles2[1].includes('原爆の子の像'), '並べ替え ' + titles2);
await page.locator('.seq-item').nth(1).getByRole('button', { name: '下へ' }).click();
await page.waitForTimeout(300);
ok('地点と通知点を通しで並べ替え');

// 再読み込みしても残る
await page.reload();
await page.locator('.seq-item').nth(2).waitFor();
assert((await page.locator('input[lang=en]').first().inputValue()) === 'Peace Park Classic', '再読み込み後もルート名');
assert((await page.getByLabel('予定所要時間(分)').inputValue()) === '90', '所要時間');
ok('再読み込みしても登録内容が残る');

// 画面の言語を韓国語に
await page.goto(BASE + '#/settings');
await page.getByLabel('画面の言語').selectOption('ko');
await page.getByText('화면 언어', { exact: true }).waitFor();
await page.getByLabel('안내 언어').selectOption('en');
await page.goto(BASE + '#/');
await page.getByText('평화공원 기본 코스').waitFor();
await shot('04-home-ko');
await page.getByText('평화공원 기본 코스').click();
await page.getByText(/English\(으\)로 안내하기에 부족한 것/).waitFor();
await shot('05-route-ko');
ok('画面を韓国語、案内を英語にすると、表示と抜けの確認が切り替わる');
await page.goto(BASE + '#/settings');
await page.getByLabel('화면 언어').selectOption('ja');
await page.getByLabel('案内の言語').selectOption('ja');

// バックアップ書き出し → 全消し → 読み込み
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.getByRole('button', { name: 'ファイルに書き出す' }).click(),
]);
const path = await download.path();
const backup = JSON.parse(readFileSync(path, 'utf8'));
assert(backup.tables.routes.length === 1 && backup.tables.spots.length === 2 && backup.tables.turns.length === 1 && backup.tables.talks.length === 3, 'バックアップの中身');
ok('バックアップを書き出せる(ルート1・地点2・通知点1・要点3)');

await page.goto(BASE + '#/');
await page.locator('.card').first().click();
await page.getByRole('button', { name: 'ルートを削除' }).click();
await page.getByText('まだルートがありません').waitFor();
await page.goto(BASE + '#/settings');
await page.getByTestId('import-file').setInputFiles(path);
await page.getByText('1件のルートを読み込みました').waitFor();
await page.goto(BASE + '#/');
await page.getByText('平和公園 定番コース').waitFor();
ok('ルートを削除しても、バックアップから元に戻せる');

// 壊れたファイル
await page.goto(BASE + '#/settings');
await page.getByTestId('import-file').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') });
await page.getByText('読み込めませんでした').waitFor();
ok('別のファイルは読み込まずに知らせる');

// オフライン起動
await page.goto(BASE);
await page.waitForFunction(async () => {
  const r = await navigator.serviceWorker.getRegistration();
  return !!(r && r.active);
}, null, { timeout: 15000 });
await page.reload();
await page.waitForFunction(() => !!navigator.serviceWorker.controller);
server.kill();
await context.setOffline(true);
await page.goto(BASE + '#/');
await page.getByText('平和公園 定番コース').waitFor({ timeout: 10000 });
await page.getByText('平和公園 定番コース').click();
await page.getByRole('button', { name: '＋ 地点を追加' }).click();
await page.getByText('地点名').waitFor();
await page.locator('input[lang=ja]').first().fill('圏外で追加した地点');
await waitSaved();
await page.reload();
assert((await page.locator('input[lang=ja]').first().inputValue()) === '圏外で追加した地点', '圏外での登録');
await shot('06-offline');
ok('サーバーを止めて圏外にしても開け、登録・保存もできる');

assert(errors.length === 0, 'コンソールのエラー: ' + errors.join('\n'));
ok('コンソールにエラーなし');
await browser.close();
console.log('\nすべて合格');
process.exit(0);
