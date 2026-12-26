// Opening hours are said the way they usually are.
//
// "At the moment it opens 9am–5pm every day of the week." The writer was told
// that the hours it gets are "the schedule for THIS WEEK" and that one week is
// no year-round fact, and it said so out loud: on 2026-12-25 519 of 4,574 live
// guides carried 1,230 such sentences, up to five in one guide. A guide is read for
// years. The word tells nobody anything (the hours box beside the text is
// refreshed on its own), and a page full of it reads as if a machine had typed it.
//
// Only the word goes, and only from a sentence that gives hours. No model, no
// new wording: "It currently opens at 9am" is "It opens at 9am". The four
// translations say it just as often (「現在の営業時間は」, 「目前每天」, 「현재는 매일」,
// "Actualmente abre") and are cleaned by the same rule (2026-12-26).
import { splitSentences } from './invented-outcomes.mjs';

const NOW = '(?:currently|at the moment|right now|at present)';
const TIME = '\\b\\d{1,2}(?:[:.]\\d\\d)?\\s?[ap]\\.?m\\b\\.?|\\b\\d{1,2}:\\d\\d\\b|\\b(?:noon|midnight)\\b';
const DAYS = '\\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b|\\bweek(?:day|end)s?\\b|\\bdaily\\b|\\bevery day\\b|\\b(?:seven|7) days\\b|\\b24[ -]hours?\\b';
const DOORS = '\\b(?:open|opens|opening|clos(?:e|es|ed|ing)|shut|shuts|hours|schedules?|days? off|last (?:entry|admission|orders?))\\b';
const has = (s, re) => new RegExp(re, 'i').test(s);
// A repair, a strike, a festival: there the word can be the news itself.
const NEWS = '\\b(?:repair\\w*|renovat\\w*|restor\\w*|refurbish\\w*|re-?buil\\w*|reconstruct\\w*|construction|scaffold\\w*|mainten\\w*|damag\\w*|flood\\w*|fire|storm\\w*|strike|landslide|until further notice|temporar\\w*|suspend\\w*|undergoing|long[- ]term|(?:is|are) being)\\b';
/** A list mark, a bold label and an opening quote may stand in front of the first word. */
const LEAD = '^(\\s*(?:(?:[-*+]|\\d+[.)]|>)\\s+)?(?:\\*\\*[^*]+\\*\\*:?\\s+)?["\'“‘(*_]*)';

/** ", but the road can be affected by fire danger, so check": what may happen is no news. */
const sure = (s, tail, now) => { const head = s.replace(tail, ''); return now.test(head) ? head : s; };
const NOW_EN = new RegExp(`\\b${NOW}\\b`, 'i');
// "It's currently a buzzed-about new opening, busiest 7pm to 9pm": the hour is only
// a neighbour. What a town talks about today it may not next year, so the word stays.
const FAD = '(?:buzz\\w*|(?:hot(?:test)?|hardest) (?:tables?|tickets?|bookings?|reservations?|spots?|places?|restaurants?|bars?|openings?)|hyped?|talked[- ]about|trend(?:y|ing)|in demand|sought[- ]after|fashionable|new(?:est)? opening)';
const FAD_EN = new RegExp(`\\b${NOW}\\b[^.;:]{0,40}\\b${FAD}\\b|\\b${FAD}\\b[^.;:]{0,40}\\b${NOW}\\b`, 'i');
const EN_TAIL = /,? (?:but|so|though|although)\b[^.]*?\b(?:can|could|may|might|check|confirm)\b.*$/is;

