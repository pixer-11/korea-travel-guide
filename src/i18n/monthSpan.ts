import { localeCodes, type Lang } from './utils';
import { monthRuns } from '../lib/when-to-go.mjs';

const TO: Record<Lang, string> = { en: '–', ko: '~', ja: '～', es: '-', zh: '—' };
const short = (m: number, lang: Lang) => new Intl.DateTimeFormat(localeCodes[lang], { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, m - 1, 15)));

/** "Nov–Mar" or "Apr–May, Oct": a list of months as a reader would say it. */
export const monthSpan = (months: number[], lang: Lang) =>
  monthRuns(months).map(([a, b]: number[]) => (a === b ? short(a, lang) : `${short(a, lang)}${TO[lang]}${short(b, lang)}`)).join(lang === 'ja' || lang === 'zh' ? '、' : ', ');
