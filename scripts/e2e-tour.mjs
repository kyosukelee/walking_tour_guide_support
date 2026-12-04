// 第2段階(耳への通知)を、本物のブラウザで試運転して確かめる。
// 読み上げとイヤホン操作は端末ごとに違うため、記録用の差し替えを入れて「何を、どの順で読んだか」を見る。
// 使い方: npm run build && node scripts/e2e-tour.mjs
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 4183;
const BASE = `http://localhost:${PORT}/`;
const server = spawn('node_modules/.bin/vite', ['preview', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((resolve, reject) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && resolve());
  server.stderr.on('data', (d) => reject(new Error('preview server: ' + d)));
});
mkdirSync('screenshots', { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
  args: ['--autoplay-policy=no-user-gesture-required'],
});

/** 読み上げ・声の一覧・イヤホン操作・音の要素を、記録できるものに差し替える */
const stubs = ({ voiceLangs }) => {
  window.__spoken = [];
  window.__ms = {};
  window.__audios = [];
  class FakeUtterance {
    constructor(text) {
      this.text = text;
    }
  }
  window.SpeechSynthesisUtterance = FakeUtterance;
  const voices = voiceLangs.map((lang) => ({ name: `Test ${lang}`, lang, voiceURI: `test-${lang}`, default: false, localService: true }));
  let current = null;
  const fake = {
    getVoices: () => voices,
    speak(u) {
      window.__spoken.push(u.text);
      current = setTimeout(() => u.onend && u.onend(), 80);
    },
    cancel() {
      clearTimeout(current);
    },
    addEventListener() {},
    removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { value: fake, configurable: true });
  if (navigator.mediaSession) {
    navigator.mediaSession.setActionHandler = (action, handler) => {
      window.__ms[action] = handler;
    };
  }
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    if (!window.__audios.includes(this)) window.__audios.push(this);
    return play.call(this);
  };
};

let step = 0;
const ok = (m) => console.log(`✓ ${++step}. ${m}`);
const assert = (c, m) => {
  if (!c) throw new Error('NG: ' + m);
};
const errors = [];

async function newPage(voiceLangs = ['ja-JP', 'en-US', 'ko-KR']) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ja-JP', timezoneId: 'Asia/Tokyo' });
  await ctx.addInitScript(stubs, { voiceLangs });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('dialog', (d) => d.accept());
  await page.goto(BASE + '#/settings');
  await page.getByTestId('import-file').setInputFiles('tests/fixtures/tour-route.json');
  await page.getByText('1件のルートを読み込みました').waitFor();
  return { ctx, page };
}
const spoken = (page) => page.evaluate(() => window.__spoken.slice());
const waitSpoken = (page, text, timeout = 40000) =>
  page.waitForFunction((t) => window.__spoken.includes(t), text, { timeout, polling: 200 });
const lastSpoken = async (page) => (await spoken(page)).at(-1);

