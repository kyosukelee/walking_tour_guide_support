// 画面の明るさが日の入り・日の出で切り替わるかを、時計を進めて確かめる
// 使い方: npm run build && node scripts/e2e-theme.mjs
import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4181;
const BASE = `http://localhost:${PORT}/`;
const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && resolve());
  server.stderr.on('data', (d) => reject(new Error('preview server: ' + d)));
});
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });

let step = 0;
const ok = (m) => console.log(`✓ ${++step}. ${m}`);
const assert = (c, m) => { if (!c) throw new Error('NG: ' + m); };
const themeOf = (page) => page.evaluate(() => document.documentElement.dataset.theme ?? null);
const bgOf = (page) => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

try {
  // 広島の 2026-12-02 は 日の出 6:59・日の入り 17:00(国立天文台)
  const ctx = await browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP', colorScheme: 'light' });
  const page = await ctx.newPage();
  await page.clock.install({ time: new Date('2026-12-02T16:55:00+09:00') });
  await page.goto(BASE);
  await page.getByText('まだルートがありません').waitFor();
  assert((await themeOf(page)) === 'light', '16:55 は明るい表示');
  assert((await bgOf(page)) === 'rgb(247, 243, 238)', '明るい背景色');
  ok('日の入り前(16:55)は明るい表示');

  await page.clock.fastForward('00:10:00');
  assert((await themeOf(page)) === 'dark', '17:05 は暗い表示');
  assert((await bgOf(page)) === 'rgb(26, 21, 18)', '暗い背景色');
  ok('時計を17:05に進めると、再読み込みなしで暗い表示に切り替わる');

  await page.clock.fastForward('14:00:00'); // 翌日 7:05
  assert((await themeOf(page)) === 'light', '翌朝 7:05 は明るい表示');
  ok('翌朝7:05(日の出の後)には明るい表示に戻る');

  await page.goto(BASE + '#/settings');
  await page.getByTestId('sun-times').waitFor();
  const times = await page.getByTestId('sun-times').innerText();
  // 国立天文台の 12/3 は 6:59・17:00。端末内の計算は±1分の差を許す
assert(/日の出 (6:5[89]|7:00)/.test(times) && /日の入り (16:59|17:0[01])/.test(times), '設定に今日の時刻: ' + times);
  ok('設定画面に今日の日の出・日の入りが出る: ' + times);

  await page.getByLabel('画面の明るさ').selectOption('dark');
  assert((await themeOf(page)) === 'dark', 'いつも暗い');
  await page.getByLabel('画面の明るさ').selectOption('system');
  assert((await themeOf(page)) === null, '端末の設定');
  assert((await bgOf(page)) === 'rgb(247, 243, 238)', '端末がライトなら明るい');
  ok('「いつも暗い表示」「端末の設定に合わせる」も効く');
  await ctx.close();

  // 夜に開いたとき、最初から暗い(白く光らない)
  const ctx2 = await browser.newContext({ timezoneId: 'Asia/Tokyo', locale: 'ja-JP', colorScheme: 'light' });
  const night = await ctx2.newPage();
  await night.clock.install({ time: new Date('2026-12-02T21:00:00+09:00') });
  await night.goto(BASE);
  await night.getByText('まだルートがありません').waitFor();
  assert((await themeOf(night)) === 'dark', '21:00 に開くと暗い');
  ok('夜(21:00)に開くと、端末がライト設定でも暗い表示で始まる');
  await ctx2.close();
  console.log('\nすべて合格');
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
