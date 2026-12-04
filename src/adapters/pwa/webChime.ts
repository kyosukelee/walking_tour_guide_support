// 合図音の PWA 実装(Web Audio API)。音だけで何の通知か分かるよう、種類ごとに鳴らし方を変える。
// 1チャンネル(モノラル)で作るので、片耳のイヤホンでも左右どちらでも同じように聞こえる。
import type { ChimePort } from '../../core/announcer';
import type { ChimeKind } from '../../core/guidance';

/** [周波数Hz, 長さms, 次の音までの間ms] */
type Tone = [number, number, number];

const PATTERNS: Record<ChimeKind, Tone[]> = {
  // 道順: 高めの音を短く2回(「ピピッ」)
  turn: [
    [1175, 110, 70],
    [1175, 110, 0],
  ],
  // 到着: 下から上へ2音(「ポーン↑」)
  arrive: [
    [659, 160, 40],
    [988, 260, 0],
  ],
  // その他: やわらかく1音
  info: [[784, 180, 0]],
};

export class WebChime implements ChimePort {
  private ctx: AudioContext | null = null;
  private readonly volume: number;

  constructor(volume = 0.35) {
    this.volume = volume;
  }

  /** ボタンを押したときに呼ぶ(ブラウザは操作なしに音を出させないため) */
  async unlock(): Promise<void> {
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
  }

  async play(kind: ChimeKind): Promise<void> {
    await this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    let t = ctx.currentTime + 0.02;
    for (const [freq, ms, gap] of PATTERNS[kind]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const dur = ms / 1000;
      // ぶつっと鳴らないよう、立ち上がりと消え際をなめらかにする
      gain.gain.setValueAtTime(0, t);
      gain.gain.linearRampToValueAtTime(this.volume, t + 0.015);
      gain.gain.setValueAtTime(this.volume, t + dur - 0.04);
      gain.gain.linearRampToValueAtTime(0, t + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.01);
      t += dur + gap / 1000;
    }
    const waitMs = (t - ctx.currentTime) * 1000 + 120;
    await new Promise((r) => setTimeout(r, Math.max(0, waitMs)));
  }

  close(): void {
    void this.ctx?.close();
    this.ctx = null;
  }
}
