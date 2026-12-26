// ─────────────────────────────────────────────────────────────
//  REGION OUTLIER — 구역(region) 태그가 실제 장소와 어긋난 글을 찾는다.
//
//  2026-09-02 심층검증에서 라이브 글 24편의 `region`(홍콩·싱가포르·UAE·대만은
//  구역 단위)이 실제 주소와 달랐다: 사이궁에 있는 민속박물관이 "Lantau Island",
//  침사추이의 우주박물관이 "Sai Kung". 생성기가 검색어에 쓴 구역명을 그대로
//  region에 적었고, 구글이 돌려준 좌표·주소는 아무도 region과 대조하지 않았다.
//  구역 허브(/regions/<slug>/)와 일정표가 region으로 만들어지니 오류가 그대로
//  전파된다. country-bbox 게이트(같은 날)는 나라만 본다 — 이 검사가 구역 몫.
//
//  세 경로 중 하나면 잡는다(코덱스 리뷰 09-02 1·2차 — 1차 규칙은 거리만 봐서
//  "Hong Kong"의 디즈니랜드, "Beijing"의 이화원 같은 정상 글 62편을 오탐했고,
//  2차 규칙은 거리+피어 3편을 전제해 수리한 24편 중 12편을 놓쳤다):
//   1. 주소 단독 — place.address 가 같은 나라의 *다른* 라이브 구역명을 단어
//      단위로 담고 자기 구역명은 담지 않는다("… Tsim Sha Tsui, Kowloon"인데
//      region 은 Sai Kung). 피어 수·거리 불문 — 이것이 원래 부류 그 자체다.
//      단, 부모·자식 구역의 이름은 증거가 아니다(Sun Moon Lake 주소의 Nantou,
//      Koh Phi Phi 주소의 Krabi — 주소 과반이 부르는 이름으로 학습), 포괄
//      라벨(나라 이름, 두 구역 이상의 부모 — Dubai·Abu Dhabi)도 아니며, 글이
//      자기 구역의 측정된 테두리(퍼짐의 2배) 안에 있으면 지명 하나로 잡지
//      않는다(Provence 라벨 아래 Avignon 의 교황궁).
//   1b. 부모·자식 이름이라도 (a) 자기 구역에서 멀면 증거다 — Alishan 글의
//      "Chiayi County" 는 Alishan 에서 40 km 떨어진 공연장을 변호하지 못한다.
//   2. 좌표 — (a) 자기 구역에서 멀고 AND 다른 라이브 구역의 무리(커밋 3편
//      이상) 한가운데(3 km 안, 자기 구역보다 가깝게) 앉아 있다(ArtScience
//      Museum 이 Marina Bay 글들 옆). 자기 구역이 3편 미만이면 좌표로는
//      판정하지 않는다: 빽빽한 도시에선 정상 Bugis 글도 Kampong Glam 무리에서
//      0.5 km 라, 근접만으로 잡으면 한 편짜리 구역의 글이 전부 걸린다(09-03
//      시도, 라이브 29편 오탐).
//   (a) 거리 = 같은 country+region 의 커밋된 라이브 글 3편 이상이 있을 때, 그
//      구역 중앙점(위도·경도 각각의 중앙값)에서 1.5 km 초과 AND 구역 중앙
//      퍼짐(각 글→중앙점 거리의 중앙값)의 4배 초과.
//  자기 region 이 포괄 라벨이면 아예 판정하지 않는다(도시는 제 구역들을 다
//  품는다). 실측(09-03, 수리 전 24편 재생): 14편 포착, 라이브 오탐 0.
//
//  피어(peer)는 커밋된 글만이다. 이번 발행분(게이트 범위)을 피어로 세면 같은
//  구역으로 잘못 태그된 글이 여럿 한꺼번에 오면 중앙점이 그쪽으로 끌려가
//  n=3 이면 다 잡고 n≥4 면 다 놓치는 뒤집힘이 생긴다(코덱스 리뷰).
// ─────────────────────────────────────────────────────────────

