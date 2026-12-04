// 読み上げの順番待ち。通知を1つずつ、優先度の高い順に、間をあけて流す。
// 消音中とイヤホンが外れている間は流さない(スマホのスピーカーから鳴らさないため)。
import type { ChimeKind, Utterance } from './guidance';
import type { Lang } from './types';

/** 読み上げ。PWA は Web Speech API、Expo 版は expo-speech */
export interface SpeechPort {
  /** 読み終えるか cancel されたら resolve する */
  speak(text: string, lang: Lang): Promise<void>;
  cancel(): void;
}

/** 合図音。PWA は Web Audio API、Expo 版は expo-audio */
export interface ChimePort {
  play(kind: ChimeKind): Promise<void>;
}

export interface AnnouncerState {
  speaking: Utterance | null;
  queued: number;
  muted: boolean;
  outputLost: boolean;
  last: Utterance | null;
}

export interface AnnouncerOptions {
  /** 通知と通知の間(設計書: 数秒あける) */
  gapMs: number;
  sleep?: (ms: number) => Promise<void>;
}

export class Announcer {
  private readonly speech: SpeechPort;
  private readonly chime: ChimePort;
  private readonly gapMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private queue: Utterance[] = [];
  private running = false;
  private speaking: Utterance | null = null;
  private last: Utterance | null = null;
  private muted = false;
  private outputLost = false;
  private generation = 0;
  /** 今の読み上げに止める指示を出し済みか(二重に止めない) */
  private cancelSent = false;
  private readonly listeners = new Set<(s: AnnouncerState) => void>();

  constructor(speech: SpeechPort, chime: ChimePort, opts: AnnouncerOptions) {
    this.speech = speech;
    this.chime = chime;
    this.gapMs = opts.gapMs;
    this.sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  state(): AnnouncerState {
    return {
      speaking: this.speaking,
      queued: this.queue.length,
      muted: this.muted,
      outputLost: this.outputLost,
      last: this.last,
    };
  }

  subscribe(fn: (s: AnnouncerState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get isSpeaking(): boolean {
    return this.speaking !== null;
  }

  /** 流す。消音中・イヤホンが外れている間は捨てる(あとからまとめて流すと場違いになるため) */
  enqueue(list: Utterance[]): void {
    if (this.muted || this.outputLost || list.length === 0) return;
    for (const u of list) {
      // 優先度の高い順。同じ優先度なら来た順
      const at = this.queue.findIndex((q) => q.priority < u.priority);
      if (at < 0) this.queue.push(u);
      else this.queue.splice(at, 0, u);
    }
    this.emit();
    void this.pump();
  }

  /** 今の読み上げを止め、待っているものも捨てる */
  stop(): void {
    this.generation++;
    this.queue = [];
    if (this.speaking && !this.cancelSent) {
      this.cancelSent = true;
      this.speech.cancel();
    }
    this.emit();
  }

  /** 直前の読み上げを繰り返す(合図音なし) */
  replayLast(): void {
    if (this.last) this.enqueue([{ ...this.last, chime: null, priority: 4 }]);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
    this.emit();
  }

  setOutputLost(lost: boolean): void {
    if (this.outputLost === lost) return;
    this.outputLost = lost;
    if (lost) this.stop();
    this.emit();
  }

  private async pump(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.queue.length && !this.muted && !this.outputLost) {
        const gen = this.generation;
        const u = this.queue.shift()!;
        this.speaking = u;
        this.cancelSent = false;
        this.last = u;
        this.emit();
        if (u.chime) await this.chime.play(u.chime).catch(() => undefined);
        if (gen === this.generation) await this.speech.speak(u.text, u.lang).catch(() => undefined);
        this.speaking = null;
        this.emit();
        // 止められた直後(繰り返し・飛ばす)は間をあけずに次へ
        if (this.queue.length && gen === this.generation) await this.sleep(this.gapMs);
      }
    } finally {
      this.speaking = null;
      this.running = false;
      this.emit();
    }
  }

  private emit(): void {
    const s = this.state();
    this.listeners.forEach((l) => l(s));
  }
}
