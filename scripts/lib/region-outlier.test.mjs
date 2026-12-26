// region-outlier 회귀 테스트 — 2026-09-02 구역 오배정 24편의 게이트 쪽 절반.
//
//   node --test scripts/lib/region-outlier.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  regionOutlier, findRegionOutliers, haversineKm, regionCentre,
  addressNamesOtherRegion, catchAllRegions, regionParents, mentions,
} from './region-outlier.mjs';

// 침사추이 실제 좌표 — 프롬나드·워터프런트 공원·우주박물관 근처.
const TST = [
  { lat: 22.2935, lng: 114.1720 },
  { lat: 22.2948, lng: 114.1690 },
  { lat: 22.2960, lng: 114.1745 },
  { lat: 22.2985, lng: 114.1770 },
];
const SHEUNG_YIU = { lat: 22.3926, lng: 114.3214 }; // 사이궁 컨트리파크 — 침사추이에서 ~18 km
const K11 = { lat: 22.2955, lng: 114.1735 };        // 침사추이 한복판

test('haversine: 침사추이→사이궁 민속박물관은 18 km 안팎', () => {
  const d = haversineKm(K11.lat, K11.lng, SHEUNG_YIU.lat, SHEUNG_YIU.lng);
  assert.ok(d > 17 && d < 20, `got ${d}`);
});

test('(a) 멀리 떨어진 글은 거리 기준에 걸린다 (far post)', () => {
  const hit = regionOutlier(SHEUNG_YIU, TST);
  assert.ok(hit, 'expected a finding');
  assert.ok(hit.distanceKm > 10, `distance ${hit.distanceKm}`);
  assert.equal(hit.peers, 4);
  assert.ok(hit.spreadKm < 1, `spread ${hit.spreadKm}`);
});

test('(a) 구역 안의 글은 통과한다 (near post passes)', () => {
  assert.equal(regionOutlier(K11, TST), null);
});

test('(a) 좌표 있는 이웃이 3편 미만이면 건너뛴다 (region with < 3 posts is skipped)', () => {
  assert.equal(regionOutlier(SHEUNG_YIU, TST.slice(0, 2)), null);
  // 좌표 없는 이웃은 세지 않는다 — 셋 중 하나가 좌표 없으면 2편 취급.
  assert.equal(regionOutlier(SHEUNG_YIU, [TST[0], TST[1], { lat: undefined }]), null);
  // 정확히 3편이면 검사한다.
  assert.ok(regionOutlier(SHEUNG_YIU, TST.slice(0, 3)));
});

test('(a) 두 문턱을 모두 요구한다: 넓게 퍼진 구역의 12 km 글은 통과', () => {
  // 사이궁 반도처럼 글들이 20 km 에 걸쳐 퍼진 구역: 중앙 퍼짐 ~9 km.
  const wide = [
    { lat: 22.30, lng: 114.25 }, { lat: 22.45, lng: 114.35 },
    { lat: 22.38, lng: 114.20 }, { lat: 22.42, lng: 114.40 },
  ];
  const c = regionCentre(wide);
  assert.ok(c.spreadKm > 5, `spread ${c.spreadKm}`);
  const twelveKmOut = { lat: c.lat + 0.108, lng: c.lng }; // ≈ 12 km north
  assert.equal(regionOutlier(twelveKmOut, wide), null); // > minKm but < 4× spread
});

test('좌표 없는 글은 거리로는 판정하지 않는다', () => {
  assert.equal(regionOutlier({ lat: undefined, lng: undefined }, TST), null);
  assert.equal(regionOutlier({ lat: 'x', lng: 1 }, TST), null);
});

test('(b) 주소의 구역명은 단어 단위·대소문자 무시로 읽는다', () => {
  assert.ok(mentions('10 Salisbury Rd, Tsim Sha Tsui, Kowloon, Hong Kong', 'tsim sha tsui'));
  assert.ok(!mentions('18 Marina Gardens Dr, Singapore', 'Marina Bay'));
  assert.ok(!mentions('Chiayi County, Taiwan', 'Chia')); // 단어 일부는 아니다
  // 거리 이름은 장소가 아니다 — 워싱턴의 국립수목원은 New York Ave 에 있다.
  assert.ok(!mentions('3501 New York Ave NE, Washington, DC 20002', 'New York'));
  assert.ok(mentions('Sai Kung Town, New Territories', 'Sai Kung'));
});

test('(b) 주소가 다른 라이브 구역을 이름 부르면 증거; 자기 구역·제외 목록은 아니다', () => {
  const live = new Set(['Sai Kung', 'Tsim Sha Tsui', 'Hong Kong', 'Lantau Island']);
  const exclude = new Set(['Hong Kong']);
  assert.equal(addressNamesOtherRegion('10 Salisbury Rd, Tsim Sha Tsui, Kowloon, Hong Kong', 'Sai Kung', live, exclude), 'Tsim Sha Tsui');
  // 자기 구역이 주소에 있으면 확인이지 증거가 아니다.
  assert.equal(addressNamesOtherRegion('Sai Kung, New Territories, Hong Kong', 'Sai Kung', live, exclude), null);
  // 포괄 라벨만 있는 주소는 증거가 못 된다 — 모든 홍콩 주소가 "Hong Kong" 을 담는다.
  assert.equal(addressNamesOtherRegion('Cha Liu Au, Hong Kong', 'Jordan', live, exclude), null);
  // 긴 이름 먼저: "Palm Jumeirah" 글의 주소는 "Jumeirah" 로 오독되지 않는다.
  const uae = new Set(['Jumeirah', 'Palm Jumeirah', 'Dubai']);
  assert.equal(addressNamesOtherRegion('Crescent Rd - Palm Jumeirah - Dubai', 'Palm Jumeirah', uae, new Set(['Dubai'])), null);
});

const UAE = [
  { country: 'United Arab Emirates', region: 'Deira', address: 'Al Ras - Deira - Dubai - UAE' },
  { country: 'United Arab Emirates', region: 'Jumeirah', address: 'Jumeirah Rd - Dubai - UAE' },
  { country: 'United Arab Emirates', region: 'Dubai', address: 'Downtown - Dubai - UAE' },
  { country: 'United Arab Emirates', region: 'Sharjah', address: 'Al Majaz - Sharjah - UAE' },
];

