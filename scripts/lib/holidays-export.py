"""Nationwide public holidays for one country, as JSON on stdout.

    python scripts/lib/holidays-export.py KR 2026 2027

Why this exists (2026-09-24): holidays came from date.nager.at, whose terms say
"For commercial purposes we require active sponsorship" and forbid using the
data "to publish or operate your own holiday portal". This site carries
affiliate links, so it is commercial. The `holidays` package (vacanza/holidays)
is MIT-licensed, covers all twenty of our countries, and runs offline.

Output rows match what refresh-country-facts.mjs has always stored:
    {"date": "YYYY-MM-DD", "name": <English>, "localName": <country language>}
"""
import json
import sys

import holidays


# The package's default category is "public", which for Hong Kong is the
# statutory list. The GENERAL holidays (what banks, government offices and
# schools close for, and what a traveller means) are "optional" there, and only
# that list has Good Friday and the day after: the switch from Nager.Date on
# 2026-09-24 dropped both (found 2026-10-05). "optional" ALONE, not with
# "public": the union names shared days twice (Easter Monday + the day after
# Tomb-Sweeping Day on 2026-04-06).
# Macau is built the same way: "public" is ten statutory days without
# Christmas or Good Friday; the general holidays are "optional" (2026-10-06).
# Mongolia (MN) stays on the default "public": those are the statutory days
# off (Tsagaan Sar, Naadam, Independence Day ...). Its other category,
# "workday", is commemorative days on which offices stay open (2026-10-11).
# Georgia (GE) has only "public": the Labour Code's days off, with Orthodox
# Christmas on 7 January and Orthodox Easter from Good Friday to Monday
# (2026-10-19).
# New Zealand (NZ) stays on the default "public" with no subdivision: that is
# the eleven national days (Waitangi, Anzac, Matariki ...). Each region adds
# its own Anniversary Day, which a nationwide list cannot carry (2026-10-20).
# Peru (PE) stays on the default "public" with no subdivision: the national
# days off (Holy Week, Independence on 28-29 July, Santa Rosa de Lima ...).
# Cusco's Inti Raymi on 24 June is a local celebration, not a national day
# off, so it is not on this list (2026-10-22).
# Argentina (AR) stays on the default "public" with no subdivision: the national
# feriados (Carnival, 24 March, Malvinas, 25 May, 9 July ...) plus the bridge
# days the government sets each year "con fines turísticos". Provincial days
# such as Salta's Güemes are already national; the rest are not on this list
# (2026-10-25).
# Egypt (EG) stays on the default "public" with no subdivision: Coptic Christmas,
# the revolution and Sinai days, Sham El-Nessim and the Islamic feasts. Days the
# government moves to a Thursday carry "(observed)" and the moon-dependent ones
# "(estimated)", as the UAE's and India's rows already do (2026-11-09).
CATEGORIES = {"HK": ("optional",), "MO": ("optional",)}

# The UK's no-subdivision set is only what all four nations share, which drops
# Easter Monday and the late-summer bank holiday — days England, Wales and
# Northern Ireland all close for (Scotland differs). England is where most UK
# guides are (and the climate city, York); a Scottish reader seeing two extra
# days is the smaller error, and the page already says a holiday is a reason to
# check, not a closure (2026-10-05 audit).
# Canada's no-subdivision set is only the five days every province shares
# (New Year, Good Friday, Canada Day, Labour Day, Christmas), which drops
# Victoria Day, Thanksgiving and Family Day that most provinces close for.
# Ontario (Toronto, Niagara Falls, Ottawa) is where most Canada guides are, as
# England is for the UK; Quebec readers see Victoria Day and Boxing Day instead
# of Saint-Jean-Baptiste, the smaller error (2026-10-21).
SUBDIVS = {"GB": "ENG", "CA": "ON"}


def names(iso2, years, language):
    kw = {"years": years}
    if language:
        kw["language"] = language
    if iso2 in CATEGORIES:
        kw["categories"] = CATEGORIES[iso2]
    if iso2 in SUBDIVS:
        kw["subdiv"] = SUBDIVS[iso2]
    return holidays.country_holidays(iso2, **kw)


def composed(lo, en_list, base_names, english):
    """English for a composed name such as a substitute day: find the plain
    holiday it is built from, translate that, and take the one English name on
    the day that contains it. Thailand's 7 December carries three in-lieu days
    at once, so position cannot tell them apart (2026-09-24)."""
    for base in base_names:
        if base != lo and base in lo:
            en_base = english.tr(base)
            hits = [e for e in en_list if en_base in e]
            if len(hits) == 1:
                return hits[0]
    return lo


