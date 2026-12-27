// The questions a translation may carry: the ones its English asks, and no more.
//
// The Spanish and Chinese pages of the Lingaraj temple carried five questions nobody had written,
// opening hours among them, because their English had none and the model filled the empty list by
// itself. Two corrections of the text went by without touching them (2026-12-27).

/** @param {unknown} translated @param {unknown} english */
export function faqInStep(translated, english) {
  const asked = Array.isArray(english) ? english.length : 0;
  return Array.isArray(translated) ? translated.filter((f) => f?.q && f?.a).slice(0, asked) : [];
}