test('상위 구역: 어떤 구역 글들의 주소 과반이 부르는 이름은 그 구역의 부모다', () => {
  const tw = [
    { country: 'Taiwan', region: 'Sun Moon Lake', address: 'Yuchi Township, Nantou County, Taiwan' },
    { country: 'Taiwan', region: 'Sun Moon Lake', address: 'Sun Moon Lake, Nantou County, Taiwan' },
    { country: 'Taiwan', region: 'Sun Moon Lake', address: 'Zhongshan Rd, Yuchi Township, Taiwan' },
    { country: 'Taiwan', region: 'Nantou', address: 'Nantou City, Taiwan' },
    // 셋 중 하나만 부르는 건 부모가 아니다 — 잘못 태그된 글 하나가 만드는 흔적이 딱 그렇다.
    { country: 'Taiwan', region: 'Alishan', address: 'Alishan Township, Chiayi County' },
    { country: 'Taiwan', region: 'Alishan', address: 'Alishan Forest Recreation Area' },
    { country: 'Taiwan', region: 'Alishan', address: 'Fenqihu, Alishan' },
    { country: 'Taiwan', region: 'Chiayi', address: 'Chiayi City' },
  ];
  const p = regionParents(tw).get('Taiwan');
  assert.deepEqual([...p.get('Sun Moon Lake')], ['Nantou']);
  assert.deepEqual([...p.get('Alishan')], []);
});

test('포괄 라벨: 나라 이름 + 두 구역 이상의 부모', () => {
  const names = catchAllRegions(UAE).get('United Arab Emirates');
  assert.ok(names.has('Dubai'), 'Dubai 는 Deira·Jumeirah 의 부모');
  assert.ok(names.has('United Arab Emirates'));
  assert.ok(!names.has('Sharjah'));
  assert.ok(!names.has('Deira'));
});

const HK = (file, extra) => ({ file, country: 'Hong Kong', region: 'Tsim Sha Tsui', draft: false, inScope: false, address: '', ...extra });

test('전체 말뭉치: 주소 하나만으로 잡는다 — 피어·거리 불문 (원래 부류 그대로)', () => {
  const posts = [
    // 사이궁 구역이 라이브로 존재해야 주소 증거가 성립한다. 피어는 1편뿐.
    HK('sk-1.md', { region: 'Sai Kung', lat: 22.38, lng: 114.27, address: 'Sai Kung, New Territories, Hong Kong' }),
    HK('li-1.md', { region: 'Lantau Island', lat: 22.25, lng: 113.90, address: 'Tai O, Lantau Island, Hong Kong' }),
    // 실제 사례(수리 전): region 은 Lantau Island, 주소는 사이궁 → 잡힌다.
    HK('lantau-island-sheung-yiu-folk-museum.md', { region: 'Lantau Island', ...SHEUNG_YIU, address: 'Sai Kung, New Territories, Hong Kong' }),
    // 주소가 자기 구역도 함께 부르면 확인이다 → 통과.
    HK('li-2.md', { region: 'Lantau Island', lat: 22.26, lng: 113.91, address: 'Ngong Ping, Lantau Island (via Sai Kung ferry), Hong Kong' }),
    // 주소가 아무 구역도 안 부르면 증거 없음 → 통과.
    HK('anon.md', { region: 'Lantau Island', ...SHEUNG_YIU, address: 'Somewhere, Hong Kong' }),
  ];
  const hits = findRegionOutliers(posts);
  assert.deepEqual(hits.map((h) => h.post.file), ['lantau-island-sheung-yiu-folk-museum.md']);
  assert.deepEqual(hits[0].evidence, { kind: 'address', region: 'Sai Kung' });
  assert.equal(hits[0].peers, 3); // 거리 정보는 붙지만 판정에 쓰이지 않았다
});

test('전체 말뭉치: 부모·자식 구역의 이름은 증거가 아니다 — 멀리 떨어졌을 때만(1b)', () => {
  const TW = (file, extra) => ({ file, country: 'Taiwan', draft: false, inScope: false, ...extra });
  const posts = [
    TW('sml-1.md', { region: 'Sun Moon Lake', lat: 23.857, lng: 120.915, address: 'Yuchi Township, Nantou County, Taiwan' }),
    TW('sml-2.md', { region: 'Sun Moon Lake', lat: 23.860, lng: 120.910, address: 'Sun Moon Lake, Nantou County, Taiwan' }),
    TW('sml-3.md', { region: 'Sun Moon Lake', lat: 23.850, lng: 120.920, address: 'Yuchi Township, Nantou County, Taiwan' }),
    TW('nt-1.md', { region: 'Nantou', lat: 23.91, lng: 120.68, address: 'Nantou City, Nantou County, Taiwan' }),
    // 호수 옆 글: 주소가 Nantou 를 부르지만 Nantou 는 Sun Moon Lake 의 부모 → 통과.
    TW('sml-pagoda.md', { region: 'Sun Moon Lake', lat: 23.845, lng: 120.925, address: 'Ci En Pagoda, Yuchi Township, Nantou County, Taiwan' }),
    // 같은 부모 이름이라도 호수에서 40 km 떨어졌으면 잡는다 (Chiayi PAC / Alishan 사례).
    TW('sml-far.md', { region: 'Sun Moon Lake', lat: 24.15, lng: 120.68, address: 'Some Hall, Nantou County, Taiwan' }),
  ];
  const hits = findRegionOutliers(posts);
  assert.deepEqual(hits.map((h) => h.post.file), ['sml-far.md']);
  assert.equal(hits[0].evidence.region, 'Nantou');
});

test('전체 말뭉치: 넓은 구역의 테두리 안이면 다른 구역명이 있어도 통과 (Provence / Avignon)', () => {
  const FR = (file, extra) => ({ file, country: 'France', draft: false, inScope: false, ...extra });
  const posts = [
    FR('p-1.md', { region: 'Provence', lat: 43.53, lng: 5.45, address: 'Aix-en-Provence, France' }),
    FR('p-2.md', { region: 'Provence', lat: 43.83, lng: 4.36, address: 'Nîmes, France' }),
    FR('p-3.md', { region: 'Provence', lat: 43.68, lng: 4.63, address: 'Arles, France' }),
    FR('p-4.md', { region: 'Provence', lat: 43.29, lng: 5.37, address: 'Marseille, France' }),
    FR('a-1.md', { region: 'Avignon', lat: 43.95, lng: 4.81, address: '84000 Avignon, France' }),
    FR('provence-palais-des-papes.md', { region: 'Provence', lat: 43.951, lng: 4.807, address: 'Place du Palais, 84000 Avignon, France' }),
  ];
  assert.deepEqual(findRegionOutliers(posts), []);
});

