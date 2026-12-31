---
city: Tokyo
country: Japan
days: 5
title: '5-day Tokyo itinerary: temples, towers, gardens and hidden cafés'
description: See Tokyo from its towers, wander through Asakusa and try the food stalls in Tsukiji before an afternoon of digital art in Toyosu. Spend an afternoon by the ponds at Shinjuku Gyoen and an evening in the tiny bars of Golden-Gai. On your last day, have coffee in Sangenjaya, browse the bookshelves in Daikanyama and walk to Ebisu for a drink.
quickAnswer: On day one, visit Zojo-ji and Tokyo Tower before heading to Shibuya. On day two, walk from Tokyo Skytree to Senso-ji, then take public transport to Ameyoko market. On the third morning, walk from Hamarikyu Gardens to Tsukiji Outer Market and spend the afternoon at teamLab Planets. Spend the fourth morning at Meiji Jingu and Yoyogi Park, the afternoon at Shinjuku Gyoen and the evening in Golden-Gai. On your last day, have coffee in Sangenjaya, browse the bookshop in Daikanyama and walk to Ebisu for a drink.
pubDate: '2026-09-22T00:58:38.905Z'
stopsHash: 11bd99edd6b67748b9a97f4d6a025b7e13294ec1
faq:
  - q: How much walking should I expect over five days in Tokyo?
    a: Each day combines walking with public transport. It's a five-minute walk from Zojo-ji to Tokyo Tower and 14 minutes from Meiji Jingu to Yoyogi Park. On day three, walk 15 minutes from Hamarikyu Gardens to Tsukiji, then take public transport to Toyosu.
  - q: Which journeys are worth taking public transport for?
    a: Walk between nearby sights. For longer journeys, such as Tokyo Tower to Shibuya Crossing or Tsukiji Outer Market to teamLab Planets, take public transport.
  - q: Should I visit popular spots like Tokyo Skytree or teamLab Planets early?
    a: Visit Tokyo Skytree in the morning before the midday crowds build. Weekday mornings are quieter at teamLab Planets too, but an afternoon visit gives you time for Tsukiji while the queues are shorter. Book timed tickets for both online in advance.
  - q: What can I do if it rains?
    a: If it's too wet to walk around the gardens, shrines or markets, check the plan for the day. It lists an indoor alternative wherever one is available.
  - q: Will I spend each day in just one part of Tokyo?
    a: No. On day one you'll go from Minato City to Shibuya, and on day four you'll spend the morning in Shibuya before heading to Shinjuku for the afternoon and evening.
