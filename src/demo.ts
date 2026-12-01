// 公開デモ用: 初めて開いたときだけ見本のルートを入れる(npm run build:demo のときだけ含まれる)
import type { Repo } from './core/repo';

const SEEDED_KEY = 'walking-tour-guide-support:demo-seeded';

export async function seedDemo(repo: Repo): Promise<void> {
  try {
    if (localStorage.getItem(SEEDED_KEY)) return;
    if ((await repo.listRoutes()).length === 0) {
      const { default: data } = await import('../samples/demo-route.json');
      await repo.importAll(data);
    }
    // 消したあとに勝手に戻らないよう、入れたことを覚えておく
    localStorage.setItem(SEEDED_KEY, '1');
  } catch {
    // 見本が入らなくても、アプリは空の状態で動く
  }
}