test('전체 말뭉치: 다른 구역 무리 한가운데 앉은 글은 주소가 말이 없어도 잡는다', () => {
  const SG = (file, extra) => ({ file, country: 'Singapore', draft: false, inScope: false, address: '', ...extra });
  const posts = [
    SG('cq-1.md', { region: 'Clarke Quay', lat: 1.2906, lng: 103.8465 }),
    SG('cq-2.md', { region: 'Clarke Quay', lat: 1.2910, lng: 103.8470 }),
    SG('cq-3.md', { region: 'Clarke Quay', lat: 1.2900, lng: 103.8460 }),
    SG('mb-1.md', { region: 'Marina Bay', lat: 1.2816, lng: 103.8636 }),
    SG('mb-2.md', { region: 'Marina Bay', lat: 1.2850, lng: 103.8607 }),
    SG('mb-3.md', { region: 'Marina Bay', lat: 1.2833, lng: 103.8590 }),
    // ArtScience Museum: region Clarke Quay, 좌표는 Marina Bay 글들 옆(1.6 km / 0.5 km).
    SG('clarke-quay-artscience-museum.md', { region: 'Clarke Quay', lat: 1.2863, lng: 103.8593, address: '6 Bayfront Ave, Singapore 018974' }),
  ];
  const hits = findRegionOutliers(posts);
  assert.deepEqual(hits.map((h) => h.post.file), ['clarke-quay-artscience-museum.md']);
  assert.equal(hits[0].evidence.kind, 'cluster');
  assert.equal(hits[0].evidence.region, 'Marina Bay');
});

test('전체 말뭉치: 주소가 자기 구역을 직접 말하면 좌표 무리만으로 잡지 않는다 (홍콩고궁문화박물관)', () => {
  const HKP = (file, extra) => ({ file, country: 'Hong Kong', draft: false, inScope: false, ...extra });
  const posts = [
    HKP('t-1.md', { region: 'Tsim Sha Tsui', lat: 22.2940, lng: 114.1720, address: 'Tsim Sha Tsui, Kowloon, Hong Kong' }),
    HKP('t-2.md', { region: 'Tsim Sha Tsui', lat: 22.2935, lng: 114.1735, address: 'Tsim Sha Tsui, Kowloon, Hong Kong' }),
    HKP('t-3.md', { region: 'Tsim Sha Tsui', lat: 22.2945, lng: 114.1710, address: 'Tsim Sha Tsui, Kowloon, Hong Kong' }),
    HKP('j-1.md', { region: 'Jordan', lat: 22.3050, lng: 114.1710, address: 'Jordan, Kowloon, Hong Kong' }),
    HKP('j-2.md', { region: 'Jordan', lat: 22.3060, lng: 114.1705, address: 'Jordan, Kowloon, Hong Kong' }),
    HKP('j-3.md', { region: 'Jordan', lat: 22.3045, lng: 114.1720, address: 'Jordan, Kowloon, Hong Kong' }),
    // 구글 주소가 Tsim Sha Tsui 를 직접 말한다 — 좌표는 매립지라 Jordan 무리에 더 가깝다.
    HKP('tsim-sha-tsui-hong-kong-palace-museum.md', { region: 'Tsim Sha Tsui', lat: 22.3018, lng: 114.1560, address: '8 Museum Drive West Kowloon, Tsim Sha Tsui, Kowloon, Hong Kong' }),
  ];
  assert.deepEqual(findRegionOutliers(posts), []);

  // 거꾸로: 같은 좌표라도 주소가 자기 구역을 말하지 않으면 그대로 잡힌다.
  const mis = posts.slice(0, 6).concat([HKP('tsim-sha-tsui-mystery.md', { region: 'Tsim Sha Tsui', lat: 22.3018, lng: 114.1560, address: '1 Some Street, Kowloon, Hong Kong' })]);
  assert.deepEqual(findRegionOutliers(mis).map((h) => h.post.file), ['tsim-sha-tsui-mystery.md']);
});
test('전체 말뭉치: 자기 region 이 포괄 라벨이면 판정하지 않는다 (디즈니랜드/Hong Kong)', () => {
  const posts = [
    ...TST.map((p, i) => HK(`tst-${i}.md`, { ...p, address: `Tsim Sha Tsui, Kowloon, Hong Kong` })),
    HK('sk-1.md', { region: 'Sai Kung', lat: 22.38, lng: 114.27, address: 'Sai Kung, Hong Kong' }),
    HK('hk-1.md', { region: 'Hong Kong', lat: 22.28, lng: 114.16, address: 'Central, Hong Kong' }),
    HK('hk-2.md', { region: 'Hong Kong', lat: 22.29, lng: 114.17, address: 'Wan Chai, Hong Kong' }),
    HK('hk-3.md', { region: 'Hong Kong', lat: 22.28, lng: 114.15, address: 'Sheung Wan, Hong Kong' }),
    HK('hong-kong-hong-kong-disneyland.md', { region: 'Hong Kong', lat: 22.3130, lng: 114.0413, address: 'Lantau Island, Hong Kong' }),
    HK('li-1.md', { region: 'Lantau Island', lat: 22.25, lng: 113.90, address: 'Tai O, Lantau Island, Hong Kong' }),
  ];
  assert.deepEqual(findRegionOutliers(posts), []);
});