itinerary:
  - label: Zojo-ji, Tokyo Tower and an evening in Tomigaya
    intro: Spend the morning at Zojo-ji, the temple right beside Tokyo Tower. In the afternoon, walk over to the tower for the city views, then take public transport to Shibuya Crossing. From the crossing, walk 19 minutes to Tomigaya for an evening coffee or cocktail at a Nordic café-bar.
    stops:
      - slug: tokyo-zojo-ji
        slot: morning
        why: Come early in the morning, before the crowds arrive, to see the main hall with Tokyo Tower rising beside it. The wooden Sanmon gate is covered up for restoration until November 2032. Allow 45 minutes to walk around the temple grounds and see the rows of Jizo statues.
        dwellMin: 45
        walkToNext:
          km: 0.4
          minutes: 5
          transit: false
      - slug: tokyo-tokyo-tower
        slot: afternoon
        why: It's a five-minute walk from Zojo-ji to the tower you saw from the temple. Head up to the Main Deck or Top Deck for an afternoon view across Tokyo before travelling to Shibuya.
        dwellMin: 75
        walkToNext:
          km: 5.3
          minutes: null
          transit: true
      - slug: tokyo-shibuya-crossing
        slot: afternoon
        why: After seeing Tokyo from above, join the streams of pedestrians outside Shibuya Station's Hachiko Exit. Half an hour this afternoon gives you time to cross a few times and take photos.
        dwellMin: 30
        walkToNext:
          km: 1.4
          minutes: 19
          transit: false
      - slug: tokyo-fuglen-tokyo
        slot: evening
        why: Walk 19 minutes from Shibuya Crossing to Fuglen Tokyo for an evening coffee or cocktail. Take a seat among the Norwegian furniture from the 1940s to the 1970s.
        dwellMin: 90
        walkToNext: null
    rainSwapSlug: tokyo-ise-sueyoshi
  - label: Skytree, Senso-ji and market alleys
    intro: Spend the morning looking out over Tokyo from Skytree. It's a 24-minute walk to Senso-ji in Asakusa, where you can browse the shops along Nakamise-dori on your way to the main hall this afternoon. In the evening, take public transport to Ameyoko market and explore the alleys between Ueno and Okachimachi.
    stops:
      - slug: tokyo-tokyo-skytree
        slot: morning
        why: Book a morning ticket online to see Tokyo from the Tembo Deck at 350 metres or the Tembo Galleria at 450 metres. At weekends the crowds build around midday.
        dwellMin: 90
        walkToNext:
          km: 1.8
          minutes: 24
          transit: false
      - slug: tokyo-senso-ji
        slot: afternoon
        why: From Skytree, walk to Asakusa and follow Nakamise-dori towards the main hall of Senso-ji. Nearly two hours this afternoon leaves time to see the Five-Story Pagoda as well.
        dwellMin: 105
        walkToNext:
          km: 2.7
          minutes: null
          transit: true
      - slug: tokyo-ameyoko-market
        slot: evening
        why: Turn down the side alleys between Ueno and Okachimachi stations this evening. Alongside the seafood and dried snacks, you'll find trainers and army surplus for sale.
        dwellMin: 83
        walkToNext: null
    rainSwapSlug: tokyo-tokyo-national-museum
  - label: Bayside gardens, Tsukiji stalls and digital art
    intro: Start with a morning walk through Hamarikyu Gardens on Tokyo Bay. From there it's a 15-minute walk to Tsukiji Outer Market, where you can try a few stalls before the midday rush. Spend the afternoon barefoot among the water and light installations at teamLab Planets in Toyosu.
    stops:
      - slug: tokyo-hamarikyu-gardens
        slot: morning
        why: Walk through this former shogun's garden on Tokyo Bay before heading to Tsukiji. A morning visit gets you ahead of the midday crowds at weekends.
        dwellMin: 75
        walkToNext:
          km: 1.1
          minutes: 15
          transit: false
      - slug: tokyo-fish-market-tsukiji-outer-market
        slot: morning
        why: After your garden walk, try freshly cut sashimi or a grilled skewer at the market stalls. Arriving in the morning gives you time to browse before the lunchtime queues build.
        dwellMin: 105
        walkToNext:
          km: 3.2
          minutes: null
          transit: true
      - slug: tokyo-teamlab-planets-tokyo-dmm
        slot: afternoon
        why: Book an afternoon slot in Toyosu so you can enjoy the market in the morning. You'll wade barefoot through the water and light installations, so wear shorts or trousers you can roll up.
        dwellMin: 105
        walkToNext: null
    rainSwapSlug: tokyo-smith-wollensky
  - label: From the shrine forest to Shinjuku's bar alleys
    intro: Follow the gravel path through the woods at Meiji Jingu, then spend the rest of the morning in neighbouring Yoyogi Park. Head to Shinjuku for an afternoon among the gardens and ponds of Shinjuku Gyoen. In the evening, walk to the narrow lanes of Shinjuku Golden-Gai and pick a tiny bar for a drink.
    stops:
      - slug: tokyo-meiji-jingu
        slot: morning
        why: Pass beneath the wooden torii and follow the gravel approach through the forest to the main hall. An early start lets you walk the path before the midday crowds arrive.
        dwellMin: 75
        walkToNext:
          km: 1
          minutes: 14
          transit: false
      - slug: tokyo-yoyogi-park
        slot: morning
        why: The lawns of Yoyogi Park are just a short walk from Meiji Jingu. Spend the rest of the morning here before heading to Shinjuku, with more room to spread out on weekdays.
        dwellMin: 90
        walkToNext:
          km: 2.8
          minutes: null
          transit: true
      - slug: tokyo-shinjuku-gyoen-national-garden
        slot: afternoon
        why: With two and a half hours this afternoon, you can wander from the formal French gardens to the English landscape garden and the ponds of the Japanese garden before heading to Golden-Gai.
        dwellMin: 150
        walkToNext:
          km: 1.4
          minutes: 19
          transit: false
      - slug: tokyo-shinjuku-golden-gai
        slot: evening
        why: Most of the tiny bars along these narrow alleys serve drinks in the evening. Walk over from Shinjuku Gyoen and find a seat before the late-night weekend crowds arrive.
        dwellMin: 90
        walkToNext: null
    rainSwapSlug: tokyo-vannelli-coffee
  - label: Morning coffee in Sangenjaya to drinks in Ebisu
    intro: Ease into the morning at Samaa, a small Indonesian-Japanese café in Sangenjaya. Spend the afternoon browsing Tsutaya Books Daikanyama, then walk to Ebisu for an evening drink made with wild Japanese plants at Bar Satoyama Spirits Tokyo.
    stops:
      - slug: tokyo-samaa-samaa
        slot: morning
        why: Start the last morning with a Super Milk Brew or a Jamu Shot made with turmeric and spices. This small café occupies a renovated building in Sangenjaya that's about 70 years old.
        dwellMin: 90
        walkToNext:
          km: 4
          minutes: null
          transit: true
      - slug: tokyo-tsutaya-books-daikanyama
        slot: afternoon
        why: Spend an hour and a half this afternoon browsing the shelves across three buildings or settling into the café with a stack of magazines. Ebisu is a short walk away when you're ready for a drink.
        dwellMin: 90
        walkToNext:
          km: 1
          minutes: 13
          transit: false
      - slug: tokyo-bar-satoyama-spirits-tokyo
        slot: evening
        why: In Ebisu, try a drink flavoured with wild herbs, roots and bark gathered in Japan. Book ahead for the evening as the bar has just 30 seats.
        dwellMin: 90
        walkToNext: null
    rainSwapSlug: tokyo-oxomoco
aiGenerated: true
draft: false
updatedDate: '2026-12-24T19:08:23.311Z'
---

