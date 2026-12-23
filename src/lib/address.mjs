// Google Places hands back addresses that START with an Open Location Code
// ("CC7W+96Q - Al Bustan - Ajman", "9H45+98Q Ayutthaya Historical Park, …")
// wherever the street grid is thin — 87 live guides on 2026-08-23, mostly the
// Gulf and rural Thailand. The code is meaningless to a reader and sat as the
// first thing in the At-a-glance card ("the address looks like a password",
// competitor audit). It is dropped at render time — the stored value stays as
// Google gave it, and the rest of the line ("Al Bustan - Ajman - UAE") is the
// part a human can use.
const PLUS_CODE = /^[23456789CFGHJMPQRVWX]{2,8}\+[23456789CFGHJMPQRVWX]{2,}\s*(?:[-–,·]\s*)?/;

// The same code between two commas ("Gergeti,, MJ6G+7HC, Stepantsminda") helps no reader either.
const INNER_CODE = /[,،]\s*[23456789CFGHJMPQRVWX]{4,8}\+[23456789CFGHJMPQRVWX]{2,3}(?=\s*[,،])/g;

/** The address without plus codes, its commas set as written: "resorts ,Eastern" → "resorts, Eastern". */
export function stripPlusCode(address) {
  if (typeof address !== 'string') return '';
  const out = address.replace(PLUS_CODE, '').replace(INNER_CODE, '')
    .replace(/(?:\s*[,،])+(\s*[,،])/g, (_, last) => last.trim()).replace(/\s+,/g, ',').replace(/,(?=\p{L})/gu, ', ').trim();
  // If the address WAS only a plus code, there is nothing readable to show.
  return out;
}