function plainSentence(s) {
  if (!NOW_EN.test(s) || has(sure(s, EN_TAIL, NOW_EN), NEWS) || /\bnot (?:currently|at the moment|right now)\b/i.test(s) || FAD_EN.test(s)) return s;
  // "At the moment the hours are:" introduces a list.
  if (!has(s, TIME) && !(has(s, DAYS) && has(s, DOORS)) && !/^.{0,40}\bhours\b.{0,60}$/is.test(s.trim())) return s;
  // "At the moment the doors open, the queue moves" is the instant, not the present.
  const instant = /^\W*at the moment ((?:the|its?|a)\b[^,\d]*\b(?:open|close|shut)s?\b[^,\d]*),\s+(?:the|an?|you|your|people|crowds?|everyone|queues?|lines?|staff)\b/i.exec(s);
  if (instant && !has(instant[1], DAYS)) return s;
  return s
    .replace(new RegExp(`${LEAD}(${NOW})(?! (?:of|when|that|you)\\b),?\\s+(\\S)`, 'i'), (m, lead, now, c) => lead + (/^\p{Lu}/u.test(now) ? c.toUpperCase() : c))
    // A capital in the middle ("No. At the moment it is closed on Mondays.") starts a sentence too.
    .replace(/(?<=\s["'“‘(*_]*)(?:Currently|At the moment|Right now|At present)(?! (?:of|when|that|you)\b),?\s+(\S)/g, (m, c) => c.toUpperCase())
    .replace(new RegExp(`,\\s+${NOW},`, 'gi'), ',')
    .replace(new RegExp(`\\s+${NOW}(?=\\s*(?:[.,;:!?)]|$))`, 'gi'), '')
    .replace(new RegExp(`\\s+${NOW}(?! (?:of|when|that|you|on (?:show|display|view)|showing|hosting|housing|home|under)\\b)(?=\\s)`, 'gi'), '');
}

const KO_DAY = '(?:매일|매주|월요일|화요일|수요일|목요일|금요일|토요일|일요일|오전|오후|일주일|정오|주말|평일|24시간)';
const JA_DAY = '(?:毎|\\*\\*|「|この|その|終日|昼間|短縮|ほとんど|[月火水木金土日]曜|[月火水木金土日][〜・]|平日|週|午前|午後|正午|深夜|\\d|年中無休|曜日|ディナー|ランチ|休館|休業|定休|、)';
const JA_HOURS = '(?:営業|開館|開園|開場|開門|開店|開市|閉店|閉館|閉園|閉場|参拝|拝観|見学|公開|受付|運行|出航|開放|公表|掲示|案内|掲載|表示|ビーチ|入場)';
/** What each translation calls the present, what an hours sentence looks like there, where the word means something. */
const OTHER = {
  ko: {
    now: /현재|지금은/, end: /(?<=[.!?]["')\]]*)(?=\s)/,
    hours: /오전|오후|자정|정오|\d시|24시간|매일|[월화수목금토일]요일|휴무|휴관/,
    news: /장기|보수|수리|공사|복원|복구|리모델|재건|임시|잠정|중단|폐쇄|파업|홍수|태풍|화재|재개|통제|\d{4}년|세기/, tail: /(?:지만|으나|는데|으니),? .*(?:수 있|수도 있|확인).*$/s,
    keep: /현재 [^.,]{0,40}[을를] [^.,]{0,14}(?:확인|문의|살펴|알아|찾아|체크)|현재(?:까지|도|의| 진행| 개최| 전시(?!관|장)| 확인| 어디| 운영 시간이 그렇)|현재(?:는|로서는)? [^.,]{0,16}(?:화제|인기|유행|주목|신규 오픈|새로 문|휴관 중|휴업 중|휴장 중)/,
    drop: [[/현재 (?:일정|정보|안내|기준)(?:으로는|로는|상|으로),? /g, ''], [/현재(?:는|로서는)?,? /g, ''], [new RegExp(`지금은,? (?=${KO_DAY})`, 'g'), '']],
  },
  ja: {
    now: /現在|現時点|今のところ|いまのところ/, end: /(?<=[。！？][」』）)*"']*)/,
    hours: /午前|午後|正午|深夜|\d時|\d:\d\d|24時間|毎日|[月火水木金土日]曜|休館|休業|定休/,
    news: /長期|修復|改修|修理|工事|再建|改築|改装|リニューアル|臨時|一時|休止|中止|閉鎖|被害|洪水|火災|再開|通行止|\d{4}年|世紀/, tail: /が、.*(?:場合|ことがあ|こともあ|可能性|確認).*$/s,
    keep: /(?:現在|現時点)の[^。、]{0,24}を[^。、]{0,12}(?:確認|チェック|調べ|確かめ)|現在(?:も|開催|展示|進行|まで)|(?:現在|今のところ)[^。]{0,14}(?:話題|人気|注目|新店|予約困難|(?:休業|休館|休園|閉館|閉鎖|閉店)中)/,
    drop: [[/現在のスケジュールでは、?/g, ''], [/現在の情報(?=では|によると)/g, '掲載情報'], [/現在のところ、?/g, ''], [/^(\s*)現在(?=[ァ-ヶー]{3,})/g, '$1'], [/(なお|また|ただし|しかし|さらに)(?:現在|現時点で|今のところ)、/g, '$1、'], [/は(?:現在|今のところ)、(?=[^、。]{1,8}は)/g, 'は、'], [new RegExp(`(?:現在|現時点で)の(?=[^。、はがを]{0,8}?${JA_HOURS})`, 'g'), ''], [/(?<=Google ?で|グーグルで|グーグル上で|情報で)は現在、/g, 'は、'],
      [new RegExp(`(?:現在|現時点で)は(?=${JA_DAY})、?`, 'g'), ''], [/(?:現在|現時点で(?:は)?|今のところ|いまのところ)、/g, ''], [new RegExp(`(?:現在|現時点で|今のところ|いまのところ)(?=(?:Google|グーグル|掲載|定休|${JA_DAY.slice(3)})`, 'g'), '']],
  },
  zh: {
    now: /目前|当前|现阶段|眼下|(?<!出)现在/, end: /(?<=[。！？][”」』）)*"']*)/,
    hours: /上午|下午|晚上|早上|凌晨|中午|午夜|\d点|\d:\d\d|24 ?小时|每天|每晚|周[一二三四五六日]|闭馆|休息/,
    news: /长期|翻修|修缮|维修|施工|重建|改造|临时|暂停|暂时|停业|受损|洪水|火灾|罢工|新馆|拆除|计划|预计|搬迁|\d{4}年|世纪/, tail: /，(?:但|不过|所以|因此|因而).*(?:可能|留意|确认|查看|注意).*$/s,
    keep: /(?:确认|查看|核实|查询|留意|了解|核对|查清|查好)[^，。：]{0,8}(?:当前|目前|现在)|目前(?:为止|游客|知名|人气|没有(?:公开|关于|任何|针对|具体)|还|仍|只有一|正|并没有)|(?:截至|到)目前|最新信息，目前|(?:目前|当前|现在|眼下)[^。，]{0,16}(?:热度|热门|新店|人气|网红|话题|不多|走红)/,
    drop: [[/根据(?:目前|当前|现在|现阶段)的信息/g, '根据公布的信息'], [/(^|[：，。；、“"'（(\s*]|按照?|以|即)(?:目前|当前|现在)为/g, '$1'],
      [/(^|[：，。；、“"'（(\s*]|按照?|根据|以|即|是|赶在|赶上|配合|对照)(?:目前|当前|现在|现阶段)的?，?/g, '$1'],
      [/(?:目前|现阶段)，?/g, ''], [/眼下(?=只在|显示|的(?:营业|开放)|这家店早)/g, ''], [/当前(?=的?(?:开放|营业))/g, ''], [/(?<!出)现在(?=周|每天|每晚|的?(?:开放|营业)|开放|营业|闭馆)/g, '']],
  },
  es: {
    now: /\bactual(?:es|mente)?\b|\bahora mismo\b|\bpor (?:ahora|el momento)\b|\bde momento\b|\ben la actualidad\b|\ben este momento\b|\bhoy por hoy\b/i, end: /(?<=[.!?]["')\]»*]*(?<!(?<!\p{L})[ap]\.)(?<!(?<!\p{L})[ap]\. ?m\.))(?=\s)/u,
    hours: /\d\s?(?:am|pm|a\. ?m|p\. ?m)\b|\d:\d\d|24 horas|todos los días|\b(?:lunes|martes|miércoles|jueves|viernes|sábados?|domingos?)\b|a diario|medianoche|mediodía|horario/i,
    news: /\b(?:larga duración|obras|renova\w*|reforma\w*|restaura(?!nte)\w*|rehabilita\w*|repara\w*|temporal(?:mente|es)?|provisional\w*|huelga|incendio|daños|dañad\w*|suspend\w*|inunda\w*|reconstru\w*|reabr\w*|siglo|en \d{4})\b/i, tail: /,? (?:pero|aunque|así que|por lo que)\b.*\b(?:pued|podr|conviene|confirm|compr|consult|verif|revis).*$/is,
    keep: /\b(?:consult|verifi|confirm|comprob|comprueb|revis|mir)\w*\b[^.]{0,60}\bactual(?:es)?\b|\b(?:actualmente|ahora mismo|por ahora|en este momento|de momento)\b[^.;:]{0,60}(?:de moda|comentad|dif[ií]cil|apertura nueva|nueva apertura|sin publicar|no est[áa] publicad)|(?:de moda|comentad\w*)\b[^.;:]{0,40}\b(?:actualmente|ahora mismo|por ahora|en este momento|de momento)\b/i,
    drop: [[/\bla información actual\b/gi, 'la información publicada'], [/\b(horarios?(?: [a-zá-úñ]+){0,3}|hora de (?:apertura|cierre)) actual(?:es)?\b/gi, '$1'],
      [/(^\s*(?:[-*] )?["'¿«(*]*|[.:] ["'¿«*]*|\*\* )(?:Actualmente|Ahora mismo|Por ahora|Por el momento|De momento|En la actualidad|En este momento|Hoy por hoy),? (\S)/g, (m, lead, c) => lead + c.toUpperCase()],
      // "- **Martes:** por ahora, el museo cierra", "el horario es amplio: actualmente, abre"
      [/(:(?:\*\*)?) (?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy),? /g, '$1 '],
      [/\((?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy),? /g, '('],
      [/ y, (?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy), /g, ' y '],
      [/, (?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy), (?=(?:el|la|los|las|cierra|abre|solo|de|a|hasta|desde|entre|no) )/g, ' '],
      [/, (?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy),/g, ','],
      [/ (?:actualmente|ahora mismo|por ahora|por el momento|de momento|en la actualidad|en este momento|hoy por hoy)(?=[ .,;:)]|$)/g, '']],
  },
};

function plainOther(s, l) {
  if (!l.now.test(s) || !l.hours.test(s) || l.news.test(sure(s, l.tail, l.now)) || l.keep.test(s)) return s;
  return l.drop.reduce((t, [re, to]) => t.replace(re, to), s);
}

/** @param {string} text  a field or a whole Markdown body */
export function plainHours(text, lang = 'en') {
  const l = OTHER[lang];
  if (typeof text !== 'string' || !(l ? l.now.test(text) : has(text, `\\b${NOW}\\b`))) return text;
  return text.split('\n').map((line) => (/^\s*#/.test(line) ? line : l
    ? line.split(l.end).map((s) => plainOther(s, l)).join('')
    : splitSentences(line).map(plainSentence).join(''))).join('\n');
}

/** The same for a whole guide as fix-hours-claims holds it; the questions stay. */
export const plainGuide = (g, lang = 'en') => ({
  ...g,
  description: plainHours(g.description, lang),
  quickAnswer: plainHours(g.quickAnswer, lang),
  faq: (g.faq ?? []).map((x) => ({ ...x, a: plainHours(x.a, lang) })),
  body: plainHours(g.body, lang),
});