test('전체 말뭉치: 드래프트는 이웃으로 세지 않되 검사는 받는다', () => {
  const posts = [
    ...TST.map((p, i) => HK(`tst-${i}.md`, { ...p, address: 'Tsim Sha Tsui, Hong Kong' })),
    HK('sk-1.md', { region: 'Sai Kung', lat: 22.38, lng: 114.27, address: 'Sai Kung, Hong Kong' }),
    HK('live-wrong.md', { ...SHEUNG_YIU, address: 'Sai Kung, New Territories, Hong Kong' }),
    HK('held.md', { ...SHEUNG_YIU, address: 'Sai Kung, New Territories, Hong Kong', draft: true }),
  ];
  const hits = findRegionOutliers(posts);
  assert.deepEqual(hits.map((h) => h.post.file).sort(), ['held.md', 'live-wrong.md']);
  // 드래프트가 이웃으로 셌다면 중앙점이 사이궁 쪽으로 끌려가 거리값이 흐려진다.
  assert.equal(hits.find((h) => h.post.file === 'live-wrong.md').peers, 4);
});

test('배치 뒤집힘 방지: 이번 발행분 n편은 피어가 아니다 — n=1..5 전부 붙든다', () => {
  // 커밋된 글 3편은 (0, 0) 근처, 다른 구역 "Farside" 의 커밋된 무리 3편은 위도 0.2
  // (≈ 22 km) 근처. 새 글 n편은 그 무리 안에 앉아 있고 주소는 아무 구역도 부르지
  // 않는다 — 좌표 경로만 남는 경우.
  const base = (file, extra) => ({ file, country: 'Flatland', draft: false, inScope: false, address: 'Somewhere, Flatland', ...extra });
  const committed = [
    base('c-0.md', { region: 'Near', lat: 0, lng: 0 }),
    base('c-1.md', { region: 'Near', lat: 0.01, lng: 0 }),
    base('c-2.md', { region: 'Near', lat: -0.01, lng: 0 }),
    base('f-0.md', { region: 'Farside', lat: 0.2, lng: 0.005 }),
    base('f-1.md', { region: 'Farside', lat: 0.205, lng: 0 }),
    base('f-2.md', { region: 'Farside', lat: 0.195, lng: -0.005 }),
  ];
  const fresh = (n, inScope) => Array.from({ length: n }, (_, i) => base(`new-${i}.md`, {
    region: 'Near', lat: 0.2 + i * 0.001, lng: i * 0.001, inScope,
  }));
  for (let n = 1; n <= 5; n++) {
    const hits = findRegionOutliers([...committed, ...fresh(n, true)]).map((h) => h.post.file).sort();
    assert.deepEqual(hits, fresh(n, true).map((p) => p.file).sort(), `n=${n}: expected every new post held, got ${hits}`);
  }
  // 역방향: 새 글을 피어로 세면(inScope 없이) n=4 부터 중앙점이 새 무리로
  // 넘어가 전부 통과한다 — 코덱스가 지적한 뒤집힘 그대로.
  assert.equal(findRegionOutliers([...committed, ...fresh(4, false)]).length, 0);
});

test('고정 표본: 09-02 수리 전 24편을 이번 발행분으로 재생하면 14편이 잡힌다', () => {
  // scripts/lib/fixtures/region-outlier-2026-09-02.json — bdec9f80^ 시점, 구역
  // 단위 5개국의 라이브 글 351편(country/region/address/lat/lng). inScope=24편.
  const fx = JSON.parse(readFileSync(new URL('./fixtures/region-outlier-2026-09-02.json', import.meta.url), 'utf8'));
  const posts = fx.posts.map((p) => ({ ...p, draft: false, inScope: !!p.inScope }));
  const hits = findRegionOutliers(posts).filter((h) => h.post.inScope).map((h) => h.post.file.replace(/\.md$/, '')).sort();
  const expected = [
    'alishan-alishan-forest-railway-garage-park',   // 1b: Chiayi 는 Alishan 의 부모지만 40 km
    'alishan-chiayi-performing-arts-center',        // 1b
    'bugis-supertree-grove',                        // cluster: Marina Bay
    'central-avenue-of-stars-hk',                   // address: Tsim Sha Tsui
    'clarke-quay-artscience-museum',                // cluster: Marina Bay
    'fujairah-shees-park',                         // address: Sharjah
    'jordan-hong-kong-heritage-museum',             // address: Sha Tin
    'jordan-victoria-peak-garden',                  // cluster: Central
    'kampong-glam-telok-blangah-hill-park',         // cluster: Sentosa
    'lantau-island-sheung-yiu-folk-museum',         // address: Sai Kung
    'orchard-road-maxwell-food-centre',             // cluster: Chinatown
    'phuket-phi-phi-islands',                       // address: Krabi
    'sai-kung-hong-kong-space-museum',              // address: Tsim Sha Tsui
    'sha-tin-hong-kong-science-museum',             // address: Tsim Sha Tsui
  ];
  // 못 잡는 10편(주소가 어떤 라이브 구역도 안 부르고, 3편 이상 무리 안에 있지도
  // 않다): al-barsha-dubai-gold-souk(Al Ras) · al-barsha-hindu-temple-dubai(Jebel Ali)
  // · saadiyat-island-hudayriyat-island · dempsey-hill-pasar-geylang-serai("Singapore", 피어 1편)
  // · bugis-lee-kong-chian…(Conservatory Dr) · jumeirah-dubai-old-village(Al Hamriya)
  // · east-coast-national-museum-of-singapore(Stamford Rd) · jordan-jordan-valley-park
  // (Cha Liu Au) · jumeirah-zabeel-park(Zabeel) · tiong-bahru-national-gallery-singapore.
  // 얇은 구역에 "무리 근접만으로" 잡는 시도는 라이브 29편을 오탐했다(09-03).
  assert.deepEqual(hits, expected);
  // 같은 표본에서 이미 라이브였던 글은 오탐 후보 — 당시 진짜 오배정만 남아야 한다.
  // Man Mo Temple(Hollywood Rd, Sheung Wan → "Central"), Flower Dome(Marina Bay →
  // "Sentosa"), Graham Street Market(Central → "Sheung Wan")은 진짜 오배정.
  // Monkey Bay 는 표본의 한계: 당시 Koh Phi Phi 커밋 글 2편 중 1편만 주소에
  // Krabi 를 담아 Krabi 가 부모로 학습되지 않았다(현재 트리에선 3편 중 2편 → 부모).
  const live = findRegionOutliers(posts).filter((h) => !h.post.inScope).map((h) => h.post.file.replace(/\.md$/, '')).sort();
  assert.deepEqual(live, ['central-man-mo-temple', 'koh-phi-phi-monkey-bay', 'sentosa-flower-dome', 'sheung-wan-graham-street-market']);
});

