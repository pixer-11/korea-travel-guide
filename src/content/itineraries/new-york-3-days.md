---
city: New York
country: United States
days: 3
title: 'New York in 3 Days: Rockefeller Center, Times Square, and the Harbor'
description: Spend three days in New York taking in Times Square and the views from Rockefeller Center, exploring the Met and the American Museum of Natural History, and sailing out to the Statue of Liberty before an evening at Strand Bookstore.
quickAnswer: Start at Times Square, head up Top of The Rock and spend the first afternoon at the Met after coffee on Madison Avenue. On day two, browse Chelsea Market, lunch at Ci Siamo and explore the American Museum of Natural History before seeing the Times Square Ball. Take the ferry to the Statue of Liberty on the last morning, then visit Castle Clinton and One World Observatory before an evening among the shelves at Strand.
pubDate: '2026-08-06T10:30:55.898Z'
stopsHash: 3b52be7aa1f45c8bda66559d0bd0f62e4990243e
faq:
  - q: How much walking should I expect over three days in New York?
    a: Wear comfortable shoes for the museum galleries and the walks between sights. You'll also use public transport each day, including from Midtown to the Upper East Side on day one and from One World Observatory to Strand Bookstore on day three.
  - q: Should I book tickets in advance?
    a: Yes. Book timed tickets for Top of The Rock and One World Observatory, and reserve the Statue of Liberty ferry weeks ahead, especially for pedestal or crown access. Reserve a table at Ci Siamo as early as you can.
  - q: When should I go to avoid the crowds?
    a: Visit Times Square and Top of The Rock in the morning before the crowds build. Chelsea Market is quieter in the morning too. For the Statue of Liberty, an early weekday ferry means shorter queues and good light for photos.
  - q: Will I be exploring one neighbourhood each day or travelling across the city?
    a: You'll cross several neighbourhoods each day. Go from Times Square to the Upper East Side on day one, from Chelsea to the natural history museum and back to Times Square on day two, and from the harbour to Broadway on day three.
  - q: How much time should I allow for the museums and the Statue of Liberty?
    a: Allow two and a half hours for the Met and three hours for the American Museum of Natural History. The Statue of Liberty takes about three and a half hours from the security check to the boat back, and longer if you also get off at Ellis Island.
itinerary:
  - label: Times Square, skyline views and the Met
    intro: See the screens of Times Square before the crowds arrive, then walk to Top of The Rock for a morning view of the skyline. In the afternoon, stroll past the pools of the Channel Gardens and head to Madison Avenue for coffee. Finish with two and a half hours at the Met.
    stops:
      - slug: new-york-times-square
        slot: morning
        why: Stand where Broadway meets Seventh Avenue and take in the wall of screens. An early visit gives you room to look around before the pavements fill up.
        dwellMin: 60
        walkToNext:
          km: 0.7
          minutes: 9
          transit: false
      - slug: new-york-top-of-the-rock
        slot: morning
        why: A short walk from Times Square takes you to Rockefeller Center. Head up to the observation decks on floors 67 to 70 for skyline views before the afternoon crowds arrive.
        dwellMin: 75
        walkToNext:
          km: 0.2
          minutes: 3
          transit: false
      - slug: new-york-the-channel-gardens
        slot: afternoon
        why: Back at street level, follow the row of six pools between Fifth Avenue and the sunken plaza. Take a look at what's in bloom in the flowerbeds along the way.
        dwellMin: 30
        walkToNext:
          km: 2.3
          minutes: null
          transit: true
      - slug: new-york-ralph-s-coffee
        slot: afternoon
        why: Stop for a cappuccino or coffee ice cream inside the Madison Avenue flagship. It's a chance to rest your feet before walking to the Met.
        dwellMin: 30
        walkToNext:
          km: 1.2
          minutes: 15
          transit: false
      - slug: new-york-the-metropolitan-museum-of-art
        slot: afternoon
        why: With two and a half hours this afternoon, choose a couple of wings to explore at leisure. You could go from Egyptian temple stones to Rembrandt's self-portraits.
        dwellMin: 150
        walkToNext: null
    rainSwapSlug: new-york-ocean-prime
  - label: Chelsea Market, dinosaurs and the Times Square Ball
    intro: Browse the bakeries and food stalls at Chelsea Market in the morning, then walk to Ci Siamo in Manhattan West for lunch. Spend the afternoon at the American Museum of Natural History. In the evening, head back to Times Square and look up above the screens for the ball.
    stops:
      - slug: new-york-chelsea-market
        slot: morning
        why: Wander through the old biscuit factory while the covered passage is still quiet in the morning. The bakeries and food stalls are good for a bite before the walk to lunch.
        dwellMin: 60
        walkToNext:
          km: 1.7
          minutes: 22
          transit: false
      - slug: new-york-city-ci-siamo
        slot: lunch
        why: After the walk from Chelsea Market, sit down to a plate of Rigatoni Alla Gricia at this Italian restaurant in Manhattan West. Book your table as far ahead as you can.
        dwellMin: 60
        walkToNext:
          km: 5
          minutes: null
          transit: true
      - slug: new-york-american-museum-of-natural-history
        slot: afternoon
        why: Look for the rearing Barosaurus in the rotunda, then head for the dinosaur halls. Set aside three hours after lunch, preferably on a weekday when the galleries are quieter.
        dwellMin: 180
        walkToNext:
          km: 3.9
          minutes: null
          transit: true
      - slug: new-york-times-square-ball
        slot: evening
        why: This evening, look above the illuminated screens of One Times Square for the ball that drops on New Year's Eve. You can see it from the street without a ticket.
        dwellMin: 30
        walkToNext: null
    rainSwapSlug: new-york-balthazar
  - label: From New York Harbor to Broadway's bookshelves
    intro: Take a morning ferry from Battery Park to the Statue of Liberty. Back on the waterfront, explore Castle Clinton and walk to One World Observatory for an afternoon view over the city. Spend the evening browsing the shelves at Strand Bookstore on Broadway.
    stops:
      - slug: new-york-statue-of-liberty
        slot: morning
        why: Take an early ferry from Battery Park to see the statue on Liberty Island. Weekday mornings bring shorter queues and soft light for photographs.
        dwellMin: 210
        walkToNext:
          km: 3.7
          minutes: null
          transit: true
      - slug: new-york-castle-clinton-national-monument
        slot: afternoon
        why: Back from the ferry, take half an hour to explore the waterside fort at the southern tip of Battery Park before walking to One World Observatory.
        dwellMin: 30
        walkToNext:
          km: 1.4
          minutes: 19
          transit: false
      - slug: new-york-one-world-observatory
        slot: afternoon
        why: After the walk from Castle Clinton, ride the high-speed lift to floors 100 to 102 of One World Trade Center for an afternoon view over the city.
        dwellMin: 105
        walkToNext:
          km: 3.8
          minutes: null
          transit: true
      - slug: new-york-strand-bookstore
        slot: evening
        why: End the evening on Broadway with an hour to browse Strand's eighteen miles of shelves. Weekdays tend to be quieter than weekends.
        dwellMin: 60
        walkToNext: null
    rainSwapSlug: null
aiGenerated: true
draft: false
updatedDate: '2026-12-24T19:08:23.311Z'
---

