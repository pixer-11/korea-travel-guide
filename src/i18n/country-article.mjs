/**
 * "Planning a trip to United States?" Every English sentence with a {country} in it
 * was written with Japan in mind, and four of our countries take "the". Only after a
 * preposition or "visit": "All United States guides" and a heading that is just the
 * name are right as they are. Other languages never match.
 */
const BARE = /\b(in|into|to|for|of|from|visit|explore|across|around|about) (?=(?:United States|United Kingdom|United Arab Emirates|Philippines)\b)/gi;

/** @param {string} text */
export const withArticle = (text) => String(text).replace(BARE, '$1 the ');