// 2026-09-14 발행에서 붙들린 루수이 트레일: 같은 협곡 1.9 km, 주소는 부모 구역(화롄현).
// 부모 이름 주소는 "그 구역이 더 가깝거나, 절대적으로 멀 때"만 증거다.
test('Path 1b: 부모 구역 이름 주소라도 제 구역 가까이 있으면 잡지 않는다 — 타이루거 루수이', () => {
  const taroko = [
    { file: 'a.md', country: 'Taiwan', region: 'Taroko Gorge', lat: 24.1813654, lng: 121.4940627, address: 'Tianxiang Rd, Xiulin Township, Hualien County' },
    { file: 'b.md', country: 'Taiwan', region: 'Taroko Gorge', lat: 24.1939246, lng: 121.4906668, address: 'Xiulin Township, Hualien County, Taiwan 972' },
    { file: 'c.md', country: 'Taiwan', region: 'Taroko Gorge', lat: 24.1794444, lng: 121.4961111, address: 'Fushi Village, Xiulin Township, Hualien County' },
  ];
  const hualien = [
    { file: 'h1.md', country: 'Taiwan', region: 'Hualien', lat: 23.9769, lng: 121.6044, address: 'Hualien City, Hualien County' },
    { file: 'h2.md', country: 'Taiwan', region: 'Hualien', lat: 23.9912, lng: 121.6110, address: 'Hualien City, Hualien County' },
    { file: 'h3.md', country: 'Taiwan', region: 'Hualien', lat: 23.9820, lng: 121.6200, address: 'Hualien City, Hualien County' },
  ];
  const lushui = { file: 'lushui.md', country: 'Taiwan', region: 'Taroko Gorge', lat: 24.1782881, lng: 121.5127721, address: 'Xiulin Township, Hualien County, Taiwan 972', draft: true };
  const hits = findRegionOutliers([...taroko, ...hualien, lushui]);
  assert.equal(hits.find((h) => h.post.file === 'lushui.md'), undefined);
});

test('Path 1b: 부모 구역에 더 가깝거나 10 km 넘게 떨어졌으면 여전히 잡는다', () => {
  const alishan = [
    { file: 'a1.md', country: 'Taiwan', region: 'Alishan', lat: 23.5100, lng: 120.8050, address: 'Alishan Township, Chiayi County' },
    { file: 'a2.md', country: 'Taiwan', region: 'Alishan', lat: 23.5120, lng: 120.8030, address: 'Alishan Township, Chiayi County' },
    { file: 'a3.md', country: 'Taiwan', region: 'Alishan', lat: 23.5090, lng: 120.8070, address: 'Alishan Township, Chiayi County' },
  ];
  const chiayi = [
    { file: 'c1.md', country: 'Taiwan', region: 'Chiayi', lat: 23.4800, lng: 120.4490, address: 'East District, Chiayi City' },
    { file: 'c2.md', country: 'Taiwan', region: 'Chiayi', lat: 23.4790, lng: 120.4410, address: 'West District, Chiayi City' },
    { file: 'c3.md', country: 'Taiwan', region: 'Chiayi', lat: 23.4830, lng: 120.4530, address: 'East District, Chiayi City' },
  ];
  // Minxiong, ~37 km from Alishan and ~14 km from the Chiayi cluster.
  const arts = { file: 'arts.md', country: 'Taiwan', region: 'Alishan', lat: 23.5570, lng: 120.4280, address: 'Minxiong Township, Chiayi County', draft: true };
  const hits = findRegionOutliers([...alishan, ...chiayi, arts]);
  assert.ok(hits.find((h) => h.post.file === 'arts.md'), 'a guide 37 km out whose address names Chiayi must still be held');
});

// 2026-10-08: a new country's thin regions were judged by nobody. Real Macau
// coordinates — two Hac Sa guides on the beach, peninsula sights 9 km north.
test('Path 3: 피어 1~2편인 구역에서 아주 멀고 다른 구역 글 곁이면 잡는다 (마카오 10-07)', () => {
  const hacSa = [
    { file: 'beach.md', country: 'Macau', region: 'Hac Sa', lat: 22.1217, lng: 113.5713, address: 'Hac Sa Beach, Macao' },
    { file: 'park.md', country: 'Macau', region: 'Hac Sa', lat: 22.1179, lng: 113.5690, address: 'Estr. Nova de Hac Sa, Macao' },
  ];
  const peninsula = [
    { file: 'loukau.md', country: 'Macau', region: 'Macau Peninsula', lat: 22.1942, lng: 113.5412, address: '7 Tv. da Se, Macao' },
    { file: 'senado.md', country: 'Macau', region: 'Macau Peninsula', lat: 22.1935, lng: 113.5398, address: '11 Largo do Senado, Macao' },
  ];
  const museum = { file: 'museum.md', country: 'Macau', region: 'Hac Sa', lat: 22.1972, lng: 113.5422, address: '112 Praceta do Museu de Macau, Macao', inScope: true };
  const trail = { file: 'trail.md', country: 'Macau', region: 'Hac Sa', lat: 22.1158, lng: 113.5736, address: '4H8F+8C7, Macao', inScope: true };
  const hits = findRegionOutliers([...hacSa, ...peninsula, museum, trail]);
  const m = hits.find((h) => h.post.file === 'museum.md');
  assert.ok(m, 'a peninsula museum filed under Hac Sa must be held');
  assert.equal(m.evidence.region, 'Macau Peninsula');
  assert.equal(hits.find((h) => h.post.file === 'trail.md'), undefined, 'the real Hac Sa trail passes');
});

