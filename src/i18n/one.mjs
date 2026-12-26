// "1 guides" → "1 guide". A count template is written for many, and a place with a
// single guide read "1 guides" on 240 rows of /regions, in English and in Spanish; the
// day before a festival its card said "In 1 days" and "Faltan 1 días" (2026-12-24).
// For count labels only, never article text: "Line 1 stops at…" is a verb.
const ONE = {
  en: { destinations: 'destination', 'good places': 'good place', guides: 'guide', countries: 'country', places: 'place', cities: 'city', events: 'event', stops: 'stop', courses: 'course', days: 'day' },
  es: { destinos: 'destino', 'buenos destinos': 'buen destino', guías: 'guía', países: 'país', lugares: 'lugar', ciudades: 'ciudad', eventos: 'evento', paradas: 'parada', itinerarios: 'itinerario', días: 'día' },
};

/** A filled count label with its noun in the singular after a bare 1. */
export function one(text, lang) {
  const words = ONE[String(lang).slice(0, 2)];
  if (!words) return text;
  return String(text).replace(/(?<![\d.,]|Formula |Fórmula )1 ((?:good |buenos )?\p{L}+)/gu, (m, w) => (words[w] ? `1 ${words[w]}` : m))
    .replace(/\b1 place were\b/, '1 place was').replace(/\bFaltan 1 /, 'Falta 1 ');
}
