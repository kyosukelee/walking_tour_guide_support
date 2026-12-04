// 読み上げの PWA 実装(Web Speech API)。Expo 版では expo-speech で置き換える。
import type { SpeechPort } from '../../core/announcer';
import { BCP47 } from '../../core/phrases';
import type { Lang, VoiceSetting } from '../../core/types';

const synth = (): SpeechSynthesis | null =>
  typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

/** 端末に入っている声の一覧。読み込みが遅い端末があるので少し待つ */
export function loadVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const now = s.getVoices();
  if (now.length) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = () => {
      s.removeEventListener('voiceschanged', done);
      resolve(s.getVoices());
    };
    s.addEventListener('voiceschanged', done);
    setTimeout(done, timeoutMs);
  });
}

export function voicesFor(voices: SpeechSynthesisVoice[], lang: Lang): SpeechSynthesisVoice[] {
  const want = BCP47[lang].toLowerCase();
  const base = lang.toLowerCase();
  return voices.filter((v) => {
    const l = v.lang.toLowerCase().replace('_', '-');
    return l === want || l.split('-')[0] === base;
  });
}

export class WebSpeech implements SpeechPort {
  private readonly setting: (lang: Lang) => VoiceSetting;
  private voices: SpeechSynthesisVoice[] = [];

  constructor(setting: (lang: Lang) => VoiceSetting) {
    this.setting = setting;
    void loadVoices().then((v) => (this.voices = v));
  }

  static isAvailable(): boolean {
    return synth() !== null;
  }

  speak(text: string, lang: Lang): Promise<void> {
    const s = synth();
    if (!s) return Promise.resolve();
    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = BCP47[lang];
      const { voiceURI, rate } = this.setting(lang);
      const voice =
        (voiceURI && this.voices.find((v) => v.voiceURI === voiceURI)) || voicesFor(this.voices, lang)[0];
      if (voice) u.voice = voice;
      u.rate = rate;
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        resolve();
      };
      u.onend = finish;
      u.onerror = finish;
      // 終わりの知らせが来ない端末への備え(1文字あたり約0.3秒+余裕)
      const guard = setTimeout(finish, (Array.from(text).length * 300) / rate + 4000);
      this.current = finish;
      s.speak(u);
    });
  }

  private current: (() => void) | null = null;

  cancel(): void {
    synth()?.cancel();
    this.current?.();
    this.current = null;
  }
}
