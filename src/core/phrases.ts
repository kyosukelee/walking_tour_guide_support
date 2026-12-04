// 耳に届ける決まった文言(日本語・英語・韓国語)。画面の文言(i18n.ts)とは別に、案内の言語で選ぶ。
import type { Lang, TurnDirection } from './types';

const TURN: Record<Lang, Record<TurnDirection, string>> = {
  ja: {
    left: '次の角を左',
    right: '次の角を右',
    straight: '次の角はまっすぐ',
    'slight-left': '斜め左へ',
    'slight-right': '斜め右へ',
    'u-turn': 'ここで引き返す',
  },
  en: {
    left: 'Turn left at the next corner',
    right: 'Turn right at the next corner',
    straight: 'Go straight at the next corner',
    'slight-left': 'Bear left',
    'slight-right': 'Bear right',
    'u-turn': 'Turn back here',
  },
  ko: {
    left: '다음 모퉁이에서 왼쪽으로',
    right: '다음 모퉁이에서 오른쪽으로',
    straight: '다음 모퉁이에서 직진',
    'slight-left': '왼쪽 비스듬히',
    'slight-right': '오른쪽 비스듬히',
    'u-turn': '여기서 되돌아가기',
  },
};

export const BCP47: Record<Lang, string> = { ja: 'ja-JP', en: 'en-US', ko: 'ko-KR' };

export function turnPhrase(lang: Lang, d: TurnDirection): string {
  return TURN[lang][d];
}

/** 地点に近づいたとき。例: 「まもなく原爆ドーム。要点は3つ」 */
export function arrivePhrase(lang: Lang, name: string, points: number, last: boolean): string {
  switch (lang) {
    case 'ja':
      return [`まもなく${name}`, last ? '最後の地点' : '', points ? `要点は${points}つ` : '']
        .filter(Boolean)
        .join('。');
    case 'en':
      return [
        `${name} ahead`,
        last ? 'This is the last stop' : '',
        points ? `${points} key point${points === 1 ? '' : 's'}` : '',
      ]
        .filter(Boolean)
        .join('. ');
    case 'ko':
      return [`곧 ${name}`, last ? '마지막 지점' : '', points ? `요점은 ${points}가지` : '']
        .filter(Boolean)
        .join('. ');
  }
}

/** 要点を読むとき。例: 「1つ目、1915年に完成」 */
export function pointPhrase(lang: Lang, index: number, text: string): string {
  const n = index + 1;
  switch (lang) {
    case 'ja':
      return `${n <= 9 ? `${n}つ目` : `${n}番目`}、${text}`;
    case 'en':
      return `Point ${n}. ${text}`;
    case 'ko':
      return `${n}번째, ${text}`;
  }
}

export function pointsDonePhrase(lang: Lang): string {
  return { ja: '要点は以上', en: "That's all the key points", ko: '요점은 여기까지' }[lang];
}

/** 次の目的地までの距離(10m単位に丸める) */
export function nextTargetPhrase(lang: Lang, name: string, meters: number): string {
  const m = Math.max(10, Math.round(meters / 10) * 10);
  switch (lang) {
    case 'ja':
      return `次は${name}、あと${m}メートル`;
    case 'en':
      return `Next: ${name}, ${m} meters`;
    case 'ko':
      return `다음은 ${name}, ${m}미터 남음`;
  }
}

export function routeDonePhrase(lang: Lang): string {
  return { ja: 'すべての地点を回りました', en: 'All stops completed', ko: '모든 지점을 돌았습니다' }[lang];
}

export function startPhrase(lang: Lang): string {
  return { ja: '案内を始めます', en: 'Guidance started', ko: '안내를 시작합니다' }[lang];
}

export function skippedPhrase(lang: Lang, name: string): string {
  return { ja: `${name}を飛ばします`, en: `Skipping ${name}`, ko: `${name}을(를) 건너뜁니다` }[lang];
}

export function waitingFixPhrase(lang: Lang): string {
  return { ja: '位置を確認しています', en: 'Checking your location', ko: '위치를 확인하고 있습니다' }[lang];
}
