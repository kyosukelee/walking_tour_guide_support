// ツアー1回分の部品をつなぐ(PWA 版)。画面からは start / stop / command だけを呼ぶ。
import { BrowserLocation } from '../adapters/pwa/browserLocation';
import { MediaControls } from '../adapters/pwa/mediaControls';
import { ScreenWake } from '../adapters/pwa/wakeLock';
import { WebChime } from '../adapters/pwa/webChime';
import { WebSpeech } from '../adapters/pwa/webSpeech';
import { Announcer, type AnnouncerState } from '../core/announcer';
import { GuidanceEngine, PRIORITY, type GuideItem, type GuidanceStatus } from '../core/guidance';
import { startPhrase } from '../core/phrases';
import type { LocationWatcher, WatchErrorCode } from '../core/ports';
import { SimulatedWatcher } from '../core/simulate';
import { mapMediaAction, TourController, type TourCommand } from '../core/tour';
import type { Lang, Settings } from '../core/types';

export interface TourSnapshot {
  guidance: GuidanceStatus;
  announcer: AnnouncerState;
  gpsError: WatchErrorCode | null;
  simulationEnded: boolean;
}

export interface TourSessionOptions {
  items: GuideItem[];
  lang: Lang;
  settings: Settings;
  routeName: string;
  /** 試運転のときの倍速。null なら実際の位置を使う */
  simulateMultiplier: number | null;
}

/** 通知と通知の間(設計書: 間に数秒あける) */
const GAP_MS = 1500;
/**
 * 読み上げ中とその直後に音が止まったときは、イヤホンが外れたのではなく、
 * 端末の読み上げが一時的に音を奪ったとみなして再開する(Android の挙動への備え。実機で要検証)
 */
const SPEECH_FOCUS_GRACE_MS = 2000;

export class TourSession {
  readonly controller: TourController;
  private readonly opts: TourSessionOptions;
  private readonly chime = new WebChime();
  private readonly media: MediaControls;
  private readonly wake = new ScreenWake();
  private readonly watcher: LocationWatcher;
  private stopWatch: (() => void) | null = null;
  private unsubscribe: (() => void) | null = null;
  private gpsError: WatchErrorCode | null = null;
  private simulationEnded = false;
  private stopped = false;
  private lastSpeechEndAt = 0;
  private readonly listeners = new Set<(s: TourSnapshot) => void>();

  constructor(opts: TourSessionOptions) {
    this.opts = opts;
    const speech = new WebSpeech((lang) => opts.settings.voices[lang]);
    const announcer = new Announcer(speech, this.chime, { gapMs: GAP_MS });
    const engine = new GuidanceEngine(opts.items, opts.lang, { autoReadPoints: opts.settings.autoReadPoints });
    this.controller = new TourController(engine, announcer);
    this.media = new MediaControls({
      onAction: (a) => this.command(mapMediaAction(a, opts.settings.oneEar)),
      onOutputChange: (lost) => {
        const nearSpeech =
          announcer.isSpeaking || Date.now() - this.lastSpeechEndAt < SPEECH_FOCUS_GRACE_MS;
        if (lost && nearSpeech) {
          setTimeout(() => void this.media.resume(), 300);
          return;
        }
        announcer.setOutputLost(lost);
      },
    });
    this.watcher =
      opts.simulateMultiplier === null
        ? new BrowserLocation()
        : new SimulatedWatcher(
            opts.items,
            { speedMps: 1.2, multiplier: opts.simulateMultiplier, tickMs: 1000 },
            () => {
              this.simulationEnded = true;
              this.emit();
            },
          );
  }

  /** 開始ボタンを押したときに呼ぶ(音・イヤホン操作・画面点灯は、操作の中でしか始められないため) */
  async start(): Promise<void> {
    const { announcer } = this.controller;
    let wasSpeaking = false;
    this.unsubscribe = announcer.subscribe((s) => {
      if (wasSpeaking && !s.speaking) this.lastSpeechEndAt = Date.now();
      wasSpeaking = s.speaking !== null;
      this.emit();
    });
    await this.chime.unlock();
    await this.media.start(this.opts.routeName, 'Walking Tour Guide Support');
    await this.wake.acquire();
    announcer.enqueue([
      { kind: 'info', text: startPhrase(this.opts.lang), lang: this.opts.lang, chime: 'info', priority: PRIORITY.info },
    ]);
    this.stopWatch = this.watcher.watch(
      (p) => {
        this.gpsError = null;
        this.controller.onPosition(p);
        this.emit();
      },
      (code) => {
        this.gpsError = code;
        this.emit();
      },
    );
    this.emit();
  }

  get simulated(): boolean {
    return this.opts.simulateMultiplier !== null;
  }

  /** 状態が変わるたびに呼ばれる(画面の更新用) */
  listen(fn: (s: TourSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  command(cmd: TourCommand): void {
    this.controller.command(cmd);
    this.emit();
  }

  setMuted(muted: boolean): void {
    this.controller.announcer.setMuted(muted);
  }

  /** イヤホンをつなぎ直したあと、画面の「再開」から */
  async resumeOutput(): Promise<void> {
    await this.media.resume();
    this.controller.announcer.setOutputLost(false);
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.stopWatch?.();
    this.stopWatch = null;
    this.controller.announcer.stop();
    this.unsubscribe?.();
    this.media.stop();
    this.wake.release();
    this.chime.close();
  }

  snapshot(): TourSnapshot {
    return {
      guidance: this.controller.engine.status(),
      announcer: this.controller.announcer.state(),
      gpsError: this.gpsError,
      simulationEnded: this.simulationEnded,
    };
  }

  private emit(): void {
    const s = this.snapshot();
    this.listeners.forEach((l) => l(s));
  }
}
