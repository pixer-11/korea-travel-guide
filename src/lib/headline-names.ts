// City and country names in Chinese, so that no headline breaks inside one
// (word-breaks.mjs takes them as an argument and stays importable from plain Node).
// 阿拉伯|联合|酋长国 is left out: three words, too long for a narrow column.
import places from '../i18n/places.json';
import { nameIndex } from './word-breaks.mjs';

export const ZH_NAMES = nameIndex([...Object.values(places as Record<string, { zh?: string }>).map((p) => p.zh).filter((n) => n !== '阿拉伯联合酋长国'), '起终点']);
