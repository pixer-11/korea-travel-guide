import type { Lang } from './ui';

// The words of the trip checklist (components/TripChecklist.astro), here so the
// little sheet beside the newsletter on the home page shows the same list
// (components/ChecklistSheet.astro).
export type Item = [string, string?];
export interface Group { title: string; sub: string; by?: number; items: Item[] }
export const CHECKLIST: Record<Lang, {
  metaTitle: string; metaDesc: string; eyebrow: string; h1a: string; h1b: string; h1c: string; dek: string;
  depart: string; dest: string; destPh: string; by: string; byBlank: string; printBtn: string; reset: string;
  nlHeading: string; nlDek: string; nlCta: string; bandLead: string; bandEss: string; bandClosed: string; bandEsim: string; bandBye: string;
  groups: Group[];
}> = {
  en: {
    metaTitle: 'Free trip-planning checklist',
    metaDesc: 'A practical, printable travel checklist: what to do 3 months out, 1 week out, what to pack, and what to do on arrival. Free from Wander Atlas.',
    eyebrow: 'Wander Atlas · Free trip checklist',
    h1a: 'From three months out', h1b: 'to landing day', h1c: ', on one sheet',
    dek: 'Enter your departure date and each stage gets its own deadline. Tick things off as you go.',
    depart: 'Departure', dest: 'Destination', destPh: 'Where to?', by: 'do by {d}', byBlank: 'do by ____ / ____',
    printBtn: 'Print / Save as PDF', reset: 'Clear ticks',
    nlHeading: 'Get the checklist, plus one useful guide a week',
    nlDek: 'Enter your email and confirm. The full checklist is above to print or save anytime. No spam, unsubscribe in one click.',
    nlCta: 'Send me the checklist',
    bandLead: 'Visa, transport and emergency numbers by country, what is closed on your dates, and eSIM comparisons:',
    bandEss: 'Country essentials', bandClosed: 'What’s closed on my dates', bandEsim: 'eSIM guides', bandBye: 'Safe travels!',
    groups: [
      { title: '2–3 months before', sub: 'Documents and big bookings', by: 60, items: [['Check passport validity', 'many countries require 6+ months'], ['Research visa / entry rules and apply early if needed'], ['Set a rough budget and start watching flight prices'], ['Book flights and the first few nights of accommodation'], ['Check recommended / required vaccinations']] },
      { title: '1 month before', sub: 'Insurance, tickets, backups', by: 30, items: [['Book the big-ticket tours and skip-the-line tickets'], ['Sort travel insurance', 'medical + trip cancellation'], ['Make copies of passport, tickets and bookings', 'one in the cloud + one printed'], ['Tell your bank you’re traveling; check card foreign-transaction fees'], ['Download offline maps and a translation app']] },
      { title: '1 week before', sub: 'Connection, money, packing', by: 7, items: [['Buy an eSIM or check roaming', 'so you land connected'], ['Get some local currency / confirm your cards work abroad'], ['Check the weather and finalize packing'], ['Confirm airport transfers and check-in times'], ['Share your itinerary with someone at home']] },
      { title: 'Carry-on essentials', sub: 'In your bag on the day', items: [['Passport, boarding passes, booking confirmations'], ['Phone, charger, power bank, plug adapter', 'power banks go in the cabin, never in checked bags'], ['Medications + a small first-aid kit'], ['A change of clothes and basic toiletries', 'in case your checked bag arrives late'], ['Payment cards + a little cash']] },
      { title: 'On arrival', sub: 'From the airport to your bed', items: [['Activate your eSIM / connect to Wi-Fi'], ['Leave the airport by pre-booked transfer or official taxi'], ['Save your accommodation’s address in the local language', 'to show a taxi driver as it is'], ['Note local emergency numbers and your embassy'], ['Get a transit card and learn one or two key phrases']] },
    ],
  },
  ko: {
    metaTitle: '무료 여행 준비 체크리스트',
    metaDesc: '실용적이고 인쇄 가능한 여행 체크리스트. 3개월 전, 1주일 전 할 일, 짐 싸기, 도착 후 할 일까지. Wander Atlas가 무료로 드립니다.',
    eyebrow: 'Wander Atlas · 무료 여행 준비 체크리스트',
    h1a: '떠나기 3개월 전부터', h1b: '도착한 날까지', h1c: ', 한 장으로',
    dek: '출발일을 넣으면 단계마다 마감일이 채워집니다. 하나씩 체크하세요.',
    depart: '출발일', dest: '여행지', destPh: '어디로 가세요?', by: '{d}까지', byBlank: '____ / ____ 까지',
    printBtn: '인쇄 / PDF로 저장', reset: '체크 지우기',
    nlHeading: '체크리스트와 매주 쓸모 있는 가이드 한 편 받기',
    nlDek: '이메일을 남기고 확인만 하면 됩니다. 전체 체크리스트는 위에서 언제든 인쇄하거나 저장할 수 있어요. 스팸 없이, 클릭 한 번으로 구독 취소.',
    nlCta: '체크리스트 보내주세요',
    bandLead: '나라별 비자·교통·응급 번호, 내 날짜에 닫는 곳, eSIM 비교는 여기서:',
    bandEss: '나라별 필수정보', bandClosed: '내 날짜에 뭐가 닫나', bandEsim: 'eSIM 가이드', bandBye: '즐거운 여행 되세요!',
    groups: [
      { title: '2~3개월 전', sub: '서류와 큰 예약', by: 60, items: [['여권 유효기간 확인', '많은 나라가 6개월 이상 요구'], ['비자·입국 규정 확인, 필요하면 일찍 신청'], ['대략적인 예산 정하고 항공권 가격 살피기'], ['항공권과 처음 며칠 숙소 예약'], ['권장·필수 예방접종 확인']] },
      { title: '1개월 전', sub: '보험·티켓·백업', by: 30, items: [['인기 투어와 우선입장 티켓 예약'], ['여행자 보험 준비', '의료 + 여행 취소'], ['여권·티켓·예약 사본 만들기', '클라우드 한 부 + 인쇄 한 부'], ['카드사에 여행 알리고 해외 결제 수수료 확인'], ['오프라인 지도와 번역 앱 다운로드']] },
      { title: '1주일 전', sub: '연결·돈·짐', by: 7, items: [['eSIM 구매 또는 로밍 확인', '도착하자마자 연결되도록'], ['현지 통화 조금 준비 / 해외에서 카드 되는지 확인'], ['날씨 확인하고 짐 싸기 마무리'], ['공항 이동편과 체크인 시간 확인'], ['집에 있는 사람에게 일정 공유']] },
      { title: '기내 필수품', sub: '출발 당일 가방에', items: [['여권, 탑승권, 예약 확인서'], ['휴대폰, 충전기, 보조배터리, 플러그 어댑터', '보조배터리는 기내 반입만 가능'], ['상비약 + 간단한 구급 키트'], ['갈아입을 옷과 기본 세면도구', '위탁 수하물이 늦게 올 때를 대비'], ['결제 카드 + 약간의 현금']] },
      { title: '도착 후', sub: '공항에서 숙소까지', items: [['eSIM 활성화 / Wi-Fi 연결'], ['예약한 이동편이나 공식 택시로 공항에서 이동'], ['숙소 주소를 현지 언어로 저장', '택시 기사에게 그대로 보여줄 수 있게'], ['현지 긴급 전화번호와 대사관 확인'], ['교통카드 사고 핵심 표현 한두 개 익히기']] },
    ],
  },
  ja: {
    metaTitle: '無料の旅行準備チェックリスト',
    metaDesc: '実用的で印刷できる旅行チェックリスト。3か月前、1週間前にやること、荷造り、到着後にやることまで。Wander Atlasが無料でお届け。',
    eyebrow: 'Wander Atlas · 無料の旅行準備チェックリスト',
    h1a: '出発3か月前から', h1b: '到着の日まで', h1c: '、1枚で',
    dek: '出発日を入れると、段階ごとの期限が自動で入ります。ひとつずつチェックしましょう。',
    depart: '出発日', dest: '行き先', destPh: 'どこへ行きますか？', by: '{d}まで', byBlank: '____ / ____ まで',
    printBtn: '印刷 / PDFで保存', reset: 'チェックを消す',
    nlHeading: 'チェックリストと毎週の役立つガイドを受け取る',
    nlDek: 'メールを入力して確認するだけです。全チェックリストは上にあり、いつでも印刷・保存できます。スパムなし、ワンクリックで解除。',
    nlCta: 'チェックリストを送ってください',
    bandLead: '国別のビザ・交通・緊急番号、旅の日付に閉まる場所、eSIMの比較はこちら：',
    bandEss: '国別の基本情報', bandClosed: '旅の日付に閉まるもの', bandEsim: 'eSIMガイド', bandBye: 'よいご旅行を！',
    groups: [
      { title: '2〜3か月前', sub: '書類と大きな予約', by: 60, items: [['パスポートの有効期限を確認', '6か月以上を求める国が多い'], ['ビザ・入国規則を調べ、必要なら早めに申請'], ['おおよその予算を決め、航空券の価格を見始める'], ['航空券と最初の数泊の宿を予約'], ['推奨・必須の予防接種を確認']] },
      { title: '1か月前', sub: '保険・チケット・控え', by: 30, items: [['人気ツアーや優先入場チケットを予約'], ['旅行保険を手配', '医療＋旅行キャンセル'], ['パスポート・チケット・予約の控えを用意', 'クラウドに1部＋印刷で1部'], ['カード会社に旅行を伝え、海外取引手数料を確認'], ['オフライン地図と翻訳アプリをダウンロード']] },
      { title: '1週間前', sub: '通信・お金・荷物', by: 7, items: [['eSIM購入かローミングを確認', '到着後すぐ接続できるように'], ['現地通貨を少し用意／海外でカードが使えるか確認'], ['天気を確認して荷造りを仕上げる'], ['空港送迎とチェックイン時刻を確認'], ['自宅の誰かに旅程を共有']] },
      { title: '機内持ち込みの必需品', sub: '出発当日のかばんに', items: [['パスポート、搭乗券、予約確認書'], ['スマホ、充電器、モバイルバッテリー、変換プラグ', 'モバイルバッテリーは機内持ち込みのみ'], ['常備薬＋簡単な救急セット'], ['着替えと基本の洗面用具', '預け荷物が遅れて届くときのために'], ['決済カード＋少しの現金']] },
      { title: '到着後', sub: '空港から宿まで', items: [['eSIMを有効化／Wi-Fiに接続'], ['予約した送迎か公式タクシーで空港から移動'], ['宿の住所を現地の言語で保存', 'タクシーの運転手にそのまま見せられるように'], ['現地の緊急番号と大使館を控える'], ['交通カードを買い、キーフレーズを1〜2個覚える']] },
    ],
  },
  es: {
    metaTitle: 'Checklist gratis para planificar tu viaje',
    metaDesc: 'Una checklist de viaje práctica e imprimible: qué hacer 3 meses antes, 1 semana antes, qué llevar y qué hacer al llegar. Gratis, de Wander Atlas.',
    eyebrow: 'Wander Atlas · Checklist de viaje gratis',
    h1a: 'Desde tres meses antes', h1b: 'hasta el día de llegada', h1c: ', en una hoja',
    dek: 'Pon tu fecha de salida y cada etapa tendrá su propio plazo. Ve marcando a medida que avanzas.',
    depart: 'Salida', dest: 'Destino', destPh: '¿Adónde vas?', by: 'antes del {d}', byBlank: 'antes del ____ / ____',
    printBtn: 'Imprimir / Guardar como PDF', reset: 'Borrar marcas',
    nlHeading: 'Consigue la checklist, y una guía realmente útil cada semana',
    nlDek: 'Deja tu correo y confirma: la checklist completa está arriba para imprimir o guardar cuando quieras. Sin spam, cancela con un clic.',
    nlCta: 'Envíame la checklist',
    bandLead: 'Visados, transporte y números de emergencia por país, qué cierra en tus fechas y comparativas de eSIM:',
    bandEss: 'Lo esencial por país', bandClosed: 'Qué cierra en mis fechas', bandEsim: 'Guías de eSIM', bandBye: '¡Buen viaje!',
    groups: [
      { title: '2–3 meses antes', sub: 'Documentos y grandes reservas', by: 60, items: [['Comprueba la validez del pasaporte', 'muchos países exigen 6+ meses'], ['Infórmate sobre visados y normas de entrada, y solicítalos pronto si hace falta'], ['Fija un presupuesto aproximado y vigila los precios de los vuelos'], ['Reserva los vuelos y las primeras noches de alojamiento'], ['Comprueba las vacunas recomendadas u obligatorias']] },
      { title: '1 mes antes', sub: 'Seguro, entradas, copias', by: 30, items: [['Reserva los tours importantes y las entradas sin colas'], ['Contrata un seguro de viaje', 'médico + cancelación'], ['Haz copias del pasaporte, billetes y reservas', 'una en la nube + una impresa'], ['Avisa a tu banco de que viajas; revisa las comisiones en el extranjero'], ['Descarga mapas sin conexión y una app de traducción']] },
      { title: '1 semana antes', sub: 'Conexión, dinero, maleta', by: 7, items: [['Compra una eSIM o revisa el roaming', 'para aterrizar conectado'], ['Consigue algo de moneda local / confirma que tus tarjetas funcionan fuera'], ['Mira el tiempo y termina la maleta'], ['Confirma los traslados al aeropuerto y las horas de facturación'], ['Comparte tu itinerario con alguien en casa']] },
      { title: 'Equipaje de mano', sub: 'En tu bolsa el día de salida', items: [['Pasaporte, tarjetas de embarque, confirmaciones de reserva'], ['Móvil, cargador, batería externa, adaptador de enchufe', 'la batería externa va en cabina, nunca facturada'], ['Medicamentos + un pequeño botiquín'], ['Una muda de ropa y artículos de aseo básicos', 'por si tu maleta facturada llega tarde'], ['Tarjetas de pago + algo de efectivo']] },
      { title: 'Al llegar', sub: 'Del aeropuerto a tu alojamiento', items: [['Activa tu eSIM / conéctate al Wi-Fi'], ['Sal del aeropuerto con un traslado reservado o un taxi oficial'], ['Guarda la dirección de tu alojamiento en el idioma local', 'para enseñársela tal cual al taxista'], ['Anota los números de emergencia locales y tu embajada'], ['Consigue una tarjeta de transporte y aprende una o dos frases clave']] },
    ],
  },
  zh: {
    metaTitle: '免费旅行规划清单',
    metaDesc: '实用、可打印的旅行清单：出发前三个月、一周该做什么，如何打包，以及抵达后要做什么。Wander Atlas 免费提供。',
    eyebrow: 'Wander Atlas · 免费旅行准备清单',
    h1a: '从出发前三个月', h1b: '到抵达当天', h1c: '，一页搞定',
    dek: '填上出发日期，每个阶段的截止日会自动算好。一项一项打勾吧。',
    depart: '出发日期', dest: '目的地', destPh: '要去哪里？', by: '{d} 前', byBlank: '____ / ____ 前',
    printBtn: '打印 / 存为 PDF', reset: '清除勾选',
    nlHeading: '领取清单，外加每周一篇实用指南',
    nlDek: '留下邮箱并确认即可。完整清单就在上方，随时可打印或保存。绝无垃圾邮件，一键退订。',
    nlCta: '把清单发给我',
    bandLead: '各地签证、交通和紧急电话，你的日期里哪些地方关门，以及 eSIM 比较：',
    bandEss: '各地旅行须知', bandClosed: '我的日期哪里关门', bandEsim: 'eSIM 指南', bandBye: '旅途平安！',
    groups: [
      { title: '出发前 2–3 个月', sub: '证件和大额预订', by: 60, items: [['检查护照有效期', '许多国家要求 6 个月以上'], ['了解签证／入境规定，必要时尽早申请'], ['定个大致预算，开始留意机票价格'], ['预订机票和最初几晚的住宿'], ['确认建议／必需的疫苗接种']] },
      { title: '出发前 1 个月', sub: '保险、门票、备份', by: 30, items: [['预订热门团和免排队景点门票'], ['办好旅行保险', '医疗＋行程取消'], ['备份护照、机票和预订', '云端一份＋纸质一份'], ['告知银行你要出行；查看卡片的境外交易手续费'], ['下载离线地图和翻译应用']] },
      { title: '出发前 1 周', sub: '网络、钱、行李', by: 7, items: [['购买 eSIM 或确认漫游', '落地即联网'], ['准备一些当地货币／确认卡片在境外可用'], ['查看天气，完成打包'], ['确认机场接送和值机时间'], ['把行程分享给家里的人']] },
      { title: '随身必备', sub: '出发当天放进包里', items: [['护照、登机牌、预订确认单'], ['手机、充电器、充电宝、转换插头', '充电宝只能随身携带，不能托运'], ['常备药＋小型急救包'], ['一套换洗衣物和基本洗漱用品', '以防托运行李晚到'], ['支付卡＋少量现金']] },
      { title: '抵达后', sub: '从机场到住处', items: [['激活 eSIM／连接 Wi-Fi'], ['用预订的接送或正规出租车离开机场'], ['用当地语言保存住宿地址', '可以直接给出租车司机看'], ['记下当地紧急电话和你的使馆'], ['办张交通卡，学一两句关键用语']] },
    ],
  },
};
