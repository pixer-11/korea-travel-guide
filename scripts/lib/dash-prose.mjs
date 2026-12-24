// ─────────────────────────────────────────────────────────────
//  LONG DASHES OUT OF THE PROSE, IN EVERY LANGUAGE
//
//  "—" between two halves of a sentence is the habit readers name first when
//  they say a text was written by a machine. English bodies were cleaned on
//  2026-09-08 (fix-em-dashes.mjs) and the writer has not used one since. What
//  stayed: the English descriptions and FAQ answers, and the translations, which
//  had copied the old dashes over (2026-12-24: 27,000 places in 6,000 files).
//  Korean and Japanese writers do not build sentences this way at all; Chinese
//  ones do, but not three times a page.
//
//  Punctuation only: `wordsOf` before and after must be the same string, or the
//  text comes back untouched. No model is involved. Where the right mark is not
//  clear the dash STAYS: a dash too many is a habit, a wrong full stop is an error.
//
//  Left alone: a dash inside a quoted title (『…――…』 is a show's real name),
//  code, link targets, tables, HTML, and the Spanish inciso (—así, pegado—),
//  which is how Spanish is written.
// ─────────────────────────────────────────────────────────────

const HAS = /[—―]/;
const D = '(?:——|――|—|―)';
// In Chinese one "—" joins two names (尼斯—戛纳); only the long one breaks a sentence.
const ZH_JOIN = /(?<![—―\s）)★])[—―](?![—―\s])/gu;
// "la torre —la más alta— cierra a las 18": how Spanish writes an aside.
const ES_INCISO = /(?<=^|[\s(¿¡])[—―](?=\S)[^—―\n]{1,240}?(?<=\S)[—―](?=[\s,.;:)!?]|$)/gu;
const re = (s, f = 'u') => new RegExp(s, f);

/** Letters and digits only, in order: what a punctuation repair may not move. */
export const wordsOf = (s) => String(s).toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '');

