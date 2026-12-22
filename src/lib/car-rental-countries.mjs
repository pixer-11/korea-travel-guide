// Where our car-rental partner (Localrent) has cars. The card is one link to
// its home page, so in a country it does not serve a reader could only find
// that out after leaving us. Checked 2026-12-22 by opening
// localrent.com/en/<country>/ for each: 200 or "Page not found".
// A new country must be put in one list or the other (the test insists).
export const CAR_RENTAL_YES = ['South Korea', 'United States', 'Thailand', 'France', 'Italy', 'China', 'Spain', 'Vietnam', 'United Arab Emirates', 'Indonesia', 'Malaysia', 'India', 'Philippines', 'Turkey', 'Uzbekistan', 'Australia', 'United Kingdom', 'Germany', 'Mexico', 'Georgia', 'New Zealand', 'Argentina', 'Egypt', 'Kazakhstan'];
export const CAR_RENTAL_NO = ['Japan', 'Taiwan', 'Singapore', 'Hong Kong', 'Cambodia', 'Macau', 'Mongolia', 'Canada', 'Peru'];
export const hasCarRental = (country) => !CAR_RENTAL_NO.includes(country);