test('Path 3 역방향: 넓게 퍼진 두 편짜리 구역(캄폿)의 먼 글은 넘긴다', () => {
  const kampot = [
    { file: 'k1.md', country: 'Cambodia', region: 'Kampot', lat: 10.6100, lng: 104.1800, address: 'Kampot, Cambodia' },
    { file: 'k2.md', country: 'Cambodia', region: 'Kampot', lat: 10.7200, lng: 104.2800, address: 'Kampot, Cambodia' },
  ];
  const kep = [
    { file: 'p1.md', country: 'Cambodia', region: 'Kep', lat: 10.6588, lng: 104.0513, address: 'Phumi Pôpôk Vil, Cambodia' },
    { file: 'p2.md', country: 'Cambodia', region: 'Kep', lat: 10.6299, lng: 104.0174, address: 'Cambodia' },
  ];
  const bokor = { file: 'bokor.md', country: 'Cambodia', region: 'Kampot', lat: 10.6221, lng: 104.0266, address: 'Phumi Pôpôk Vil, Cambodia' };
  assert.equal(findRegionOutliers([...kampot, ...kep, bokor]).find((h) => h.post.file === 'bokor.md'), undefined);
  // 촘촘한 도시의 근접(0.5 km)은 여전히 판정하지 않는다.
  const bugis = [{ file: 'b1.md', country: 'Singapore', region: 'Bugis', lat: 1.3000, lng: 103.8550, address: 'Singapore' }];
  const glam = [
    { file: 'g1.md', country: 'Singapore', region: 'Kampong Glam', lat: 1.3020, lng: 103.8590, address: 'Singapore' },
    { file: 'g2.md', country: 'Singapore', region: 'Kampong Glam', lat: 1.3025, lng: 103.8600, address: 'Singapore' },
  ];
  const near = { file: 'near.md', country: 'Singapore', region: 'Bugis', lat: 1.3015, lng: 103.8585, address: 'Singapore', inScope: true };
  assert.equal(findRegionOutliers([...bugis, ...glam, near]).length, 0);
});

test('regionAtBirth: 검색 구역과 다른 곳의 후보는 증거가 가리키는 구역으로 태어난다', async () => {
  const { regionAtBirth } = await import('./region-outlier.mjs');
  const committed = [
    { file: 'beach.md', country: 'Macau', region: 'Hac Sa', lat: 22.1217, lng: 113.5713, address: 'Hac Sa Beach, Macao', draft: false },
    { file: 'park.md', country: 'Macau', region: 'Hac Sa', lat: 22.1179, lng: 113.5690, address: 'Estr. Nova de Hac Sa, Macao', draft: false },
    { file: 'loukau.md', country: 'Macau', region: 'Macau Peninsula', lat: 22.1942, lng: 113.5412, address: '7 Tv. da Se, Macao', draft: false },
    { file: 'senado.md', country: 'Macau', region: 'Macau Peninsula', lat: 22.1935, lng: 113.5398, address: '11 Largo do Senado, Macao', draft: false },
    { file: 'far.md', country: 'Hong Kong', region: 'Central', lat: 22.28, lng: 114.16, address: 'Central', draft: false },
  ];
  const museum = { lat: 22.1972, lng: 113.5422, address: '112 Praceta do Museu de Macau, Macao' };
  assert.equal(regionAtBirth(museum, { country: 'Macau', region: 'Hac Sa' }, committed), 'Macau Peninsula');
  const trail = { lat: 22.1158, lng: 113.5736, address: '4H8F+8C7, Macao' };
  assert.equal(regionAtBirth(trail, { country: 'Macau', region: 'Hac Sa' }, committed), null);
  // 주소가 다른 구역을 부르면 피어 없이도 옮긴다.
  assert.equal(regionAtBirth({ lat: 22.12, lng: 113.57, address: '1918 Estr. de Hac Sa, Macao' }, { country: 'Macau', region: 'Coloane Village' }, committed), 'Hac Sa');
  // 좌표 없는 후보·나라 없는 대상은 건드리지 않는다.
  assert.equal(regionAtBirth({ address: 'Macao' }, { country: 'Macau', region: 'Hac Sa' }, committed), null);
  assert.equal(regionAtBirth(museum, { region: 'Hac Sa' }, committed), null);
});

test('regionExcuse: 자기 구역에 대한 지어낸 해명을 잡고, 정직한 대도시권 설명은 넘긴다 (10-08)', async () => {
  const { regionExcuse } = await import('./region-outlier.mjs');
  for (const [text, region, name] of [
    ['The Macao Museum, often listed under Hac Sa, actually sits inside Mount Fortress.', 'Hac Sa'],
    ['Old Hong Kong is often listed under Kennedy Town, but it is a themed zone inside Ocean Park.', 'Kennedy Town'],
    ["Lai Chi Kok is technically its own neighbourhood but it's usually filed under greater Mong Kok on maps.", 'Mong Kok'],
    ['El Castillo is not in Playa del Carmen. It stands at Chichén Itzá.', 'Playa del Carmen', 'El Castillo'],
    ['About that "Hac Sa" label: the museum is on the peninsula.', 'Hac Sa'],
  ]) assert.ok(regionExcuse(text, region, name), text);
  for (const [text, region] of [
    ['The temple sits in Bellevue, not in Seattle proper, so plan your drive.', 'Seattle'],
    ['Exit at Xujing East, which you may see listed under its old name.', 'Shanghai'],
    ['The "trendy" tag fits: considered interiors.', 'Sharjah'],
    ['Hac Sa Beach is the black-sand beach of Coloane.', 'Hac Sa'],
    ['It is not in Seoulsan, a different place.', 'Seoul'],
  ]) assert.equal(regionExcuse(text, region), null, text);
});

test('Path 0: 본문이 스스로 구역을 부정하면 피어·좌표 없이도 잡는다', () => {
  const p = { file: 'x.md', country: 'Macau', region: 'Hac Sa', address: 'Macao', inScope: true,
    prose: 'The Macao Museum, often listed under Hac Sa, actually sits inside Mount Fortress.' };
  const hits = findRegionOutliers([p]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].evidence.kind, 'prose');
});

test('regionExcuse 역방향 (코덱스 10-08 재현 4건)', async () => {
  const { regionExcuse } = await import('./region-outlier.mjs');
  assert.equal(regionExcuse('Hac Sa Beach is correctly listed under Hac Sa in the visitor index.', 'Hac Sa'), null);
  assert.equal(regionExcuse('This cafe is in Seattle. The airport is not in Seattle.', 'Seattle', 'Elm Coffee'), null);
  assert.equal(regionExcuse('The cafe is in York, not in York Road.', 'York', 'Bettys'), null);
  assert.ok(regionExcuse('Shilin Residence Park is in Taipei, not New Taipei.', 'New Taipei', 'Shilin Residence Park'));
});

