import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // 日の出・日の入りの答え合わせを日本時間で行う
    env: { TZ: 'Asia/Tokyo' },
  },
});
