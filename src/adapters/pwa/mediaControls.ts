// イヤホンのタップを受け取る PWA 実装(Media Session API)。
// ブラウザは「音を再生中のページ」にだけイヤホンの操作を渡すので、ほぼ無音の音を流し続ける。
// その音がアプリの意図と関係なく止まったら、イヤホンが外れた(接続が切れた)とみなす。
// ※ ClipBuds などの実機で効くかは要検証
import type { MediaAction } from '../../core/tour';

/** ほぼ無音の WAV(8kHz・16bit・モノラル)。短すぎるとイヤホン操作の対象にならないため10秒にする */
function silentWav(seconds = 10, rate = 8000): Blob {
  const n = seconds * rate;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // モノラル
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * 2, true);
  // 完全な無音だと止められる端末があるので、聞こえない程度にわずかに揺らす
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, i % 2 ? 1 : -1, true);
  return new Blob([buf], { type: 'audio/wav' });
}

export interface MediaControlsHandlers {
  onAction: (action: MediaAction) => void;
  /** true: イヤホンが外れた / false: つながり直した */
  onOutputChange: (lost: boolean) => void;
}

export class MediaControls {
  private readonly handlers: MediaControlsHandlers;
  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private stopping = false;
  private lost = false;

  constructor(handlers: MediaControlsHandlers) {
    this.handlers = handlers;
  }

  static isAvailable(): boolean {
    return typeof navigator !== 'undefined' && 'mediaSession' in navigator;
  }

  /** 開始ボタンを押したときに呼ぶ(再生には操作が必要なため) */
  async start(title: string, artist: string): Promise<void> {
    this.stopping = false;
    this.url = URL.createObjectURL(silentWav());
    const audio = new Audio(this.url);
    audio.loop = true;
    audio.addEventListener('pause', () => {
      // アプリが止めたのでなければ、端末が止めた = イヤホンが外れた
      if (!this.stopping) this.setLost(true);
    });
    audio.addEventListener('playing', () => this.setLost(false));
    this.audio = audio;
    await audio.play().catch(() => undefined);

    const ms = navigator.mediaSession;
    if (!ms) return;
    try {
      ms.metadata = new MediaMetadata({ title, artist, album: 'Walking Tour Guide Support' });
    } catch {
      // MediaMetadata のない端末
    }
    const primary = () => {
      if (this.lost) void this.resume();
      else this.handlers.onAction('playpause');
    };
    const set = (a: MediaSessionAction, h: (() => void) | null) => {
      try {
        ms.setActionHandler(a, h);
      } catch {
        // 対応していない操作
      }
    };
    set('play', primary);
    set('pause', primary);
    set('previoustrack', () => this.handlers.onAction('previous'));
    set('nexttrack', () => this.handlers.onAction('next'));
    ms.playbackState = 'playing';
  }

  /** つながり直したあと、画面のボタンかイヤホンのタップで再開する */
  async resume(): Promise<void> {
    await this.audio?.play().catch(() => undefined);
    if (this.audio && !this.audio.paused) this.setLost(false);
  }

  stop(): void {
    this.stopping = true;
    this.audio?.pause();
    this.audio = null;
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    const ms = navigator.mediaSession;
    if (ms) {
      for (const a of ['play', 'pause', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) {
        try {
          ms.setActionHandler(a, null);
        } catch {
          // 無視
        }
      }
      ms.playbackState = 'none';
    }
  }

  private setLost(lost: boolean): void {
    if (this.lost === lost) return;
    this.lost = lost;
    this.handlers.onOutputChange(lost);
  }
}