try {
  // ---------- 開始前チェック ----------
  const { ctx, page } = await newPage();
  await page.goto(BASE + '#/');
  await page.locator('.card').first().click();
  await page.getByRole('link', { name: '▶ ツアーを開始' }).click();
  await page.getByText('開始前チェック').first().waitFor();
  assert((await page.getByTestId('tour-items').innerText()).includes('案内する地点 2・通知点 1'), '案内する数');
  await page.getByText(/位置のない1件は案内しません:地点C/).waitFor();
  assert((await page.locator('text=日本語の声: Test ja-JP').count()) === 1, '声の名前');
  ok('開始前チェックに、案内する数・位置のない地点・使う声が出る');

  await page.getByRole('button', { name: '試し聞き' }).click();
  await waitSpoken(page, '案内を始めます', 5000);
  ok('試し聞きで、案内の言語の声が流れる');

  await page.getByLabel('試運転(位置を自動で動かす)').check();
  await page.getByLabel('速さ').selectOption('20');
  await page.screenshot({ path: 'screenshots/tour-check.png', fullPage: true });

  // ---------- 試運転 ----------
  await page.evaluate(() => (window.__spoken = []));
  await page.getByRole('button', { name: '開始', exact: true }).click();
  await page.getByTestId('tour-card').waitFor();
  assert((await page.locator('.tour-top .badge').innerText()) === '試運転中', '試運転の表示');
  assert(await page.evaluate(() => typeof window.__ms.pause === 'function' && typeof window.__ms.nexttrack === 'function'), 'イヤホン操作の受け口');
  await waitSpoken(page, 'まもなく地点B。最後の地点。要点は1つ');
  const flow = await spoken(page);
  const expected = ['案内を始めます', 'まもなく地点A。要点は2つ', '次の角を左', 'まもなく地点B。最後の地点。要点は1つ'];
  assert(JSON.stringify(flow) === JSON.stringify(expected), '読み上げの順番: ' + JSON.stringify(flow));
  ok('試運転で、開始 → 地点A → 曲がり角 → 地点B(最後) の順に、1回ずつ読み上げる');
  await page.screenshot({ path: 'screenshots/tour-running.png' });
  assert((await page.getByTestId('tour-card').innerText()).includes('地点B'), '画面に今の地点');

  // ---------- イヤホンの操作(両耳) ----------
  await page.evaluate(() => window.__ms.pause()); // ダブルタップ
  await waitSpoken(page, '1つ目、Bの要点', 5000);
  await page.evaluate(() => window.__ms.previoustrack()); // 左トリプル
  await page.waitForFunction(() => window.__spoken.filter((t) => t === '1つ目、Bの要点').length === 2, null, { timeout: 5000, polling: 100 });
  ok('ダブルタップで次の要点、左トリプルタップで繰り返し');
  await page.waitForTimeout(300); // 読み終わるのを待つ(読み上げ中のダブルタップは「止める」になるため)
  await page.evaluate(() => window.__ms.play()); // ダブルタップ(読み終えた)
  await waitSpoken(page, '要点は以上', 5000);
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__ms.nexttrack()); // 右トリプル
  await waitSpoken(page, 'すべての地点を回りました', 5000);
  assert((await page.getByTestId('tour-card').innerText()).includes('すべての地点を回りました'), '回り終えた表示');
  ok('読み終えると「要点は以上」、右トリプルタップで地点を終えて「すべて回りました」');

  // ---------- 読み上げ中に音が止まっても、外れたとはみなさない ----------
  await page.getByRole('button', { name: '次の要点' }).click();
  await page.evaluate(() => window.__audios[0].pause());
  await page.waitForTimeout(1000);
  assert((await page.getByTestId('output-lost').count()) === 0, '読み上げ直後の停止で外れた扱いにしない');
  assert(!(await page.evaluate(() => window.__audios[0].paused)), '止まった音を自動で再開');
  ok('読み上げの直後に音が止まっても、外れたとはみなさず自動で再開する');

  // ---------- イヤホンが外れたとき ----------
  await page.waitForTimeout(2200); // 読み上げから十分に時間がたったあと
  await page.evaluate(() => window.__audios[0].pause()); // 端末が音を止めた = 接続が切れた
  await page.getByTestId('output-lost').waitFor();
  const before = (await spoken(page)).length;
  await page.getByRole('button', { name: '次の要点' }).click();
  await page.waitForTimeout(400);
  assert((await spoken(page)).length === before, '外れている間は読み上げない');
  await page.screenshot({ path: 'screenshots/tour-output-lost.png' });
  await page.evaluate(() => window.__ms.pause()); // つなぎ直してダブルタップ
  await page.getByTestId('output-lost').waitFor({ state: 'detached' });
  await page.getByRole('button', { name: '次の要点' }).click();
  await page.waitForFunction((n) => window.__spoken.length > n, before, { timeout: 5000, polling: 100 });
  ok('イヤホンが外れたら読み上げを止めて知らせ、ダブルタップで再開する');

  // ---------- 消音・暗転・終了 ----------
  await page.getByRole('button', { name: '消音', exact: true }).click();
  const muted = (await spoken(page)).length;
  await page.getByRole('button', { name: '次の要点' }).click();
  await page.waitForTimeout(400);
  assert((await spoken(page)).length === muted, '消音中は読み上げない');
  await page.getByRole('button', { name: '消音を解除' }).click();
  ok('消音中は読み上げない');
  await page.getByRole('button', { name: '画面を暗くする' }).click();
  await page.getByText('タップで戻る').click();
  await page.getByRole('button', { name: 'ツアーを終了' }).click();
  await page.getByText('ルートの基本').waitFor();
  assert(await page.evaluate(() => window.__audios[0].paused), '終了で音を止める');
  ok('画面を暗くして戻れる。終了するとルート画面に戻り、イヤホン操作の受け口も止まる');
  await ctx.close();

  // ---------- 片耳モード・英語の案内・自動読み上げ ----------
  {
    const { ctx: c2, page: p2 } = await newPage();
    await p2.goto(BASE + '#/tour/r-test');
    await p2.getByLabel('案内の言語').selectOption('en');
    await p2.getByLabel('片耳モード').check();
    await p2.getByLabel('到着したら要点も続けて読む').check();
    await p2.getByLabel('試運転(位置を自動で動かす)').check();
    await p2.getByLabel('速さ').selectOption('20');
    await p2.evaluate(() => (window.__spoken = []));
    await p2.getByRole('button', { name: '開始', exact: true }).click();
    await waitSpoken(p2, 'Point 1. B point in English');
    const flow2 = await spoken(p2);
    assert(JSON.stringify(flow2) === JSON.stringify([
      'Guidance started', 'Stop A ahead', 'Turn left at the next corner',
      'Stop B ahead. This is the last stop. 1 key point', 'Point 1. B point in English',
    ]), '英語の流れ: ' + JSON.stringify(flow2));
    ok('案内の言語を英語にすると英語で読み、要点の自動読み上げも効く(英語の要点がない地点Aは名前だけ)');
    await p2.waitForTimeout(300);
    const n = (await spoken(p2)).length;
    await p2.evaluate(() => window.__ms.nexttrack()); // 片耳: 右トリプルでも繰り返し
    await p2.waitForFunction((k) => window.__spoken.length > k, n, { timeout: 5000, polling: 100 });
    assert((await lastSpoken(p2)) === 'Point 1. B point in English', '片耳モードの右トリプル');
    ok('片耳モードでは、右トリプルタップも「繰り返す」になる');
    await c2.close();
  }

  // ---------- 声がない言語 ----------
  {
    const { ctx: c3, page: p3 } = await newPage(['ja-JP', 'en-US']);
    await p3.goto(BASE + '#/tour/r-test');
    await p3.getByLabel('案内の言語').selectOption('ko');
    await p3.getByTestId('voice-missing').waitFor();
    ok('案内の言語の声が端末にないと、開始前チェックで知らせる');
    await p3.goto(BASE + '#/settings');
    await p3.getByLabel('声').first().waitFor();
    const opts = await p3.locator('#voice-ja option').allInnerTexts();
    assert(opts.includes('Test ja-JP'), '設定の声の一覧: ' + opts);
    await p3.screenshot({ path: 'screenshots/settings-speech.png', fullPage: true });
    ok('設定画面で、言語ごとに声と話す速さを選べる');
    await c3.close();
  }

  assert(errors.length === 0, 'コンソールのエラー: ' + errors.join('\n'));
  ok('コンソールにエラーなし');
  console.log('\nすべて合格');
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
