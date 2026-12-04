// ツアー中の操作のまとめ役。位置・イヤホン・画面のボタンを受けて、判定と読み上げをつなぐ。
import type { Announcer } from './announcer';
import type { GuidanceEngine } from './guidance';
import type { Position } from './ports';

/** イヤホンから届く合図(タップの回数ではなく、再生・前へ・次へ) */
export type MediaAction = 'playpause' | 'previous' | 'next';

/** アプリとしての操作 */
export type TourCommand = 'primary' | 'repeat' | 'skip';

/**
 * イヤホンの合図を操作に読み替える。
 * 片耳モードでは、前へ・次へのどちらも「繰り返す」にする(左右どちらの耳でも同じ操作になるように)。
 */
export function mapMediaAction(action: MediaAction, oneEar: boolean): TourCommand {
  if (action === 'playpause') return 'primary';
  if (oneEar) return 'repeat';
  return action === 'previous' ? 'repeat' : 'skip';
}

export class TourController {
  readonly engine: GuidanceEngine;
  readonly announcer: Announcer;

  constructor(engine: GuidanceEngine, announcer: Announcer) {
    this.engine = engine;
    this.announcer = announcer;
  }

  onPosition(p: Position): void {
    this.announcer.enqueue(this.engine.onPosition(p));
  }

  command(cmd: TourCommand): void {
    switch (cmd) {
      case 'primary':
        // 読み上げ中なら止めるだけ(設計書: 話の邪魔をしない)
        if (this.announcer.isSpeaking) this.announcer.stop();
        else this.announcer.enqueue(this.engine.primary());
        return;
      case 'repeat':
        this.announcer.stop();
        this.announcer.replayLast();
        return;
      case 'skip':
        this.announcer.stop();
        this.announcer.enqueue(this.engine.skip());
        return;
    }
  }
}