# Names the package gets wrong for some years, replaced with one that is true
# every year. Vietnam: when Tết's first day falls on a Saturday, the package
# moves that day off to the working day before New Year's Eve and always calls
# it "29 Tết" — the 29th of the last lunar month. That is only true when the
# month has 30 days. In 2027 it has 29, so 4 February 2027 is the 28th
# (Ministry of Home Affairs notice 11483/TB-BNV; found 2026-12-15). The day is
# a Tết day off whatever its lunar number, so it is named that way.
RELABEL = {
    ("VN", "29 Tết"): ("Lunar New Year Holiday", "Nghỉ Tết Nguyên Đán"),
}

# Taiwan: from 2026 the day before New Year's Eve (小年夜) is a day off too, but
# the package files it under the eve's own name, so 2026 showed two "農曆除夕"
# days (15 and 16 February) and called the 20 February day off "農曆除夕（補假）".
# The DGPA 2026 calendar has 小年夜 on Sunday 15 February with its day off on
# Friday 20 February and 除夕 on 16 February; for 2027 小年夜 is Thursday
# 4 February and 除夕 Friday 5 February (holiday 4-10 February). Found
# 2026-12-16. Both days share one name in the package, so the earlier of two
# consecutive eves is renamed by date, and each observed eve day goes to the
# weekend eve it replaces, in date order (the package moves them forward in
# that order).
TW_EVE = "農曆除夕"
TW_EVE_OBSERVED = "農曆除夕（補假）"
TW_SMALL_EVE = ("Day before Chinese New Year's Eve", "小年夜")
TW_SMALL_EVE_OBSERVED = ("Day before Chinese New Year's Eve (observed)", "小年夜（補假）")


def relabel_taiwan(rows):
    import datetime as _dt
    eves = sorted({r["date"] for r in rows if r["localName"] == TW_EVE})
    small = {d for d in eves
             if (_dt.date.fromisoformat(d) + _dt.timedelta(days=1)).isoformat() in eves}
    weekend_eves = {}
    for d in eves:
        if _dt.date.fromisoformat(d).weekday() >= 5:
            weekend_eves.setdefault(d[:4], []).append(d)
    for r in rows:
        if r["date"] in small and r["localName"] == TW_EVE:
            r["name"], r["localName"] = TW_SMALL_EVE
    seen = {}
    for r in sorted((r for r in rows if r["localName"] == TW_EVE_OBSERVED), key=lambda r: r["date"]):
        y = r["date"][:4]
        i = seen.get(y, 0)
        seen[y] = i + 1
        origins = weekend_eves.get(y, [])
        if i < len(origins) and origins[i] in small:
            r["name"], r["localName"] = TW_SMALL_EVE_OBSERVED
    return rows


def main():
    iso2 = sys.argv[1].upper()
    years = [int(y) for y in sys.argv[2:]]
    local = names(iso2, years, None)
    langs = set(getattr(local, "supported_languages", ()) or ())
    english_lang = next((l for l in ("en_US", "en_GB", "en") if l in langs), None)
    english = names(iso2, years, english_lang) if english_lang else local
    # Every plain holiday name this year, longest first — the pieces a composed
    # name ("<in-lieu prefix> National Day") is built from.
    base_names = sorted({n for d in local.keys() for n in local.get_list(d)}, key=len, reverse=True)
    rows = []
    for day in sorted(local.keys()):
        lo_list = local.get_list(day)
        en_list = english.get_list(day) if english is not local else lo_list
        today = []
        for lo in lo_list:
            # Pair names by TRANSLATION, not by position: each language sorts a
            # shared day's names on its own, so position swapped Italy's
            # 1 November (All Saints' Day beside "Giorno dell'unità nazionale" —
            # caught in review 2026-09-24). tr() maps the source-language name
            # through the package's own catalogue.
            en = english.tr(lo) if hasattr(english, "tr") else lo
            if en not in en_list:
                en = composed(lo, en_list, base_names, english)
            today.append([en if en in en_list else None, lo])
        # One name without a partner and one English name left over belong to each
        # other: Egypt's 4 May 2028 is the observed Labour Day and the Day of Arafah,
        # and the second went out in Arabic as its own English name (2026-12-30).
        # Two or more stay in the local language rather than be guessed at.
        alone = [r for r in today if r[0] is None]
        left = [e for e in en_list if e not in [r[0] for r in today]]
        if len(alone) == 1 and len(left) == 1:
            alone[0][0] = left[0]
        for en, lo in today:
            en, lo = RELABEL.get((iso2, lo), (en or lo, lo))
            rows.append({"date": day.isoformat(), "name": en, "localName": lo})
    if iso2 == "TW":
        relabel_taiwan(rows)
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(rows, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