export const DEFAULTS = Object.freeze({
  minPeers: 3,        // (a) 를 판정할 최소 커밋 피어 수
  minKm: 1.5,         // (a) 절대 거리 문턱 (머리말 참조 — 10 은 도시 라벨 보호용이었다)
  spreadFactor: 4,    // (a) 퍼짐 배수 문턱
  clusterKm: 3,       // (b) 다른 구역 무리로 인정할 최대 거리
  kinMinKm: 10,       // Path 1b: 부모·자식 이름 주소를 증거로 삼는 절대 거리(그 구역이 더 가깝지 않을 때)
  catchAllMinRegions: 2, // 이름이 이만큼의 다른 구역 주소에 들어가면 포괄 라벨
  thinFarKm: 5,       // Path 3: 피어 1~2편인 구역에서 이만큼 멀면
  thinRatio: 3,       // …다른 구역 글이 이 배수 이상 가까울 때 잡는다
});

const EARTH_KM = 6371;
const rad = (d) => (d * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.sqrt(Math.min(1, a)));
}

export function median(nums) {
  const s = [...nums].sort((a, b) => a - b);
  const n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

const hasCoords = (p) => typeof p?.lat === 'number' && typeof p?.lng === 'number' && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/**
 * Median point and median spread of a set of {lat,lng} peers.
 * @returns {{ lat: number, lng: number, spreadKm: number, n: number } | null}
 */
export function regionCentre(peers) {
  const pts = peers.filter(hasCoords);
  if (!pts.length) return null;
  const lat = median(pts.map((p) => p.lat));
  const lng = median(pts.map((p) => p.lng));
  const spreadKm = median(pts.map((p) => haversineKm(p.lat, p.lng, lat, lng)));
  return { lat, lng, spreadKm, n: pts.length };
}

/**
 * (a) Is `post` geographically out of place among `peers` (the committed live
 * posts of the same country+region)? Returns null when there is nothing to say
 * — missing coordinates, or fewer than `minPeers` peers with coordinates — and
 * a finding when the post sits beyond BOTH distance thresholds.
 */
export function regionOutlier(post, peers, opts = {}) {
  const { minPeers, minKm, spreadFactor } = { ...DEFAULTS, ...opts };
  if (!hasCoords(post)) return null;
  const centre = regionCentre(peers);
  if (!centre || centre.n < minPeers) return null;
  const distanceKm = haversineKm(post.lat, post.lng, centre.lat, centre.lng);
  if (distanceKm > minKm && distanceKm > spreadFactor * centre.spreadKm) {
    return { distanceKm, spreadKm: centre.spreadKm, peers: centre.n, centre: { lat: centre.lat, lng: centre.lng } };
  }
  return null;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A region name followed by a street word is a street, not a place: "New York
// Ave NE, Washington" does not put the National Arboretum in New York.
const STREET = '(?!\\s+(?:Ave|Avenue|Rd|Road|St|Street|Blvd|Boulevard|Dr|Drive|Ln|Lane|Hwy|Highway|Way|Pl|Place|Sq|Square)\\b)';
const wordMatcher = (name) => new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(name)}(?![\\p{L}\\p{N}])${STREET}`, 'iu');

/** Whole-word, case-insensitive, not-a-street-name: does `text` name the place `name`? */
export function mentions(text, name) {
  if (!text || !name) return false;
  return wordMatcher(name).test(String(text));
}

/**
 * `text` without the longer region names that contain `name`: "New Taipei City"
 * does not mention Taipei. Read as a mention, it taught the check that Taipei is
 * the parent of Jiufen and Pingxi, so Taipei counted as a catch-all label and
 * was never evidence — and a lookout in "Xinyi District, Taipei City" went out
 * under New Taipei, telling readers it was "technically inside Taipei proper"
 * (2026-12-10; four live guides, moved 2026-12-25).
 */
export function withoutLongerNames(text, name, regions) {
  let t = String(text ?? '');
  for (const r of regions) {
    if (r === name || r.length <= name.length || !mentions(r, name)) continue;
    t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(r)}(?![\\p{L}\\p{N}])`, 'giu'), '·');
  }
  return t;
}

/**
 * (b-1) Which OTHER live region of the country does the address name?
 * Longest name first, so "Palm Jumeirah" is read before "Jumeirah". An address
 * that names the post's OWN region is a confirmation, not evidence — null.
 * Catch-all names are never evidence: "Dubai" is in every Dubai address.
 */
export function addressNamesOtherRegion(address, ownRegion, liveRegions, exclude = new Set()) {
  if (!address) return null;
  if (mentions(withoutLongerNames(address, ownRegion, liveRegions), ownRegion)) return null;
  const candidates = [...liveRegions]
    .filter((r) => r !== ownRegion && !exclude.has(r))
    .sort((a, b) => b.length - a.length);
  for (const r of candidates) if (mentions(withoutLongerNames(address, r, liveRegions), r)) return r;
  return null;
}

