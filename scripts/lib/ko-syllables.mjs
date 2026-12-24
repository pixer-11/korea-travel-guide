// Broken-syllable detection for Korean output (ko).
//
// The translator occasionally emits a Hangul syllable a jamo or two off the one
// it meant: 쯤 has shipped as 쯽·쯴·쯈·쯍·쯑·쯘·쯐·쯃·쯌·쯀, 쪽 as 쪤, 딪 as 딖,
// 퍼 as 퍁 — the owner caught 장소쯽 on a live page (2026-08-08) and 14 more
// arrived with the next day's retranslation wave. Modern Korean prose lives
// inside the KS X 1001 wansung set (2,350 syllables, generated into
// src/data/ko-wansung.txt); a syllable outside it is a typo UNLESS it is a known
// loanword transliteration — Thai/Vietnamese names legitimately use extended
// syllables (똠얌, 프라웻, 왓 쩻 욧…). Add new legit syllables to the allowlist;
// never loosen the set.
//
// There is deliberately NO automatic repair. The corruptions are not a fixed
// offset — 쯤→쯽 changes both the vowel and the final, and 쯤 and 쪽 corrupt into
// the same ㅉ block — so only the surrounding words say which syllable was meant.
// The machine's job is therefore to never WRITE one (translate-posts retries),
// and the audit's job is to catch whatever still slips through.
import { readFileSync } from 'node:fs';

const KO_WANSUNG = new Set(readFileSync(new URL('../../src/data/ko-wansung.txt', import.meta.url), 'utf8'));
// Exported: scripts/fix-broken-syllables.mjs reads THIS set rather than keeping
// its own copy. Two copies drifted apart once already — the fixer repaired a
// syllable the audit still called broken, so the warning never cleared.
// 뱡: 뱡뱡면 (biangbiang noodles, Xi'an) — the gate held a correct Opus
// translation of xi-an-beiyuanmen on it (2026-09-28 A/B).
// 녤: 아녤리 (Agnelli — Turin's Pinacoteca Agnelli on the Lingotto roof), the
// standard spelling; the fixer deleted turin-club-to-club-c2c-festival for it
// on 2026-10-05 and every retranslation wrote it again.
// 몐·폔: the standard Korean spelling of Chinese mian/pian (외래어 표기법 —
// 사몐다오 沙面岛). Outside KS X 1001, so a Guangzhou guide's correct
// translation was deleted as "broken" (2026-10-12). The rest of that
// table's ㅖ-row (볜 뎬 롄 녠 톈) is already in the 2,350.
// 쩬·믕·꽌: Vietnamese under the 외래어 표기법 — trên/chén → 쩬 (tr·ch = ㅉ),
// mừng → 믕 (ư = 으, ng = ㅇ: 쭉 믕 남 머이, "Chúc mừng năm mới"), Quan → 꽌
// (qu + a is written 꽈: 꽌호아 Quan Hoa, as Quảng is 꽝). Two correct
// translations — the Ho Chi Minh City Tết guide and the Pu Luong marathon —
// went out as "broken" on 2026-11-19 and were queued for deletion on every
// publish. None is in the fixer's table of known shatters (those are 쯤/쪽/딪/퍼).
export const KO_EXTENDED_OK = new Set([...'웻똠쩻뻄뻭녓얙뻉뜽냣셱췩뱡녤몐폔쩬믕꽌']);
// Whole words, for a syllable that is a typo everywhere else: 됭 is 된 mangled
// in 됭장 (Codex, 10-03), but 베르됭 (Verdun — Nicholas of Verdun, goldsmith of
// Cologne's Shrine of the Three Kings) is the standard spelling; the Cologne
// posts were retranslated three times over it.
// 푈클링겐 (Völklingen — the UNESCO ironworks near Saarbrücken; German ö+l is
// 푈 under the 외래어 표기법). The fixer deleted saarbrucken-bwf-hylo-open for it
// and the retranslation wrote it again (2026-10-27). A word, not the syllable:
// 푈 is one jamo off 펠 and 풀.
// 쿠르슌루 (Kurşunlu — the Kurşunlu Mosque complex in Nevşehir; Turkish şu+n
// is 슌). The fixer would delete nevsehir-ettu-european-u13-championships for
// it and the retranslation would write it again (2026-11-16). A word, not the
// syllable: 슌 is one jamo off 순 and 숀.
// 알마슌 (Al-Mashun — Masjid Raya Al-Mashun, the Great Mosque of Medan). The
// fixer would delete medan-rahmat-international-wildlife-museum-gallery for it
// and the retranslation would write it again (2026-12-06). Same 슌 as above.
// 됭케르크 (Dunkerque — the standard 외래어 표기, same 됭 as 베르됭). The fixer
// deleted the Cappelle-la-Grande chess translation for it on 12-13 and 12-14
// and each retranslation wrote it again (evening sweep 2026-12-14).
// 굴럄 (Gafur Gulyam — the Uzbek poet; Gafur Gulyam Park in Tashkent). The
// fixer would delete the Tashkent New Year post's Korean translation for it and
// the retranslation would write it again (evening sweep 2026-12-24). A word,
// not the syllable: 럄 alone is one jamo off 럼 and 렴.
export const KO_WORDS_OK = ['베르됭', '푈클링겐', '쿠르슌루', '알마슌', '됭케르크', '굴럄'];
const okWords = new RegExp(KO_WORDS_OK.join('|'), 'g');

// Every broken syllable in `text`, each with a little context so a human can see
// the word it belongs to.
export function koBrokenSyllables(text) {
  const bad = [];
  // Same length, so the context below still points at the right place.
  const scan = String(text ?? '').replace(okWords, (w) => '가'.repeat(w.length));
  for (const m of scan.matchAll(/[가-힣]/g)) {
    const ch = m[0];
    if (KO_WANSUNG.has(ch) || KO_EXTENDED_OK.has(ch)) continue;
    bad.push(`${ch} — ${text.slice(Math.max(0, m.index - 12), m.index + 13).replace(/\n/g, ' ')}`);
  }
  return bad;
}

// The distinct broken syllables in a whole translation payload (title,
// description, quickAnswer, body, faq). Used as a write gate, so it reads every
// field the model filled — a mangled syllable in a FAQ answer is just as visible
// as one in the body.
export function koMangledSyllables(out) {
  const seen = new Set();
  const fields = [out?.title, out?.description, out?.quickAnswer, out?.body];
  for (const f of Array.isArray(out?.faq) ? out.faq : []) fields.push(f?.q, f?.a);
  for (const f of fields) {
    for (const hit of koBrokenSyllables(f)) seen.add(hit.split(' — ')[0]);
  }
  return [...seen];
}
