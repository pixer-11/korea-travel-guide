import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { translatorTalk } from './translator-talk.mjs';

test('a translation that corrects itself on the page is caught', () => {
  const bad = {
    zh: ['成员包括文星？不，应为玟星，以及华莎。', '该寺（原文为Lopan）位于', '此处保留原名。', '（译者注：此处指市场）', '（更正：应为1897年）', '从裕廊东（应为“友诺士”，Eunos）地铁站步行', '紧邻涯月（见下）——译注：位于沙溪里'],
    ja: ['カサ・モリ（訳注：映画館）', 'この寺（原文ではロパン）は', 'いや、正しくは星見台です。', '（訂正：1897年）', '涯月——訳注：沙渓里のそば'],
    ko: ['첨성대(역주: 천문대)', '이 사원(원문은 로판)은', '아니, 정확히는 북쪽입니다.', '(정정: 1897년)', '애월 - 역주: 사계리 옆'],
    es: ['Casa Mori (nota del traductor)', 'el templo (en el original) de', 'abre a las 9 — no, mejor dicho a las 10', 'en 1897, no, perdón, en 1898'],
  };
  for (const [lang, list] of Object.entries(bad)) for (const s of list) assert.ok(translatorTalk(s, lang).length, `${lang}: ${s}`);
});

test('ordinary sentences are left alone', () => {
  const good = {
    zh: ['苏志燮曾出演《对不起，我爱你》。', '（注：水烟在室内禁止。）', '这里适合带孩子吗？不太适合。', '要预订吗？不，直接去就行。', '原文化宫于1962年建成。', '参观时应为礼拜者留出位置。'],
    ja: ['（注：月曜休館）', 'いや、そんなことはありません。', '原文化会館の隣です。'],
    ko: ['(참고: 월요일 휴관)', '아니, 정말 그렇게 이른 시간에요?', '원문동 주민센터 맞은편입니다(원문동).', '정정당당하게 겨루는 경기입니다.'],
    es: ['el Altar del Perdón', '¿Hace falta reservar? No, puede ir directamente.', 'El original se conserva en el museo.'],
  };
  for (const [lang, list] of Object.entries(good)) for (const s of list) assert.deepEqual(translatorTalk(s, lang), [], `${lang}: ${s}`);
});

test('no published translation argues with itself', () => {
  const hits = []; let read = 0;
  for (const dir of ['i18n', 'itineraries-i18n', 'essentials-i18n', 'essentials-topics-i18n', 'static-pages-i18n']) {
    for (const lang of ['ko', 'ja', 'es', 'zh']) {
      const d = `src/content/${dir}/${lang}`;
      if (!existsSync(d)) continue;
      for (const f of readdirSync(d)) {
        if (!f.endsWith('.md')) continue;
        read++;
        for (const h of translatorTalk(readFileSync(`${d}/${f}`, 'utf8'), lang)) hits.push(`${dir}/${lang}/${f}: ${h}`);
      }
    }
  }
  assert.ok(read > 0, 'no translation was read — run from the repository root');
  assert.deepEqual(hits, []);
});