/**
 * Which live regions CONTAIN which, learned from the addresses: P is a parent
 * of R when a majority of R's addressed posts name P ("Nantou" in every Sun
 * Moon Lake address, "Krabi" in every Koh Phi Phi address, "Hualien" for
 * Taroko Gorge). An address naming a parent — or a child — of the post's own
 * region is not evidence of a wrong label; it is the same place at another
 * administrative level. Majority, not "any": one stray mention per region is
 * exactly what a mis-tagged post produces — with "any", "Tsim Sha Tsui" read
 * as a Hong Kong-wide label because the three posts wrongly filed under Sai
 * Kung / Sha Tin / Central each carried it, and the check excused the very
 * posts it was built for.
 * @returns {Map<string, Map<string, Set<string>>>} country → region → its parents
 */
export function regionParents(livePosts) {
  const byCountry = new Map();
  for (const p of livePosts) {
    if (!p.country || !p.region) continue;
    (byCountry.get(p.country) ?? byCountry.set(p.country, []).get(p.country)).push(p);
  }
  const out = new Map();
  for (const [country, posts] of byCountry) {
    const regions = new Set(posts.map((p) => p.region));
    const parents = new Map();
    for (const r of regions) {
      const addressed = posts.filter((p) => p.region === r && p.address);
      const set = new Set();
      for (const cand of regions) {
        if (cand === r) continue;
        const m = addressed.filter((p) => mentions(withoutLongerNames(p.address, cand, regions), cand)).length;
        if (addressed.length && m * 2 > addressed.length) set.add(cand); // strict majority
      }
      parents.set(r, set);
    }
    out.set(country, parents);
  }
  return out;
}

/**
 * City-level catch-all labels per country: the country's own name, and any
 * region name that appears in the addresses of >= `catchAllMinRegions` OTHER
 * live regions of that country ("Dubai" in Deira and Jumeirah addresses).
 * @returns {Map<string, Set<string>>} country → names
 */
export function catchAllRegions(livePosts, opts = {}) {
  const { catchAllMinRegions } = { ...DEFAULTS, ...opts };
  const byCountry = new Map();
  for (const p of livePosts) {
    if (!p.country || !p.region) continue;
    (byCountry.get(p.country) ?? byCountry.set(p.country, []).get(p.country)).push(p);
  }
  // A catch-all is a parent of at least `catchAllMinRegions` other regions
  // ("Dubai" over Deira and Jumeirah) — or simply the country's own name.
  const parents = regionParents(livePosts);
  const out = new Map();
  for (const [country] of byCountry) {
    const names = new Set([country]);
    const count = new Map();
    for (const set of parents.get(country).values()) for (const p of set) count.set(p, (count.get(p) ?? 0) + 1);
    for (const [p, n] of count) if (n >= catchAllMinRegions) names.add(p);
    out.set(country, names);
  }
  return out;
}

/**
 * Run the check over a whole corpus. `posts` carry { file, country, region,
 * lat, lng, address, draft, inScope }.
 *   - peers / live regions / catch-alls come from COMMITTED, non-draft posts
 *     only (`inScope` = this publish run's new or changed files);
 *   - every post is tested, drafts included, so a re-check of a held post
 *     still reports it.
 * A finding needs (a) the distance criterion AND (b) evidence that names
 * another region: the address, or sitting inside another region's cluster.
 */
