// 画面の点灯維持(Screen Wake Lock API)。PWA は画面が消えると位置が届かなくなるため。
// Expo 版では画面を消したまま位置を取れるので不要。
export class ScreenWake {
  private sentinel: WakeLockSentinel | null = null;
  private wanted = false;
  private readonly onVisible = () => {
    // 別のアプリから戻ったときに取り直す
    if (this.wanted && document.visibilityState === 'visible') void this.request();
  };

  static isAvailable(): boolean {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  async acquire(): Promise<boolean> {
    this.wanted = true;
    document.addEventListener('visibilitychange', this.onVisible);
    return this.request();
  }

  release(): void {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.onVisible);
    void this.sentinel?.release().catch(() => undefined);
    this.sentinel = null;
  }

  private async request(): Promise<boolean> {
    if (!ScreenWake.isAvailable()) return false;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      return true;
    } catch {
      return false;
    }
  }
}
