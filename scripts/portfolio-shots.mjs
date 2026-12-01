// ポートフォリオ用の画面を、公開デモのビルドから撮る(スマホの大きさ、日本時間)
// 使い方: npm run build:demo && node scripts/portfolio-shots.mjs <出力フォルダ>
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';

const OUT = process.argv[2] ?? 'screenshots/portfolio';
mkdirSync(OUT, { recursive: true });
const PORT = 4182, BASE = `http://localhost:${PORT}/`;
const server = spawn('node_modules/.bin/vite', ['preview', '--mode', 'demo', '--port', String(PORT), '--strictPort'], { stdio: 'pipe' });
await new Promise((r, j) => {
  server.stdout.on('data', (d) => String(d).includes('Local') && r());
  server.stderr.on('data', (d) => j(new Error(String(d))));
});
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/usr/bin/google-chrome' });
const NOON = new Date('2026-12-02T12:00:00+09:00');
const NIGHT = new Date('2026-12-02T20:00:00+09:00');

async function open(time, lang = 'ja') {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, timezoneId: 'Asia/Tokyo', locale: 'ja-JP', colorScheme: 'light' });
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  await page.clock.setFixedTime(time);
  await page.goto(BASE);
  await page.locator('.card').first().waitFor();
  if (lang !== 'ja') {
    await page.goto(BASE + '#/settings');
    await page.getByLabel('画面の言語').selectOption(lang);
    await page.waitForTimeout(300);
  }
  return { ctx, page };
}
const openRoute = async (page) => {
  await page.goto(BASE);
  await page.locator('.card').first().click();
  await page.locator('.seq-item').first().waitFor();
};
const scrollTo = async (page, sel, offset) => {
  await page.evaluate(([s, o]) => window.scrollTo(0, document.querySelector(s).getBoundingClientRect().top + scrollY - o), [sel, offset]);
  await page.waitForTimeout(200);
};
const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png` });
const openFirstSpot = async (page) => {
  await page.locator('.seq-item.spot .seq-main').first().click();
  await page.locator('.talk').first().waitFor();
};

try {
  {
    const { ctx, page } = await open(NOON);
    await shot(page, 'a1-home');
    await openRoute(page); await scrollTo(page, '.sequence', 140); await shot(page, 'a2-route');
    await openFirstSpot(page); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(150); await shot(page, 'b1-spot');
    await scrollTo(page, '.tabs', 150); await shot(page, 'b2-talks');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(NOON, 'ko');
    await openRoute(page); await scrollTo(page, '.sequence', 140); await shot(page, 'c1-route-ko');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(NOON, 'en');
    await openRoute(page); await openFirstSpot(page);
    await page.getByRole('tab', { name: /English/ }).click(); await page.waitForTimeout(200);
    await scrollTo(page, '.tabs', 150); await shot(page, 'c2-talks-en');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(NOON);
    await page.goto(BASE + '#/settings'); await page.getByTestId('sun-times').waitFor(); await shot(page, 'd1-settings-day');
    await ctx.close();
  }
  {
    const { ctx, page } = await open(NIGHT);
    await openRoute(page); await scrollTo(page, '.sequence', 140); await shot(page, 'd2-route-night');
    await ctx.close();
  }
} finally {
  await browser.close();
  server.kill();
}
process.exit(0);