test('Path 3 역방향: 자기 구역 글이 1편뿐이면 퍼짐을 못 재니 판정하지 않는다 (코덱스 10-08)', () => {
  const posts = [
    { file: 'k1.md', country: 'Cambodia', region: 'Kampot', lat: 10.61, lng: 104.18, address: 'Kampot, Cambodia' },
    { file: 'p1.md', country: 'Cambodia', region: 'Kep', lat: 10.6588, lng: 104.0513, address: 'Phumi Pôpôk Vil, Cambodia' },
    { file: 'p2.md', country: 'Cambodia', region: 'Kep', lat: 10.6299, lng: 104.0174, address: 'Cambodia' },
    { file: 'bokor.md', country: 'Cambodia', region: 'Kampot', lat: 10.6221, lng: 104.0266, address: 'Phumi Pôpôk Vil, Cambodia' },
  ];
  assert.deepEqual(findRegionOutliers(posts).map((h) => h.post.file), []);
});

test('declaredRegionInAddress: a declared region the address names wins over the searched one (Mongolia, 10-11)', async () => {
  const { declaredRegionInAddress } = await import('./region-outlier.mjs');
  const mn = ['Ulaanbaatar', 'Kharkhorin', 'Murun', 'Erdenet', 'Dalanzadgad'];
  assert.equal(declaredRegionInAddress('6R2R+F9Q, Kharkhorin, Ovorkhangai, Mongolia', mn, 'Erdenet'), 'Kharkhorin');
  assert.equal(declaredRegionInAddress('Travel St 1, CHD - 4 khoroo, Ulaanbaatar 15160, Mongolia', mn, 'Dalanzadgad'), 'Ulaanbaatar');
  // the searched region is in the address too, or nothing / two are named: keep it
  assert.equal(declaredRegionInAddress('Main St, Murun, Khovsgol, Mongolia', mn, 'Murun'), null);
  assert.equal(declaredRegionInAddress('Harhorin, Ovorkhangai, Mongolia', mn, 'Murun'), null);
  // the street is named after one region, the town is another: the town counts
  assert.equal(declaredRegionInAddress('Ulaanbaatar Rd, Erdenet, Mongolia', mn, 'Dalanzadgad'), 'Erdenet');
  assert.equal(declaredRegionInAddress('Kharkhorin, Erdenet, Mongolia', mn, 'Dalanzadgad'), null); // two towns named
  // a street named after a region is not that region
  assert.equal(declaredRegionInAddress('12 Ulaanbaatar Rd, Sainshand, Mongolia', mn, 'Dalanzadgad'), null);
  // a region that already has live posts is regionAtBirth's to judge; the country-named region never moves a guide
  assert.equal(declaredRegionInAddress('6R2R+F9Q, Kharkhorin, Mongolia', mn, 'Erdenet', { settled: new Set(['Kharkhorin']) }), null);
  assert.equal(declaredRegionInAddress('18 Marina Gardens Dr, Singapore 018953', ['Singapore', 'Marina Bay'], 'Marina Bay', { country: 'Singapore' }), null);
  // diacritics fold, and the searched region is not mistaken for a street
  assert.equal(declaredRegionInAddress('Andifli, 07580 Kaş/Antalya, Türkiye', ['Kas', 'Antalya'], 'Kas'), null);
  assert.equal(declaredRegionInAddress('391 Orchard Road, Singapore 238872', ['Singapore', 'Orchard Road'], 'Orchard Road', { country: 'Singapore' }), null);
  // whole words only
  assert.equal(declaredRegionInAddress('Murunbayar St, Dalanzadgad', ['Murun', 'Dalanzadgad'], 'Ulaanbaatar'), 'Dalanzadgad');
});

test('declaredRegionInAddress: a street named after the searched region does not keep it there (Codex, 10-15)', async () => {
  const { declaredRegionInAddress } = await import('./region-outlier.mjs');
  const declared = ['Ulaanbaatar', 'Erdenet', 'Murun'];
  assert.equal(declaredRegionInAddress('12 Ulaanbaatar Rd, Erdenet, Mongolia', declared, 'Ulaanbaatar', { country: 'Mongolia' }), 'Erdenet');
  assert.equal(declaredRegionInAddress('Peace Ave, Ulaanbaatar, Mongolia', declared, 'Ulaanbaatar', { country: 'Mongolia' }), null);
});

// 2026-12-25: 「Taipei」 is inside the name 「New Taipei」. The check read every
// "New Taipei City" address as naming Taipei, learned Taipei as the parent of Jiufen
// and Pingxi, and so never used it as evidence: four sights in Taipei City were live
// under New Taipei, the last one published on 12-10.
const TAIWAN = [
  ...[[25.034, 121.5645], [25.0478, 121.517], [25.0421, 121.5077]].map(([lat, lng], i) => ({ file: `taipei-${i}.md`, country: 'Taiwan', region: 'Taipei', lat, lng, address: `No. ${i}, Zhongzheng District, Taipei City, Taiwan 100` })),
  ...[[25.1099, 121.8452], [25.1095, 121.8441]].map(([lat, lng], i) => ({ file: `jiufen-${i}.md`, country: 'Taiwan', region: 'Jiufen', lat, lng, address: `Jishan St, Ruifang District, New Taipei City, Taiwan 224` })),
  ...[[25.0251, 121.7382], [25.0258, 121.7391]].map(([lat, lng], i) => ({ file: `pingxi-${i}.md`, country: 'Taiwan', region: 'Pingxi', lat, lng, address: `Pingxi District, New Taipei City, Taiwan 226` })),
  { file: 'new-taipei-0.md', country: 'Taiwan', region: 'New Taipei', lat: 25.0126, lng: 121.4637, address: 'Banqiao District, New Taipei City, Taiwan 220' },
];