export function findRegionOutliers(posts, opts = {}) {
  const o = { ...DEFAULTS, ...opts };
  const committed = posts.filter((p) => !p.draft && !p.inScope && p.country && p.region);
  const groups = new Map();
  for (const p of committed) {
    const k = `${p.country}|${p.region}`;
    (groups.get(k) ?? groups.set(k, []).get(k)).push(p);
  }
  const catchAlls = catchAllRegions(committed, o);
  const parents = regionParents(committed);
  const liveByCountry = new Map();
  for (const p of committed) (liveByCountry.get(p.country) ?? liveByCountry.set(p.country, new Set()).get(p.country)).add(p.region);

  const out = [];
  for (const p of posts) {
    if (!p.country || !p.region) continue;
    const catchAll = catchAlls.get(p.country) ?? new Set([p.country]);
    const live = liveByCountry.get(p.country) ?? new Set();
    // Not evidence: catch-alls, the own region's parents (Nantou for Sun Moon
    // Lake), and its children (George Town for Penang) — same place, other level.
    const tree = parents.get(p.country) ?? new Map();
    if (catchAll.has(p.region)) {
      // A city label legitimately holds all its districts — but not the city next
      // door: an address that names another city, is no district of this one and
      // never names this one ("Xinyi District, Taipei City" under New Taipei).
      if (p.region === p.country) continue;
      const own = new Set([p.country, ...(tree.get(p.region) ?? [])]);
      for (const [r, ps] of tree) if (ps.has(p.region)) own.add(r);
      const other = addressNamesOtherRegion(p.address, p.region, live, own);
      if (other) out.push({ post: p, distanceKm: null, spreadKm: null, peers: 0, evidence: { kind: 'address', region: other } });
      continue;
    }
    const related = new Set([...catchAll, ...(tree.get(p.region) ?? [])]);
    for (const [r, ps] of tree) if (ps.has(p.region)) related.add(r);
    const peers = (groups.get(`${p.country}|${p.region}`) ?? []).filter((q) => q !== p);
    const centre = regionCentre(peers);
    const distanceKm = centre && hasCoords(p) ? haversineKm(p.lat, p.lng, centre.lat, centre.lng) : null;
    const geo = { distanceKm, spreadKm: centre?.spreadKm ?? null, peers: centre?.n ?? 0 };

    // Path 0 — the guide says so itself (regionExcuse). Needs no peers and no
    // coordinates: a new country's first guides are exactly where it fires.
    const excuse = p.prose ? regionExcuse(p.prose, p.region, p.name) : null;
    if (excuse) { out.push({ post: p, ...geo, evidence: { kind: 'prose', excerpt: excuse } }); continue; }

    // Path 1 — the address alone. "Sai Kung, New Territories" under region
    // "Lantau Island" IS the original class; it needs no peers and no distance
    // (Codex second pass: the distance+3-peer precondition left 12 of the 24
    // uncaught — Al Barsha had two posts, ArtScience sits 1.5 km from Clarke
    // Quay's centre). The address must NOT name the post's own region either;
    // addressNamesOtherRegion already returns null in that case.
    // One guard: a post still inside its own region's measured envelope (a
    // region spread over 27 km, the post 47 km out — Provence / Avignon) is
    // not out of place; an area label that contains the named town is fine.
    const insideOwn = centre && centre.n >= o.minPeers && distanceKm != null && distanceKm <= 2 * centre.spreadKm;
    const named = insideOwn ? null : addressNamesOtherRegion(p.address, p.region, live, related);
    if (named) { out.push({ post: p, ...geo, evidence: { kind: 'address', region: named } }); continue; }

    // Everything below needs (a): far from its own region.
    if (!hasCoords(p)) continue;

    // Path 3 — a THIN own region (1–2 committed posts) and a post far beyond
    // anything a district spans. (a) needs three peers, so a new country's
    // second day was judged by nobody: Macau's "Hac Sa" had two guides on the
    // beach when three peninsula sights 9 km north arrived under that label
    // (2026-10-07), passed, and became the majority — the next real Hac Sa
    // trail was then the "outlier" and was held (10-08). The dense-city worry
    // that set minPeers (a Bugis post 0.5 km from Kampong Glam) is about
    // proximity; this asks for thinFarKm from the own region AND a committed
    // post of another region several times nearer — a different regime.
    // The spread factor of (a) applies too: Kampot's two guides lie 15 km
    // apart, and Bokor Hill Station 24 km out is still Kampot province — it
    // only "sat in" Kep because two Bokor-mountain guides are filed under Kep.
    // Two peers at least: one has no spread to measure, and a lone Kampot guide
    // 17 km from Bokor held the correct Bokor guide (Codex 10-08).
    if (centre && centre.n >= 2 && centre.n < o.minPeers && !mentions(p.address, p.region)
        && distanceKm > o.thinFarKm && distanceKm > o.spreadFactor * centre.spreadKm) {
      let best = null;
      for (const r of live) {
        if (r === p.region || related.has(r)) continue;
        const c = regionCentre((groups.get(`${p.country}|${r}`) ?? []).filter((q) => q !== p));
        if (!c) continue;
        const d = haversineKm(p.lat, p.lng, c.lat, c.lng);
        if (d <= o.clusterKm && d * o.thinRatio < distanceKm && (!best || d < best.km)) best = { region: r, km: d };
      }
      if (best) { out.push({ post: p, ...geo, evidence: { kind: 'cluster', region: best.region, km: best.km } }); continue; }
    }

    const hit = regionOutlier(p, peers, o);
    if (!hit) continue;

    // Path 1b — the address names a parent or child of the own region AND the
    // post is far from it. "Chiayi County" in an Alishan address excuses
    // nothing when the post is 40 km from Alishan (the Performing Arts Center
    // in Minxiong, the railway Garage Park at Chiayi Station).
    //
    // "Far" here cannot be the dense-city 1.5 km of (a). Taroko Gorge is a
    // 19 km gorge whose three committed guides share one village (spread
    // 0.3 km), so the Lushui Trail, 1.9 km up the same gorge, tripped (a) — and
    // its address names Hualien COUNTY, the gorge's own parent, whose city
    // cluster is 25 km away. It was held from the 2026-09-14 publish for being
    // exactly where it is. A kin address is evidence only when the post is
    // nearer that region than its own, or far in absolute terms.
    const kin = addressNamesOtherRegion(p.address, p.region, [...related].filter((r) => !catchAll.has(r)), new Set());
    if (kin) {
      const kc = regionCentre((groups.get(`${p.country}|${kin}`) ?? []).filter((q) => q !== p));
      const kinKm = kc ? haversineKm(p.lat, p.lng, kc.lat, kc.lng) : null;
      if ((kinKm != null && kinKm < hit.distanceKm) || hit.distanceKm > o.kinMinKm) {
        out.push({ post: p, ...hit, evidence: { kind: 'address', region: kin } });
        continue;
      }
    }

    // Path 2 — the coordinates: inside another district's cluster (>= minPeers
    // committed posts, within clusterKm, nearer than its own centre). Not for
    // a region too thin to measure: in a dense city a legitimate Bugis post
    // sits 0.5 km from the Kampong Glam cluster, so proximity alone would hold
    // every post of every one-post district (29 false holds, 09-03 trial).
    // …unless the official address NAMES the post's own region. The Hong Kong
    // Palace Museum is addressed "8 Museum Drive West Kowloon, Tsim Sha Tsui,
    // Kowloon" and filed under Tsim Sha Tsui, but the reclaimed land it stands
    // on puts it 2.3 km from that district's guides and 1.7 km from Jordan's,
    // so the coordinates alone held it from the 2026-09-16 publish. Google's
    // own address beats a centroid drawn from five posts: a real mis-filing
    // (Burj Park under Dubai Marina, addressed Downtown Dubai) never names the
    // region it is filed under, so this veto does not cover one.
    if (mentions(p.address, p.region)) continue;
    let best = null;
    for (const r of live) {
      if (r === p.region || related.has(r)) continue;
      const c = regionCentre((groups.get(`${p.country}|${r}`) ?? []).filter((q) => q !== p));
      if (!c || c.n < o.minPeers) continue;
      const d = haversineKm(p.lat, p.lng, c.lat, c.lng);
      if (d <= o.clusterKm && d < hit.distanceKm && (!best || d < best.km)) best = { region: r, km: d };
    }
    if (best) out.push({ post: p, ...hit, evidence: { kind: 'cluster', region: best.region, km: best.km } });
  }
  return out;
}