const upFirst = (s) => s.replace(/^(["'“‘(¿¡*]*)(\p{Ll})/u, (_, q, c) => q + c.toUpperCase());
const depth = (s, open, close) => [...s].reduce((n, c) => n + (open.includes(c) ? 1 : close.includes(c) ? -1 : 0), 0);
const balanced = (s) => depth(s, '(（[「『“‘', ')）]」』”’') === 0;

// ── Korean ───────────────────────────────────────────────────
// A finished sentence. "다", "자", "라" also end nouns (바다, 의자, 나라), so those
// need a verb in front of them.
const KO_NOUN_DA = /(?:바다|판다|소다|캐나다|우간다|르완다|파고다|부다|아젠다|베란다|코다|모다|란다)$/u;
const KO_END = /(?:니다|세요|[어아해여]요|예요|에요|네요|군요|데요|지요|죠|까요|[가-힣]니까|[하보가두타잡쓰오먹걷찾]자|(?:즐기|챙기|고르|마시|피하|들르|오르|내리)자|[아어여해봐둬워겨려켜춰쳐]라|(?:하|마|가|보|두|말|오|챙기|들르|피하|즐기|으)라|있음|없음|않음|많음|좋음|[가-힣]다)["'”’)\]*]*$/u;
const koEnds = (s) => { const t = s.replace(/["'”’*]+$/u, '').replace(/\([^()]*\)$/u, ''); return KO_END.test(t) && !KO_NOUN_DA.test(t); };
const KO_YES = /^["'“]?(?:네|아니요|아니오|예|아뇨)$/u;
const KO_LINK = /(?:고|며|면|서|지만|데|니|므로|도록|거나|든지|까지|부터|에서|에|로|처럼|만큼|보다|조차|마저|뿐|게|채|듯|때|후|뒤|전|덕분에|때문에|경우|중)$/u;
// A particle straight after the closing bracket, with no space, as Korean writes it.
const KO_JOSA = /^(?:을|를|이|가|은|는|의|에|에서|에게|으로|로|와|과|도|까지|부터|처럼|만|이라는|라는|이나|나|이며|며|이고|이다|입니다|이라고|라고|보다|마다|에는|에도|으로는|로는|이자)(?=[\s,.)]|$)/u;

// ── Japanese ─────────────────────────────────────────────────
const JA_END = /(?:です|ます|ません|でした|ました|でしょう|ましょう|ください|下さい|である|だろう|[うすつぬぶむるぐ]|(?:行|続|開|歩|置|届|着|聞|書|引|働|付|響|輝|築|空|解|咲|描|抜|巻|除|驚|招|導|向|傾|動|吹|磨|浮|い|つ|お|づ|ど|ら)く|[いかさたなはまやらわがざだばしじちにひみりきぎびれけせてねへめえげぜでべほおこそとのもよろごぞどぼをん]い|ない|たい|[っいんしきけれえめせてべねげ][ただ]|だ|こと|OK|必須|おすすめ|オススメ|無料|有料|不要|必要|可能|不可|次第|確実|安心|賢明|無難|最適|最高|格別|別格)[」』）)"”*]*$/u;
const jaEnds = (s) => JA_END.test(s.replace(/[（(][^（）()]*[)）]$/u, '')) && !/(?:という|といった|ような|くらい|ぐらい|ついたち|以下|向かい|違い|思い|願い|匂い|賑わい|味わい|出会い|具合い|扱い|狙い|装い|佇まい|住まい|前払い|後払い|支払い|お祝い|お土産|世界|せい|あいだ|まま)$/u.test(s);
// "…スポットです——今も増えています——ので": the sentence goes on after the aside.
const JA_GOES_ON = /^(?:ので|のに|から|が、|けれど|けど|し、|と、|ため|ものの|という)/u;
const JA_YES = /^["「]?(?:はい|いいえ|いえ|ええ)$/u;
const JA_LINK = /(?:[てではにがもとへやし]|から|まで|より|ので|のに|けど|けれど|ながら|つつ|たら|なら|れば|えば|けば|せば|ほか|など|として|なく|ため|とき|場合|あと|後|前|うえ|上で|ずに)$/u;

// ── Chinese ──────────────────────────────────────────────────
const ZH_YES = /^["“]?(?:是的|是|不是|可以|不可以|需要|不需要|不用|会|不会|有|有的|没有|能|不能|值得|当然|当然可以|对|不对|不必|不一定|绝对值得|非常值得|很适合|适合|基本上是|通常需要|通常不需要|一般不需要|完全可以|强烈建议|建议预订|建议)$/u;
const ZH_NEW = /^(?:本文|看看|来看看|当|这|它|他们|她|因此|所以|不过|但|然而|如果|若|建议|不妨|记得|请|别|不要|最好|当地人|大多数|大部分|许多|很多|毕竟|事实上|其实|实际上|由于|整个|全程|周末|工作日|平日|傍晚|清晨|早上|出发前|到了|而且|同时|此外|想|要|游客|本地人|园内|馆内|店内|尽管|虽然)/u;

// ── English: can the second half stand alone? (from fix-em-dashes.mjs) ───────
const SUBJECTS = /^(?:it|they|there|this|that|these|those|he|she|we|you|i)(?:['’](?:s|ll|ve|re|d)|\s+(?:is|are|was|were|has|have|had|will|would|can|could|should|do|does|did|don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|isn['’]t|aren['’]t|may|might|must|usually|often|also|rarely|really|just|only|still|runs?|opens?|closes?|takes?|gets?|needs?|makes?|sits?|starts?|serves?|draws?|fills?|sells?|works?))\b/i;
const IMPERATIVE = /^(?:expect|ride|bring|book|check|plan|budget|allow|aim|arrive|avoid|go|take|walk|head|skip|wear|pack|ask|look|try|leave|start|keep|stick|note|remember|confirm|call|reserve|don['’]t|do|show|get|use|buy|order|come|visit|carry|give|treat|save|stay|follow|contact|message|sit|let|be|see|consider|agree|download)\b/i;
const VERB = "(?:is|are|was|were|has|have|had|can|will|would|should|may|might|must|gets?|runs?|opens?|closes?|fills?|starts?|takes?|needs?|means?|sits?|draws?|don['’]t|doesn['’]t|isn['’]t|aren['’]t|won['’]t|can['’]t|sells?|books?|tends?|varies|vary|change|changes|stays?|serves?|makes?|offers?|works?|remains?|happens?|begins?|ends?|lasts?|costs?|comes?|goes|go|requires?|includes?|applies|apply)";
const DET_SUBJECT = re(`^(?:[\\p{L}\\p{N}'’-]+[ ]){1,7}?${VERB}\\b`, 'iu');
const NOT_SUBJECT = /^(?:and|but|or|so|nor|yet|which|who|whose|whom|where|when|while|with|without|including|especially|particularly|plus|not|from|about|around|just|perfect|great|good|ideal|open|closed|free|part|both|either|even|then|also|often|usually|typically|roughly|if|because|since|as|like|such|for|to|in|on|at|by|of|than|though|although|until|unless|before|after|between|near|within|once)\b/i;
// Verbs an English clause may hide ("many counters still rely on…"), from the site's own
// text. A half that holds one of them is not surely a phrase, so its dash stays.
const VERBS = new Set(`accept add admit advertise appear apply arrive ask attract avoid back become begin belong bring build buy call carry catch change charge check choose clear climb close collect combine come connect consider continue cost cover cross cut date depend dip double draw drift drive drop earn eat empty end enjoy enter expect explain face fall feel fill find finish fit fold follow form gather get give go grab grow handle happen have head hear help hit hold host include join jump keep know land last lead lean leave let lie line link list live load look lose make matter mean meet melt mix move need nod offer open order overlook own pack pair park pass pay peak perform pick pile play post pour prefer prepare present pull put queue range reach read rely remain remember rent repay report require reserve return reward ride ring rise roll rotate run say seat see seem sell send serve set settle share shift show shut sit skip slow sound speak spend spill split spread sprawl stack stagger stand start stay steer step stick stop stretch suit swap sweep swim switch take taste tell tend thin tighten time trace trade travel treat trickle turn unfold use vary visit wait walk want watch wear wind work wrap`.split(' '));
const isVerb = (w) => VERBS.has(w) || (/s$/.test(w) && (VERBS.has(w.slice(0, -1)) || VERBS.has(w.replace(/es$/, '')) || VERBS.has(w.replace(/ies$/, 'y'))));
const PHRASE = /^(?:and|but|or|so|yet|nor|which|who|whose|with|without|including|especially|particularly|plus|not|from|about|around|just|even|also|often|usually|typically|roughly|like|such|for|to|in|on|at|by|of|than|until|between|near|within|ideally|preferably|perfect|great|ideal|rather|partly|mostly|mainly|thanks|whether|making|giving|offering|meaning|depending|considering|home|easy|handy|useful|better|best)\b/i;
// "Head to Shop 112 — the mall's older wing": an apposition may belong to a word further back,
// and a comma would hang it on the nearest one. Those keep their dash.
const PRONOUN_CLAUSE = /\b(?:it|they|you|we|there|this|these|those|both)\s+(?:\w+ly\s+)?([\p{L}'’-]+)/iu;
/** Surely a phrase, which a comma may join: no finite verb outside a relative clause. */
function isPhrase(s) {
  const seg = s.split(/[.;:!?](?:\s|$)/)[0].replace(/\([^)]*\)/g, '');
  if (!PHRASE.test(seg) || /^(?:in|on|at|by|to|from|until|between|for|instead|also|often|usually|typically|around|about|just)\b/i.test(seg)) return false;
  const main = seg.split(/\b(?:that|which|who|where|whose|when|while|because|since|if|as|before|after|than)\b/i)[0].replace(/\bto \w+/gi, '');
  if (isVerb((seg.match(PRONOUN_CLAUSE)?.[1] ?? '').toLowerCase()) && !/^(?:and|but|or|so|yet|nor|which|who|whose|than|as|like)\b/i.test(seg)) return false;
  if (/^(?:and|but|or|so|yet|nor|which|who|whose)\b/i.test(seg)) return true;
  if (/\b(?:is|are|was|were|has|have|had|can|will|would|should|may|might|must|do|does|did|isn['’]t|aren['’]t|don['’]t|doesn['’]t|it['’]s|there['’]s|you['’]ll|you['’]re|they['’]re)\b/i.test(main)) return false;
  // "a walk", "the park": a word after a determiner or an adjective is a noun here.
  const w = main.toLowerCase().match(/[\p{L}'’-]+/gu) ?? [];
  return !w.some((x, i) => i > 1 && isVerb(x) && !/^(?:a|an|the|its|their|your|this|that|one|of|for|in|on|at|by|with|from|and|or|no|some|any|more|most|best|good|short|quick|long|early|late|half|full|main|day|first|last|\w+-\w+|\d+)$/.test(w[i - 1]));
}
const BASE = /^(?:it|the|a|an|your|ahead|early|late|in|at|on|for|before|after|by|to|with|one|any|some|both|clear|away|off|out|up|down|through|around|along|back|here|there|straight|directly|and|or|two|three|them|this|these|that)$/;
const isOrder = (s) => { const [a, b] = s.toLowerCase().replace(/^(?:just|simply|always|never|then|also|instead),? /, '').match(/[\p{L}'’-]+/gu) ?? []; return VERBS.has(a) && BASE.test(b ?? ''); };
const isIndependent = (s) => isOrder(s) || SUBJECTS.test(s) || IMPERATIVE.test(s) || (!NOT_SUBJECT.test(s) && !/^[^,.;:]{0,60}\b(?:that|which|who|where)\b/i.test(s) && DET_SUBJECT.test(s) && !/^(?:[^,;:.]*),(?:[^,;:.]*),/.test(s.split(/[.;]/)[0].slice(0, 40)));
const EN_OPEN = /^(?:if|when|while|since|because|although|though|unless|once|after|before|until|as|for|in|on|at|with|despite|given)\b[^,]*$/i;

// Spanish: a finite verb makes the half a sentence; an order is one by itself.
const ES_FINITE = /(?:^|\s)(?:es|son|dice|dicen|ha|han|sabe|saben|vive|viven|nace|nacen|existe|existen|era|eran|fue|fueron|está|están|hay|tiene|tienen|puede|pueden|puedes|suele|suelen|abre|abren|cierra|cierran|vale|conviene|merece|merecen|queda|quedan|cuesta|cuestan|incluye|incluyen|ofrece|ofrecen|permite|permiten|hace|hacen|sirve|sirven|llega|llegan|parece|parecen|necesitas?|necesitan|verás|encontrarás|podrás|tendrás|tienes|funciona|funcionan|lleva|llevan|empieza|empiezan|sigue|siguen|significa|basta|sale|salen|va|van|da|dan|cambia|cambian|aumenta|recuerdan?|mantiene|mantienen|se \p{L}+|cuenta|cuentan|requiere|requieren|depende|dependen|supone|resulta|añade|añaden|ayuda|ayudan|pasa|pasan|cubre|cubren|convierte|marca|marcan|reúne|reúnen|combina|combinan|sube|suben|baja|bajan|deja|dejan|atrae|atraen|forma|forman|vende|venden|acepta|aceptan|dura|duran|viene|vienen|quiere|quieren|buscan?|esperan?|toca|tocan|crea|crean|refleja|reflejan|explica|explican|aparece|aparecen|pide|piden|gana|ganan|pierde|pierden|corre|corren|brilla|brillan|conecta|conectan|rodea|rodean|cae|caen|entra|entran)(?=[\s,.]|$)/iu;
const ES_ORDER = /^(?:reserva|ve|ven|llega|lleva|evita|calcula|confirma|compra|pide|planifica|planea|considera|busca|mantén|procura|intenta|trata|sube|baja|toma|camina|entra|elige|revisa|consulta|pregunta|verifica|espera|aprovecha|combina|dedica|deja|prueba|fíjate|asegúrate|recuerda|ten|haz|sal|usa|opta|apunta|echa|mira|observa|disfruta|empieza|comienza|guarda|paga|viste|ponte|quédate|acércate|sigue|cruza|gira|no (?:esperes|intentes|dudes|supongas|olvides|te|lo|la|los|las|hagas|vayas|confundas|cuentes|pierdas|dejes|toques|lleves|planees|asumas))\s/iu;

// "4.6★ (1,234 reviews)", "评分4.6（1,234条评价）", "평점 4.6점(리뷰 1,234개)".
const RATING_TAIL = /\d[.,]\d\s*(?:★|⭐|つ星|星(?:评分)?|점)?\s*[（(][^()（）]*\d[^()（）]*(?:review|reseña|opini|レビュー|口コミ|件|评价|評價|评论|条|리뷰|건|개|명)[^()（）]*[)）]$/iu;

const QUOTED = /『[^』]*』|「[^」]*」|《[^》]*》|`[^`]*`|\]\([^)]*\)|<[^>]*>|https?:\/\/\S+/gu;

/** The sentences of one paragraph, each with its own stop, nothing lost between them. */
function sentences(s, lang) {
  const cut = lang === 'ja' || lang === 'zh' ? /(?<=[。！？!?][」』”）)]?)(?![」』”）)。！？])/u
    : lang === 'ko' ? /(?<=[.!?。]["'”’)]?)(?=\s)/u
    : /(?<=(?<!\b(?:St|Mt|Dr|Mr|Mrs|Ms|No|Nos|Av|Ave|Blvd|Rd|vs|etc|approx|ca|Fr|Sr|Sra|Dra|Jr|Pl|a\.m|p\.m|a\. ?m|p\. ?m|U\.S|U\.K|D\.C|EE|UU|\p{Lu}))[.!?…]["'”’)]?)(?=\s+["'“‘(¿¡]?[\p{Lu}\p{N}])/u;
  return s.split(cut);
}

const count = (s) => (s.match(re(D, 'gu')) ?? []).length;
const say = (note, rule) => { note?.push(rule); };

/** The mark for one dash, or null to leave it. `a` and `b` are the text around it in its sentence. */
function mark(a, b, lang, note) {
  const before = a.replace(/[*_]+$/u, '');
  const cjk = lang === 'ja' || lang === 'zh';
  const stop = cjk ? '。' : '. ';
  const comma = lang === 'zh' ? '，' : lang === 'ja' ? '、' : ', ';
  const colon = cjk ? '：' : ': ';
  const hasColon = /[：:](?!\d)/u.test(a);
  const full = [...b.replace(/[.。!！?？]+$/u, '')].length;
  const first = b.split(/[.。!！?？]/u)[0].trim();
  if (RATING_TAIL.test(before)) { say(note, '별점'); return { m: stop, up: true }; }

  if (lang === 'ko') {
    if (KO_YES.test(before.trim())) { say(note, '네'); return { m: comma }; }
    if (koEnds(before) && !/(?:아니라|말고|때문|때문에|위해|위해서|채로|로서|에서|까지|처럼)$/u.test(first)) { say(note, '문장끝'); return { m: stop }; }
    if (/^(?:어떤 곳|어떤 공간|무엇이|무엇인지)/u.test(b)) { say(note, '어떤 곳인지'); return { m: stop }; }
    if (/(?:까지|부터|하며|이며|지만|므로|는데|은데|인데)$/u.test(before)) { say(note, '이음'); return { m: comma }; }
    say(note, '남김'); return null; // a bare noun: comma, colon or stop, a reader has to say
  }
  if (lang === 'ja') {
    if (JA_YES.test(before.trim())) { say(note, '네'); return { m: comma }; }
    if (jaEnds(before) && !JA_GOES_ON.test(b) && !/(?:なく|から|ので|ため|ために|けど|けれど|として|まで|ほど|など|よりも|より)$/u.test(first)) { say(note, '문장끝'); return { m: stop }; }
    if (/について$/u.test(before)) { say(note, '이음'); return { m: comma }; }
    say(note, '남김'); return null;
  }
  if (lang === 'zh') {
    if (ZH_YES.test(before.trim())) { say(note, '네'); return { m: comma }; }
    if (/[，、；：]$/u.test(before)) return null;
    // "以…木制商船——独桅帆船为原型": the words before it are still open.
    if (/(?:^|[，。；：])[^，。；：]*(?:以|把|将|因|由|从|位于|坐落于|坐落在|来自|属于|名为|叫做|被称为)[^，。；：]*$/u.test(before) && [...b.split(/[，。；：]/u)[0]].length <= 18) { say(note, '남김'); return null; }
    // "……直奔一件杰作了事——尽管大多数人正是冲着它来的。": it hangs on the half before it.
    if (/^(?:尽管|虽然|因为)/u.test(b) && !/[，；]/u.test(b.split(/[。！？]/u)[0])) { say(note, '쉼표'); return { m: comma }; }
    if (/^(?:已有|共有|目前|如今|另外|多穿|多带|相比|沿)/u.test(b) && full >= 10) { say(note, '새 문장'); return { m: stop }; }
    if (ZH_NEW.test(b) && full >= 12 && [...before].length >= 14) { say(note, '새 문장'); return { m: stop }; }
    // "——" is Chinese punctuation in its own right (a name and its gloss, a scene and its
    // examples), and a comma in its place read wrong in 1 of 14 samples. It stays.
    say(note, '남김'); return null;
  }
  // en, es
  if (/^["“']?(?:yes|no|sí|en general, sí|en general, no)$/iu.test(before.trim())) { say(note, '네'); return { m: comma }; }
  // "Not really — the restaurant stays busy": an answer that is a sentence by itself.
  if (/^(?:not really|absolutely|definitely|usually|sometimes|not usually|it depends|depende)$/iu.test(before.trim())) {
    if (lang === 'es' || isIndependent(b)) { say(note, '네'); return { m: stop, up: true }; }
    say(note, '남김'); return null;
  }
  const plain = b.replace(/^[*_"“']+/u, '');
  if (lang === 'es') {
    // A full clause or a noun explains what came before; what starts with a link word only continues it.
    const seg = plain.split(/[.;:]/)[0], main = seg.split(/,? (?:que|donde|cuando|mientras|porque|ya que|si)\s/iu)[0];
    const says = ES_FINITE.test(main);
    if (ES_ORDER.test(plain) || /^(?:por eso|por lo tanto|de hecho|en cambio|en lugar de eso|en su lugar|eso sí|lo mejor|lo ideal)\b/iu.test(plain)) {
      if (full < 12 || before.length < 20) { say(note, '남김'); return null; }
      say(note, '새 문장'); return { m: stop, up: true };
    }
    if (/^(?:y|e|o|u|ni|pero|aunque|sino|así que)\s/iu.test(plain)) { say(note, '쉼표'); return { m: comma }; }
    if (/^en (?:particular|concreto|especial|parte)\b/iu.test(plain)) { say(note, '남김'); return null; }
    if (says && before.length >= 20 && full >= 14 && /^(?:el|la|los|las|un|una|unos|unas|su|sus|este|esta|estos|estas|ese|esa|esos|esas|aquí|allí|hay|es|son|se|en|desde|al|a|de|para|por|no|muchos|muchas|algunos|algunas|la mayoría|todo|toda|todos|todas|cada|solo|también|incluso|normalmente|suele|suelen|puede|puedes|pueden|conviene|vale|tiene|tienen|está|están|merece|basta|tras|antes|después)\b/iu.test(plain)) { say(note, '새 문장'); return { m: stop, up: true }; }
    if (says || !/^(?:el|la|los|las|un|una|unos|unas|su|sus|lo|dos|tres|cuatro|cinco|\d)/iu.test(plain)) { say(note, '남김'); return null; }
    if (!hasColon && !/[;:]/u.test(b.split('.')[0])) { say(note, '콜론'); return { m: colon }; }
    say(note, '남김'); return null;
  }
  // "The I AM WHAT I AM World Tour — Penang": every word a name, so the dash is part of one.
  if (!/(?:^|\s)(?!(?:the|of|in|and|at|for|a|an|to|on|by|with|de|la|le|el|du|des)\s)\p{Ll}/u.test(`${before} `)) { say(note, '남김'); return null; }
  if (EN_OPEN.test(before)) { say(note, '남김'); return null; }
  if (isIndependent(plain) || (/^worth \w+ing\b/i.test(plain) && before.length >= 20)) { say(note, '새 문장'); return { m: stop, up: true }; }
  if (/^(?:if|when|while|since|because|though|although|once|before|after|until|as)\b/i.test(plain)) {
    // "…, if you can" joins; "if it rains, take the tram" is a sentence of its own.
    const own = /^[^.;]*?,\s+(\S[^.;]*)/.exec(plain);
    if (own && isIndependent(own[1])) { say(note, '새 문장'); return { m: stop, up: true }; }
    if (!own && /^(?:if|when|because|though|although)\b/i.test(plain) && plain.split(/\s+/).length <= 9) { say(note, '쉼표'); return { m: comma }; }
    say(note, '남김'); return null;
  }
  if (isPhrase(plain)) { say(note, '쉼표'); return { m: comma }; }
  say(note, '남김'); return null;
}

/** One sentence. */
function sentence(sen, lang, note) {
  if (!HAS.test(sen)) return sen;
  const cjk = lang === 'ja' || lang === 'zh';
  let t = sen;
  // Two dashes around an aside: brackets, the mark every language has for it. Chinese
  // has the pair itself (——…——), so there it stays.
  if (lang === 'zh' && count(t) >= 2) return t;
  for (let guard = 0; guard < 4 && count(t) >= 2; guard++) {
    const m = t.match(re(`^([\\s\\S]*?\\S)[ \\t]*${D}[ \\t]*([^—―]{2,160}?)[ \\t]*${D}[ \\t]*([\\s\\S]+)$`));
    if (!m) break;
    const [, a, mid, b] = m;
    if (!balanced(a) || !balanced(mid)) break;
    const ends = lang === 'ko' ? koEnds(a) : lang === 'ja' ? jaEnds(a) && !JA_GOES_ON.test(b) : false;
    const bracket = !/[()（）]/u.test(mid) && [...mid].length <= (cjk ? 60 : 120);
    const tight = /[)）]$/u.test(a) && !/\]\(\S*\)$/u.test(a); // not a link's address: "[museum](https://…)"
    const modifies = lang === 'ko' ? /(?:는|은|한|된|던|인|의|할|을|를|이|가)$/u.test(mid) || /(?:아니라|아닌|보다|처럼|이며|하며)$/u.test(a)
      : lang === 'ja' ? /[るたなのいがをにはで]$/u.test(mid) : false;
    const turnsAway = lang === 'ja' ? /^(?:しかし|ただし|そして|また|でも|だが|けれど)/u.test(b) : lang === 'ko' ? /^(?:하지만|그러나|다만|그리고|또한|그래도)/u.test(b) : false;
    if (ends || modifies || turnsAway || !bracket || (tight && lang === 'zh')) {
      // "문장이다 — 그런데 A — B": two separate marks, judged one at a time below.
      break;
    }
    if (tight) {
      // "황푸구(Huangpu District) — 옛 중심지 — 인민광장": one bracket, not two in a row.
      const i = Math.max(a.lastIndexOf('('), a.lastIndexOf('（'));
      const close = a.at(-1);
      t = `${a.slice(0, -1)}${cjk ? '、' : ', '}${mid}${close}${lang === 'ko' ? (KO_JOSA.test(b) || /^[,.]/.test(b) ? '' : ' ') : cjk || /^[,.;:)]/.test(b) ? '' : ' '}${b}`;
      say(note, i > 0 ? '짝:괄호 합침' : '짝'); continue;
    }
    say(note, '짝');
    if (lang === 'ko') t = `${a}(${mid})${KO_JOSA.test(b) || /^[,.]/.test(b) ? '' : ' '}${b}`;
    else if (cjk) t = `${a}（${mid}）${b}`;
    else {
      const first = a.split(/[.!?]\s/).pop();
      const goesOn = lang === 'en'
        ? /^(?:[,.;:)]|(?:and|or|but|so|yet|then|that|which|who|where|when|while|if|because|than|as|is|are|was|were|has|have|had|can|will|would|should|may|might|must|does|do|did|in|on|at|for|with|to|of|from|by|into|near|between|without|before|after|until|through|across|along|around|over|under)\b)/i.test(b) || isVerb((b.match(/^[\p{L}'’-]+/u)?.[0] ?? '').toLowerCase())
        : /^(?:[,.;:)]|(?:y|e|o|u|pero|así que|aunque|que|donde|cuando|mientras|si|porque|por lo que|en|a|al|de|del|con|para|por|sin|desde|hasta|entre|sobre|como)\b)/iu.test(b) || ES_FINITE.test(` ${b.split(/\s/)[0]} `);
      if (!goesOn) { note?.pop(); say(note, '남김'); return sen; }
      const pause = (/^or /i.test(b) && isOrder(b.slice(3))) || /^(?:so|but|then|yet|así que|pero|por lo que|aunque)\b/iu.test(b)
        || /, (?:plus|including|along with|together with|además de|incluid[oa]s?) [^,]*$/iu.test(first)
        || (!first.includes(',') && /^(?:because|if|when|since|although|though|while|once|after|before|unless|given|despite|cuando|si|como|aunque|para|porque|debido|dado|al|tras)\b/iu.test(first));
      t = `${a} (${mid})${/^[,.;:)]/.test(b) ? '' : pause ? ', ' : ' '}${b}`;
    }
  }
  // Single dashes, left to right. Two or more still here are a pair no rule could read:
  // only what surely ends a sentence is settled then.
  const several = count(t) > 1, atStart = t, notes = note?.length ?? 0;
  let from = 0;
  for (let guard = 0; guard < 10; guard++) {
    const rest = t.slice(from);
    const m = rest.match(re(`[ \\t]*${D}[ \\t]*`));
    if (!m) break;
    const a = t.slice(0, from + m.index), b = rest.slice(m.index + m[0].length);
    if (!a.trim()) { t = a + b; from = a.length; continue; }             // a stray dash at the start
    if (!b.trim() || /^[.。!！?？]/u.test(b)) { from += m.index + m[0].length; continue; }
    if (depth(a, '(（', ')）') !== 0) { from += m.index + m[0].length; say(note, '괄호 안'); continue; }
    if (/[,，、;；:：.。!?！？…]["'”’)*]*$/u.test(a)) { t = `${a}${cjk ? '' : ' '}${b}`; from = a.length; say(note, '이미 부호'); continue; }
    const last = Math.max(a.lastIndexOf('. '), a.lastIndexOf('。'));
    let got = lang === 'ko' && KO_JOSA.test(b) ? null : mark(last >= 0 ? a.slice(last + 1).trimStart() : a, b, lang, note);
    if (several && got && !/^[.。]/u.test(got.m)) { say(note, '남김'); got = null; }
    if (!got) { from += m.index + m[0].length; continue; }
    // A bracket or bold mark that closes here stays with the words before it.
    const mk = lang === 'ko' || !cjk ? got.m : got.m;
    t = `${a}${mk}${got.up ? upFirst(b) : b}`;
    from = a.length + mk.length;
  }
  // Half a pair settled is worse than the pair: "…이며 — 이름부터가 그 증거다. 새벽에…".
  if (several && HAS.test(t) && t !== atStart) { if (note) note.length = notes; say(note, '남김'); return atStart; }
  return t;
}

/**
 * One paragraph, list item or frontmatter value without its long dashes.
 * @param {string} text
 * @param {'en'|'ko'|'ja'|'es'|'zh'} lang
 * @param {string[]} [note] filled with the name of each rule used (for sampling)
 */
export function dashLine(text, lang, note) {
  if (typeof text !== 'string' || !HAS.test(text)) return text;
  if (/^\s*(?:```|\||<)/u.test(text)) return text;
  const cjk = lang === 'ja' || lang === 'zh';
  const kept = [];
  let s = text.replace(QUOTED, (m) => (HAS.test(m) ? (kept.push(m), `\u0000${kept.length - 1}\u0000`) : m));
  if (lang === 'es') s = s.replace(ES_INCISO, (m) => (kept.push(m), `\u0000${kept.length - 1}\u0000`));
  if (lang === 'zh') s = s.replace(ZH_JOIN, (m) => (kept.push(m), `\u0000${kept.length - 1}\u0000`));
  if (!HAS.test(s)) return text;

  // A range of numbers or times: "9:00—18:00", "2—3".
  const to = lang === 'ja' ? '〜' : '–';
  s = s.replace(/(\d)[—―]{1,2}(?=\d)/gu, `$1${to}`).replace(/(\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?)\s*[—―]{1,2}\s*(?=\d{1,2}:\d{2})/giu, `$1${to}`);

  // A list item with a name and its description: "- **Name** — what it is".
  const colon = cjk ? '：' : ': ';
  const item = s.match(re(`^(\\s*(?:(?:[-*+]|\\d+[.)])\\s+)?)((?:\\*\\*[^*]+\\*\\*(?:\\s?[（(][^（）()]*[)）])?)|[^—―.。!！?？:：,，、]{1,60}?)[ \\t]*${D}[ \\t]*([\\s\\S]+)$`));
  // "**The museum** — rebuilt in 1998 — opens at nine": a subject and an aside, not a name.
  const subject = item && !item[1].trim() && HAS.test(sentences(item[3], lang)[0]);
  if (item && !subject && (/[-*+\d]/.test(item[1]) || item[2].startsWith('**'))) {
    const [, lead, head, body] = item;
    const bold = head.startsWith('**');
    const plain = head.replace(/\*\*/g, '').trim();
    const clause = !bold && (lang === 'ko' ? koEnds(plain) : lang === 'ja' ? jaEnds(plain) : lang === 'zh' ? [...plain].length > 18
      : IMPERATIVE.test(plain) || SUBJECTS.test(plain) || plain.split(/\s+/).length > 8);
    if (!clause && balanced(head) && !/[：:]$/u.test(plain)) { s = `${lead}${head.trimEnd()}${colon}${body}`; say(note, '목록 이름'); }
  }

  s = sentences(s, lang).map((x) => sentence(x, lang, note)).join('');
  s = s.replace(/\u0000(\d+)\u0000/gu, (_, i) => kept[Number(i)]);
  if (wordsOf(s) !== wordsOf(text)) { say(note, '낱말 어긋남'); return text; }
  return s;
}

/** The paragraphs, list items, headings and quotes of a Markdown body, by line. */
function blocks(lines) {
  const out = [];
  let fence = false, cur = null;
  const flush = () => { if (cur) out.push(cur); cur = null; };
  lines.forEach((l, i) => {
    if (/^\s*```/.test(l)) { flush(); fence = !fence; return; }
    if (fence || !l.trim() || /^\s*(?:\||<|#)/.test(l)) { flush(); return; } // headings are titles: left alone
    if (/^\s*(?:(?:[-*+]|\d+[.)])\s+|>)/.test(l)) { flush(); cur = [i, i]; return; }
    if (cur) cur[1] = i; else cur = [i, i];
  });
  flush();
  return out;
}

/**
 * A Markdown body without its long dashes. A paragraph written over several
 * lines is only touched when its line breaks can stay where they are.
 */
export function dashBody(body, lang, note) {
  if (typeof body !== 'string' || !HAS.test(body)) return body;
  const nl = body.includes('\r\n') ? '\r\n' : '\n';
  const lines = body.split(/\r?\n/);
  for (const [from, to] of blocks(lines)) {
    for (let i = from; i <= to; i++) {
      // A dash at either end of a line belongs to the lines around it.
      if (HAS.test(lines[i]) && !/^\s*[—―]|[—―]\s*$/u.test(lines[i])) lines[i] = dashLine(lines[i], lang, note);
    }
  }
  return lines.join(nl);
}

/** The prose fields of a guide or a translation: { description, quickAnswer, faq } → only those that change. */
export function dashFields(d, lang, note) {
  const out = {};
  for (const k of ['description', 'quickAnswer']) {
    const v = dashLine(d?.[k], lang, note);
    if (v !== d?.[k]) out[k] = v;
  }
  if (Array.isArray(d?.faq)) {
    const faq = d.faq.map((f) => (f && typeof f === 'object' ? { ...f, q: dashLine(f.q, lang, note), a: dashLine(f.a, lang, note) } : f));
    if (JSON.stringify(faq) !== JSON.stringify(d.faq)) out.faq = faq;
  }
  return out;
}

// Names, titles and technical values: a dash there may be part of the name.
const NOT_PROSE = /^(?:lang|slug|srcHash|sourceHash|sourceText|title|name|h1|metaTitle|eyebrow|label|countryHeading|breadcrumbName|lastUpdated|source|credit|url|q)$/;

/** Every prose string inside a translation's frontmatter object, names and titles left alone. */
export function dashDeep(v, lang, key = '') {
  if (typeof v === 'string') return NOT_PROSE.test(key) ? v : dashLine(v, lang);
  if (Array.isArray(v)) return v.map((x) => dashDeep(x, lang, key));
  if (v && typeof v === 'object' && !(v instanceof Date)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dashDeep(x, lang, k)]));
  return v;
}
