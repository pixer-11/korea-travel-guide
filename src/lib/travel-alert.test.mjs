import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALERT_LEVELS, travelAlertFor, travelAlertTag, travelAlertText, warnedCountries } from './travel-alert.mjs';

const data = { alerts: { 'United Arab Emirates': { level: 'all-but-essential', asOf: '2027-01-02', source: 'https://www.gov.uk/foreign-travel-advice/united-arab-emirates' } } };

test('only the listed place gets the line', () => {
  assert.ok(travelAlertFor(data, 'United Arab Emirates'));
  for (const c of ['Egypt', '', null, undefined]) assert.equal(travelAlertFor(data, c), null);
  assert.equal(travelAlertFor({ alerts: { Egypt: { level: 'parts' } } }, 'Egypt'), null);
  assert.deepEqual([...warnedCountries(data)], ['United Arab Emirates']);
  assert.equal(warnedCountries({}).size, 0);
});

test('all five languages say who warns, since when, and to look at home too', () => {
  for (const level of ALERT_LEVELS) for (const lang of ['en', 'ko', 'ja', 'es', 'zh']) {
    const x = travelAlertText({ level, place: 'PLACE', date: 'DATE', lang });
    assert.ok(x.label.endsWith('PLACE'), `${lang} label: ${x.label}`);
    assert.ok(x.body.includes('DATE') && !/[{}]|undefined/.test(x.label + x.body + x.link), `${lang} ${level}: ${x.body}`);
    assert.match(x.body, /UK|영국|英国|británico/);
    // The same words stand alone in a list that already names the place.
    assert.ok(travelAlertTag(lang).length > 3 && x.label.startsWith(travelAlertTag(lang)) && !/PLACE|[:：{}]/.test(travelAlertTag(lang)), travelAlertTag(lang));
    // Hong Kong, Macau and Taiwan can carry this line: it never says "country".
    assert.doesNotMatch(x.label + x.body, /\bcountry\b|나라 전체|이 나라|この国|país|该国|这个国家/);
  }
});

test('the list in the repository is readable: known levels, real dates, gov.uk sources', () => {
  const live = JSON.parse(readFileSync('data/travel-alerts.json', 'utf8'));
  const names = new Set(JSON.parse(readFileSync('data/countries.json', 'utf8')).countries.map((c) => c.name));
  for (const [name, a] of Object.entries(live.alerts)) {
    assert.ok(names.has(name), name);
    assert.ok(ALERT_LEVELS.includes(a.level), a.level);
    assert.match(a.asOf, /^\d{4}-\d\d-\d\d$/);
    assert.match(a.source, /^https:\/\/www\.gov\.uk\/foreign-travel-advice\//);
  }
});