/**
 * The writer's own testimony that the region is wrong. Handed a region its
 * facts contradict, the model does not refuse — it explains: "The Macao Museum,
 * often listed under Hac Sa, actually sits inside Mount Fortress", "Old Hong
 * Kong is often listed under Kennedy Town, but it is a themed zone inside Ocean
 * Park", "Shilin Residence Park … not New Taipei". No such listing exists; the
 * label is ours. Nine guides shipped that way before anyone read one
 * (2026-10-08). Only phrases about the post's OWN region count — "listed under
 * its old name" or "the 'trendy' tag fits" say nothing about the label.
 * @returns {string|null} the offending excerpt
 */
// Codex 10-08, each reproduced: a listing with no contradiction ("correctly
// listed under Hac Sa") is not an excuse; a denial about something else ("The
// airport is not in Seattle") or a street ("not in York Road") is not about
// the guide; and "in Taipei, not New Taipei" denies without the word "in".
const CONTRA = /\b(?:but|actually|however|though|although|instead|not|isn't|wrong)\b/i;
const LOCATES = /\b(?:actually|sits?|sitting|lies|located|situated|stands?|inside|outside|across|neighbou?rhoods?|district|island|coast|peninsula|town|village|km|kilomet\w*|miles?|part of|(?:is|it's)\s+(?:actually\s+)?in|not\s+in)\b/i;
export function regionExcuse(text, region, name = '') {
  if (!text || !region) return null;
  const r = escapeRe(String(region));
  const end = `(?![\\p{L}\\p{N}])${STREET}`;
  const s = String(text);
  const excerpt = (m) => s.slice(Math.max(0, m.index - 50), m.index + m[0].length + 30).replace(/\s+/g, ' ').trim();
  // The sentence a denial sits in must be about the guide's own venue: it
  // names it, or its subject is a pronoun standing for it.
  const nameWord = String(name).split(/[^\p{L}\p{N}]+/u).find((w) => w.length >= 4 && !/^(the|park|temple|museum|garden|street|market)$/i.test(w));
  const aboutVenue = (i) => {
    const start = Math.max(s.lastIndexOf('. ', i), s.lastIndexOf('\n', i), s.lastIndexOf('? ', i), s.lastIndexOf('! ', i)) + 1;
    const sentence = s.slice(start, i).trim();
    return /^(?:it|it's|it is|this|that)\b/i.test(sentence) || (nameWord && mentions(sentence, nameWord));
  };
  const listed = new RegExp(`(?:listed|filed|tagged|labell?ed|grouped|placed|put)\\s+under\\s+(?:the\\s+)?(?:broader\\s+|greater\\s+)?["“'‘]?${r}${end}`, 'giu');
  for (const m of s.matchAll(listed)) {
    const around = s.slice(Math.max(0, m.index - 80), m.index + m[0].length + 160);
    // The contradiction must be about WHERE it is. "listed under Seattle, but
    // its permanent collection focuses on…" is no excuse (Codex, 11-06) — and
    // since the generator now drops a guide on this verdict, a loose match
    // would silently lose a good one.
    if (CONTRA.test(around) && LOCATES.test(around)) return excerpt(m);
  }
  const label = new RegExp(`["“'‘]${r}["”'’]\\s+(?:label|tag|listing|mix-up)`, 'iu').exec(s);
  if (label) return excerpt(label);
  // "not in Seattle proper" is an honest metro-area note (Bellevue), not an excuse.
  const denial = new RegExp(`\\b(?:isn't|is\\s+not|not)\\s+(?:actually\\s+|really\\s+)?in\\s+${r}${end}(?!\\s+proper\\b)|,\\s*not\\s+(?:in\\s+)?${r}${end}(?!\\s+proper\\b)`, 'giu');
  for (const m of s.matchAll(denial)) if (aboutVenue(m.index)) return excerpt(m);
  return null;
}

/**
 * The same judgement at BIRTH, for one search candidate. The generator's
 * template queries ("best museum in Hac Sa Macau") return venues from the
 * whole city, and the searched region used to be written onto whatever came
 * back — so the gate held the guide, or worse, the writer saw the address
 * disagree and invented an explanation ("often listed under Hac Sa, but it
 * actually sits on the peninsula", nine guides found 2026-10-08). Asking the
 * gate's question before the slug, title and article exist lets the guide be
 * born under the region its own address and coordinates name.
 * `committed` = the live posts in the shape findRegionOutliers takes.
 * @returns {string|null} the region the evidence names, or null to keep the searched one
 */
export function regionAtBirth(cand, { country, region }, committed, opts = {}) {
  if (!country || !region || !cand) return null;
  const me = {
    file: '(candidate)', country, region, lat: cand.lat, lng: cand.lng,
    address: cand.address ? String(cand.address) : '', draft: false, inScope: true,
  };
  const peers = committed.filter((p) => p.country === country && !p.draft);
  const hit = findRegionOutliers([...peers, me], opts).find((h) => h.post === me);
  return hit?.evidence?.region ?? null;
}

/**
 * The one declared region of the country that the address names, when it is
 * not the searched one. regionAtBirth compares a candidate with the region's
 * live posts, so a region with none yet has nothing to compare against:
 * Mongolia's country fill searched "museum in Dalanzadgad", "in Murun" and "in
 * Erdenet" and got the National Museum (Ulaanbaatar) and two Kharkhorin sights,
 * addresses saying so — Kharkhorin is a declared region with no post yet, so
 * all three were written under the wrong city and held (2026-10-11).
 * Whole-word, case-insensitive; null when the address names the searched region,
 * none of the others, or more than one.
 * @param {string} address
 * @param {string[]} declared  the country's regions (data/countries.json)
 * @param {string} current     the searched region
 */
export function declaredRegionInAddress(address, declared, current, { country = '', settled = new Set() } = {}) {
  // Only a region with NO live post yet may be named here. One that has posts is
  // regionAtBirth's to judge — and run after it, this fallback moved 113 of
  // 2,048 live guides that fit where they were: nearly every Singapore, Hong
  // Kong or Macau address ends in a declared region that is also the country,
  // and provinces and emirates (Antalya, Dubai, Abu Dhabi) contain other
  // declared regions (review, 10-12; 0 with this limit, Kharkhorin still moves).
  const fold = (s) => ` ${String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
  const raw = fold(address);
  const has = (txt, r) => txt.includes(fold(r));
  if (!current) return null;
  // A region's name followed by a street word is a street ("Ulaanbaatar Rd" in
  // another town), not the place's city — drop those before matching. The
  // searched region too: "12 Ulaanbaatar Rd, Erdenet" searched under
  // Ulaanbaatar is in Erdenet (Codex review, 10-15).
  const a = raw.replace(/ [\p{L}\p{N}]+ (?=(?:rd|road|st|street|ave|avenue|blvd|boulevard|ln|lane|gudamj|highway|hwy) )/gu, ' ');
  if (has(a, current)) return null;
  const named = (declared || []).filter((r) => r !== current && r !== country && !settled.has(r) && has(a, r));
  return named.length === 1 ? named[0] : null;
}

/**
 * How far a search candidate sits from the guides already filed under the
 * searched region, when that is further than any day trip the site carries.
 * A template search in a small town with no such venue gets Google's nearest
 * one, however far: "museum in Franz Josef" came back with the Omaka Aviation
 * Heritage Centre in Blenheim (374 km), "museum in Jasper" with the Royal
 * Tyrrell in Drumheller (390 km). regionAtBirth only MOVES a candidate to a
 * region that claims it; with no site region near, the guide was written under
 * the searched one, translated four times, and held by the gate (2026-11-06).
 * The live corpus on that day: the farthest guide from its own region's centre
 * was 206 km (the San Ignacio ruins under Puerto Iguazú, a known long day
 * trip), then 149 km; the default leaves room above that.
 *
 * Under that line a second question: is another city of the site far nearer?
 * "Museum in Charyn" came back with the car museum in Konaev, 183 km from the
 * canyon's guides and 73 km from Almaty's. 183 is under 300, no guide stands
 * within 3 km of it, and its address names a town the site has no page for, so
 * nothing objected: "Retro Museum: Charyn Travel Guide" went live (2026-12-26).
 * Beyond `nearerKm`, with another region (at least `minPeers` guides) at least
 * `nearerRatio` times nearer and the searched one missing from the address, the
 * candidate is dropped. Of the 4,578 live guides that rule names this one only.
 *
 * Catch-all labels (a city over its districts, the country's own name) are
 * not judged. Needs at least one live guide in the region.
 * @returns {number|null} the distance in km, or null when it is not too far
 */
export function farFromRegion(cand, { country, region }, committed, { maxKm = 300, nearerKm = 60, nearerRatio = 2, minPeers = DEFAULTS.minPeers } = {}) {
  if (!country || !region || !hasCoords(cand)) return null;
  const live = committed.filter((p) => p.country === country && !p.draft && p.region);
  if ((catchAllRegions(live).get(country) ?? new Set([country])).has(region)) return null;
  const centre = regionCentre(live.filter((p) => p.region === region));
  if (!centre) return null;
  const km = haversineKm(cand.lat, cand.lng, centre.lat, centre.lng);
  if (km > maxKm) return km;
  // One guide has no middle to measure from: the lone "Shakhrisabz" guide stood in a
  // national park 149 km off, and would have thrown out the town's own palace.
  if (km > nearerKm && centre.n >= 2 && !mentions(cand.address, region)) {
    for (const r of new Set(live.map((p) => p.region))) {
      if (r === region) continue;
      const c = regionCentre(live.filter((p) => p.region === r));
      if (c && c.n >= minPeers && haversineKm(cand.lat, cand.lng, c.lat, c.lng) * nearerRatio <= km) return km;
    }
  }
  return null;
}