test('"New Taipei City" does not name Taipei: neither parent, nor catch-all, nor confirmation', async () => {
  const { withoutLongerNames } = await import('./region-outlier.mjs');
  const live = ['Taipei', 'New Taipei', 'Jiufen'];
  assert.equal(mentions(withoutLongerNames('Ruifang District, New Taipei City', 'Taipei', live), 'Taipei'), false);
  assert.equal(mentions(withoutLongerNames('Xinyi District, Taipei City', 'Taipei', live), 'Taipei'), true);
  assert.equal(mentions(withoutLongerNames('Ruifang District, New Taipei City', 'New Taipei', live), 'New Taipei'), true);
  const parents = regionParents(TAIWAN).get('Taiwan');
  assert.deepEqual([...parents.get('Jiufen')], ['New Taipei']);
  assert.equal(catchAllRegions(TAIWAN).get('Taiwan').has('Taipei'), false);
  assert.equal(addressNamesOtherRegion('Banqiao District, New Taipei City', 'Taipei', live), 'New Taipei');
});

test('a sight in Taipei City searched for under New Taipei is born under Taipei, and a real New Taipei one stays', async () => {
  const { regionAtBirth } = await import('./region-outlier.mjs');
  const at = (address, lat, lng, region) => regionAtBirth({ address, lat, lng }, { country: 'Taiwan', region }, TAIWAN);
  assert.equal(at('Xinyi Expy, Xinyi District, Taipei City, Taiwan 110', 25.0288, 121.5728, 'New Taipei'), 'Taipei');
  assert.equal(at('Datong District, Taipei City, Taiwan 103', 25.0731, 121.5155, 'New Taipei'), 'Taipei');
  assert.equal(at('Zhongshan Rd, Banqiao District, New Taipei City, Taiwan 220', 25.0143, 121.4672, 'New Taipei'), null);
  assert.equal(at('Jishan St, Ruifang District, New Taipei City, Taiwan 224', 25.1099, 121.8452, 'New Taipei'), null, 'its own district');
  assert.equal(at('Jishan St, Ruifang District, New Taipei City, Taiwan 224', 25.1099, 121.8452, 'Jiufen'), null);
});

test('a city label still holds its own districts, whatever the address calls them', () => {
  const uae = [
    ...[0, 1].map((i) => ({ file: `deira-${i}.md`, country: 'United Arab Emirates', region: 'Deira', lat: 25.27, lng: 55.31, address: 'Al Ras, Deira - Dubai - United Arab Emirates' })),
    ...[0, 1].map((i) => ({ file: `jumeirah-${i}.md`, country: 'United Arab Emirates', region: 'Jumeirah', lat: 25.2, lng: 55.24, address: 'Jumeirah St - Dubai - United Arab Emirates' })),
    { file: 'dubai-0.md', country: 'United Arab Emirates', region: 'Dubai', lat: 25.2697, lng: 55.2963, address: 'Al Ras, Deira - Dubai - United Arab Emirates' },
    { file: 'dubai-1.md', country: 'United Arab Emirates', region: 'Dubai', lat: 25.2699, lng: 55.2961, address: 'Old Souk, Deira, United Arab Emirates' },
  ];
  assert.deepEqual(findRegionOutliers(uae), []);
});

// 2026-12-26: "museum in Charyn" 을 찾으니 코나예프의 자동차 박물관이 왔다. 협곡 글들에서 183 km,
// 알마티 글들에서 73 km. 300 km 안이고, 3 km 안에 다른 글도 없고, 주소의 도시는 우리에게 없는 곳이라
// 아무도 말리지 않아 「Retro Museum: Charyn Travel Guide」 가 라이브였다.
const KZ = [
  { file: 'charyn-0.md', country: 'Kazakhstan', region: 'Charyn', lat: 43.3515, lng: 79.0803, address: 'Charyn Canyon, Kazakhstan' },
  { file: 'charyn-1.md', country: 'Kazakhstan', region: 'Charyn', lat: 43.5369, lng: 79.4637, address: 'GFP7+QF9, Chundzha, Kazakhstan' },
  ...[[43.2389, 76.9549], [43.2567, 76.9286], [43.2282, 76.9441], [43.2331, 76.9763]].map(([lat, lng], i) => ({ file: `almaty-${i}.md`, country: 'Kazakhstan', region: 'Almaty', lat, lng, address: `Dostyk Ave ${i}, Almaty, Kazakhstan` })),
  { file: 'saty-0.md', country: 'Kazakhstan', region: 'Saty', lat: 42.9846, lng: 78.4656, address: 'Saty, Kazakhstan' },
];

test('farFromRegion: 다른 도시가 두 배 넘게 가까우면 300 km 안이라도 쓰지 않는다 (샤린/코나예프 12-26)', async () => {
  const { farFromRegion } = await import('./region-outlier.mjs');
  const at = (region, lat, lng, address = '') => farFromRegion({ lat, lng, address }, { country: 'Kazakhstan', region }, KZ);
  const km = at('Charyn', 43.88175, 77.0625, 'Industrialnaya St 16/5, Konaev, Kazakhstan');
  assert.ok(km > 150 && km < 200, `코나예프 박물관은 걸린다 (${km})`);
  // 같은 박물관을 알마티 근교로 쓰는 것은 괜찮다
  assert.equal(at('Almaty', 43.88175, 77.0625, 'Industrialnaya St 16/5, Konaev, Kazakhstan'), null);
});

test('farFromRegion 역방향: 당일치기 거리, 자기 도시를 말하는 주소, 글이 한 편뿐인 도시는 막지 않는다', async () => {
  const { farFromRegion } = await import('./region-outlier.mjs');
  const at = (region, lat, lng, address = '', posts = KZ) => farFromRegion({ lat, lng, address }, { country: 'Kazakhstan', region }, posts);
  assert.equal(at('Charyn', 43.5, 79.2), null, '협곡 근처');
  assert.equal(at('Charyn', 43.6, 77.9, 'Road to Charyn, Kazakhstan'), null, '주소가 그 도시를 부른다');
  assert.equal(at('Saty', 43.3515, 79.0803), null, '글 한 편으로는 가운데를 재지 못한다');
  // 가까운 쪽 도시의 글이 두 편뿐이면 그 도시도 기준이 못 된다
  assert.equal(at('Charyn', 43.88175, 77.0625, '', KZ.filter((p) => !/almaty-[23]/.test(p.file))), null);
  // 300 km 규칙은 그대로
  assert.ok(at('Almaty', 51.12, 71.43) > 900);
});
