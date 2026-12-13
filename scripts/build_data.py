#!/usr/bin/env python3
"""Build data/schools.json (one row of *public facts* per college) and
data/programs.json (bachelor's degrees, pay and research by subject).

This script deliberately contains no opinions. It downloads public datasets
(cached in data/raw), joins them, and writes plain facts: admit rate, net price
by income bracket, research spending, climate, and so on. Turning those facts
into 0-10 ratings happens in src/model, so you can retune a rating without
running this script, and refresh the data without touching the model.
`npm run build` then packs what the page needs into src/data/packed.json.

    python3 scripts/build_data.py            # use cached downloads
    python3 scripts/build_data.py --refresh  # re-download everything

Needs: pandas, openpyxl, xlrd.

Sources
    College Scorecard (US Dept. of Education): costs, outcomes, admissions
    IPEDS (NCES): research spending, grant aid, dorm capacity, athletics, yield,
        test policies and scores
    Colleges and university systems: admit rates by residency (data/residency.txt)
    OpenAlex: citations (local snapshot) and recent papers by subject (API)
    NOAA 1991-2020 climate normals, and weather stations' elevations
    Census Bureau: metro populations, coastline, ZIP code areas
    Campus Safety and Security (US Dept. of Education): reported campus crime
    EPA National Walkability Index, via scripts/walkability.py
    WICHE: schools in the Western Undergraduate Exchange (data/wue.txt)

To add a fact: compute a column in build(), add it to FIELDS, then add the same
name to the Facts type in src/model/types.ts.
"""
from __future__ import annotations

import gzip
import io
import json
import math
import re
import struct
import sys
import tarfile
import time
import urllib.request
import zipfile
from datetime import date
from pathlib import Path
from urllib.parse import urlparse

import numpy as np
import pandas as pd

import walkability

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "schools.json"
OUT_PROGRAMS = ROOT / "data" / "programs.json"
WUE = ROOT / "data" / "wue.txt"
RESIDENCY = ROOT / "data" / "residency.txt"
OPENALEX_SNAPSHOT = ROOT.parent / "openalex-institutions"

IPEDS = "https://nces.ed.gov/ipeds/datacenter/data/"
SCORECARD = "https://ed-public-download.scorecard.network/downloads/"
SOURCES = {
    # When a newer Scorecard release appears, update these two file names from
    # https://collegescorecard.ed.gov/data/
    "scorecard_institution.zip": SCORECARD + "Most-Recent-Cohorts-Institution_11022026.zip",
    "scorecard_field_of_study.zip": SCORECARD + "Most-Recent-Cohorts-Field-of-Study_10152026.zip",
    "HD2024.zip": IPEDS + "HD2024.zip",
    "IC2024.zip": IPEDS + "IC2024.zip",
    "IC2024_Dict.zip": IPEDS + "IC2024_Dict.zip",
    "IC2023.zip": IPEDS + "IC2023.zip",  # last year that publishes dorm capacity here
    "ADM2023.zip": IPEDS + "ADM2023.zip",
    "ADM2019.zip": IPEDS + "ADM2019.zip",  # last scores before most schools went test-optional
    "SFA2223.zip": IPEDS + "SFA2223.zip",
    "F2223_F1A.zip": IPEDS + "F2223_F1A.zip",  # finance, public institutions
    "F2223_F2.zip": IPEDS + "F2223_F2.zip",  # finance, private nonprofits
    "noaa_normals.tar.gz": "https://www.ncei.noaa.gov/data/normals-annualseasonal/1991-2020/archive/"
    "us-climate-normals_1991-2020_v1.0.1_annualseasonal_multivariate_by-station_c20230404.tar.gz",
    "cbsa_population.csv": "https://www2.census.gov/programs-surveys/popest/datasets/2020-2024/"
    "metro/totals/cbsa-est2024-alldata.csv",
    "campus_crime.zip": "https://ope.ed.gov/campussafety/api/dataFiles/file?fileName=Crime2024EXCEL.zip",  # 2021-23
    "coastline.zip": "https://www2.census.gov/geo/tiger/TIGER2024/COASTLINE/tl_2024_us_coastline.zip",
    "bg_centers.txt": "https://www2.census.gov/geo/docs/reference/cenpop2010/blkgrp/CenPop2010_Mean_BG.txt",
    "zcta_gazetteer.zip": "https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_Gaz_zcta_national.zip",
    "zcta_county.txt": "https://www2.census.gov/geo/docs/maps-data/data/rel2020/zcta520/tab20_zcta520_county20_natl.txt",
}

# --- who gets included ------------------------------------------------------
MIN_UNDERGRADS = 300
# Carnegie "special focus" codes for institutions that only teach theology (24),
# medicine and health (25, 26, 27) or law (31): not general undergraduate choices.
SKIP_CARNEGIE = {24, 25, 26, 27, 31}
# Online and adult-education divisions that federal data lists as separate schools.
SKIP_NAMES = re.compile(
    r"World Campus|Worldwide|Global Campus|Massachusetts Global|National & Global|Professional (?:Programs|Studies)|"
    r"Online and Extended|Graduate and Extended|Adult Degree|Health Sciences? Center", re.I)

# US service academies (Air Force, Coast Guard, Naval, West Point) report no price.
FREE = {128328, 130624, 164155, 197036}
SERVICE = FREE | {197027}  # plus Merchant Marine, which charges a little

# NCAA Division I conferences, split by how big a campus event football tends to be.
D1_POWER = {"Atlantic Coast Conference", "Big Ten Conference", "Big Twelve Conference", "Southeastern Conference"}
D1_OTHER = {
    "America East", "American Athletic Conference", "Atlantic 10 Conference", "Atlantic Sun Conference",
    "Big East Conference", "Big Sky Conference", "Big South Conference", "Big West Conference",
    "Colonial Athletic Association", "Conference USA", "Division I Independents", "Horizon League",
    "Ivy Group", "Metro Atlantic Athletic Conference", "Mid-American Conference",
    "Mid-Eastern Athletic Conference", "Missouri Valley Conference", "Mountain West Conference",
    "Northeast Conference", "Ohio Valley Conference", "Pacific-12 Conference", "Patriot League",
    "Southern Conference", "Southland Conference", "Southwestern Athletic Conference",
    "Sun Belt Conference", "The Summit League", "West Coast Conference", "Western Athletic Conference",
}

# --- display names ----------------------------------------------------------
# Federal names are formal ("University of California-Los Angeles"). Most are
# fixed by rule in clean_name(); these are the ones worth naming by hand.
NAMES = {
    110662: "UCLA",
    110635: "UC Berkeley",
    110680: "UC San Diego",
    110644: "UC Davis",
    236948: "University of Washington (Seattle)",
    243780: "Purdue University",
    190150: "Columbia University",
    110404: "Caltech",
    166683: "MIT",
    104151: "Arizona State University",
    145637: "University of Illinois Urbana-Champaign",
    159391: "Louisiana State University",
    214777: "Penn State (University Park)",
    215293: "University of Pittsburgh",
    201885: "University of Cincinnati",
    233921: "Virginia Tech",
    207500: "University of Oklahoma",
    199193: "NC State University",
    126562: "University of Colorado Denver",
}

# Schools whose OpenAlex record can't be found reliably by website and name.
OPENALEX_IDS = {
    243780: "I219193219",  # Purdue (West Lafayette)
    190150: "I78577930",  # Columbia
    233921: "I859038795",  # Virginia Tech
    196088: "I63190737",  # Buffalo
    196060: "I392282",  # Albany
    190567: "I125687163",  # City College of New York
    190691: "I150397245",  # York College, CUNY
    141574: "I117965899",  # Hawaii at Manoa
    186380: "I102322142",  # Rutgers New Brunswick
    178396: "I76835614",  # Missouri
    151111: "I55769427",  # IU Indianapolis (successor to IUPUI)
    151351: "I4210119109",  # IU Bloomington
    126562: "I921990950",  # Colorado Denver
    174066: "I130238516",  # Minnesota Twin Cities
    199102: "I35777872",  # North Carolina A&T
    133553: "I84475105",  # Embry-Riddle (Daytona Beach)
    190512: "I141810926",  # Baruch
    190549: "I83041322",  # Brooklyn College
    160621: "I145610796",  # Southern University and A&M
}


# ACT composite to SAT total, from the testing companies' 2018 concordance.
ACT_SAT = ([9, 12, 16, 20, 24, 28, 32, 34, 36], [590, 710, 890, 1040, 1180, 1310, 1430, 1500, 1590])
# Require a test again for students applying now, though IPEDS still lists them as optional or blind.
TESTS_BACK = {110404, 130794, 135726, 162928, 166027, 182670, 190415, 204796, 215062, 217156, 228778, 243744, 243780}

# ---------------------------------------------------------------------------
# Loading helpers
# ---------------------------------------------------------------------------
def fetch(name: str, refresh: bool) -> Path:
    path = RAW / name
    if refresh or not path.exists():
        print(f"  downloading {name}")
        req = urllib.request.Request(SOURCES[name], headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=600) as r:
            path.write_bytes(r.read())
    return path


def read_zip_csv(name: str, cols: list[str] | None = None) -> pd.DataFrame:
    """Read the main CSV in a zip (ignoring macOS junk and IPEDS revised copies)."""
    with zipfile.ZipFile(RAW / name) as z:
        members = [n for n in z.namelist() if n.lower().endswith(".csv") and "__MACOSX" not in n]
        # IPEDS ships "_rv" files containing corrections; prefer them when present.
        members.sort(key=lambda n: ("_rv" not in n.lower(), n))
        raw = z.read(members[0])
    df = pd.read_csv(
        io.BytesIO(raw), encoding="utf-8-sig" if raw[:3] == b"\xef\xbb\xbf" else "latin-1",
        usecols=(lambda c: c.strip().upper() in cols) if cols else None,
        na_values=["NA", "NULL", "PS", "PrivacySuppressed", "."], low_memory=False,
    )
    df.columns = [c.strip().upper() for c in df.columns]
    return df


def num(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce")


# ---------------------------------------------------------------------------
# Scorecard field-of-study: bachelor's degrees and graduates' pay, by subject
# ---------------------------------------------------------------------------
def programs(ids: set[int]) -> tuple[dict, dict]:
    """Subject code -> name, and subject code -> [school, degrees a year, median pay, number measured]."""
    print("field-of-study programs")
    f = read_zip_csv("scorecard_field_of_study.zip", [
        "UNITID", "CIPCODE", "CIPDESC", "CREDLEV", "IPEDSCOUNT1", "IPEDSCOUNT2", "EARN_MDN_5YR", "EARN_COUNT_WNE_5YR"])
    f = f[(f.CREDLEV == 3) & f.UNITID.isin(ids)].copy()
    f["cip"] = f.CIPCODE.astype(int).astype(str).str.zfill(4)
    f["n"] = pd.concat([num(f.IPEDSCOUNT1), num(f.IPEDSCOUNT2)], axis=1).mean(axis=1).fillna(0)
    f["pay"], f["measured"] = num(f.EARN_MDN_5YR), num(f.EARN_COUNT_WNE_5YR).fillna(0)
    f = f[f.n > 0]
    names = {c: d.strip().rstrip(".") for c, d in zip(f.cip, f.CIPDESC)}
    degrees = {c: [[int(r.UNITID), round(r.n, 1), None if r.pay != r.pay else int(round(r.pay, -2)), int(r.measured)]
                   for r in g.sort_values("UNITID").itertuples()] for c, g in f.groupby("cip")}
    return names, degrees


# ---------------------------------------------------------------------------
# OpenAlex: citations from the local snapshot, recent papers by subject from the API
# ---------------------------------------------------------------------------
def openalex_snapshot() -> pd.DataFrame:
    cache = RAW / "openalex_us_education.json"
    if not cache.exists():
        print("  scanning OpenAlex snapshot")
        rows = []
        for part in sorted(OPENALEX_SNAPSHOT.glob("updated_date=*/*.gz")):
            with gzip.open(part, "rt") as h:
                for line in h:
                    d = json.loads(line)
                    if d.get("country_code") != "US" or d.get("type") not in ("education", "funder", "healthcare"):
                        continue
                    if d["works_count"] < 5:
                        continue
                    rows.append(dict(
                        oa=d["id"].rsplit("/", 1)[-1], name=d["display_name"], type=d["type"],
                        url=d.get("homepage_url") or "", region=(d.get("geo") or {}).get("region") or "",
                        lat=(d.get("geo") or {}).get("latitude"), lon=(d.get("geo") or {}).get("longitude"),
                        cited=d["cited_by_count"], works=d["works_count"],
                        recent=sum(y["works_count"] for y in d.get("counts_by_year") or [] if y["year"] in RECENT),
                        topics=[[t["subfield"]["id"].rsplit("/", 1)[-1], t["count"]] for t in d.get("topics") or []]))
        cache.write_text(json.dumps(rows))
    return pd.DataFrame(json.loads(cache.read_text()))


def openalex_papers(inst: list) -> dict[str, dict[str, int]]:
    """Papers in RECENT by OpenAlex subfield, for each institution (cached).

    One request per institution, so without an API key (about 1,000 requests a day)
    only the API_SCHOOLS with the most papers are asked about. For the rest, the
    snapshot's list of leading topics says how to split up their recent papers.
    """
    cache = RAW / "openalex_subfields.json"
    counts: dict[str, dict[str, int]] = json.loads(cache.read_text()) if cache.exists() else {}
    inst = sorted(inst, key=lambda b: -b.recent)
    todo = [b.oa for b in inst[:API_SCHOOLS] if b.oa not in counts]
    if todo:
        print(f"  OpenAlex API: papers by subject at {len(todo)} schools")
    for k, oa in enumerate(todo):
        url = (f"https://api.openalex.org/works?filter=publication_year:{RECENT[0]}-{RECENT[-1]},"
               f"authorships.institutions.lineage:{oa}&group_by=primary_topic.subfield.id&per_page=200")
        with urllib.request.urlopen(url, timeout=60) as r:
            counts[oa] = {g["key"].rsplit("/", 1)[-1]: g["count"] for g in json.load(r)["group_by"] if "/" in g["key"]}
        if k % 50 == 49 or oa == todo[-1]:
            cache.write_text(json.dumps(counts))
        time.sleep(0.12)
    for b in inst[API_SCHOOLS:]:
        total, split = sum(n for _, n in b.topics), {}
        for sub, n in b.topics:
            split[sub] = split.get(sub, 0) + n
        counts[b.oa] = {sub: round(n / total * b.recent) for sub, n in split.items() if n / total * b.recent >= 0.5}
    return counts


def domain(url: str) -> str:
    if not isinstance(url, str) or not url.strip():
        return ""
    url = url.strip().lower()
    host = urlparse(url if "//" in url else "//" + url).hostname or ""
    return ".".join(host.split(".")[-2:])


RECENT = range(2020, 2026)
API_SCHOOLS = 800
STOP = {"the", "of", "at", "in", "and", "main", "campus", "university", "college", "system"}


def tokens(name: str) -> set[str]:
    return set(re.sub(r"[^a-z0-9 ]", " ", name.lower().replace("&", " and ")).split()) - STOP


def match_openalex(schools: pd.DataFrame) -> tuple[pd.DataFrame, dict[int, dict[str, int]]]:
    """Pair each school with at most one OpenAlex record, and vice versa.

    Candidates share a website domain or sit within 30 miles; the names must then
    mostly agree. One-to-one matters: otherwise every Penn State branch campus
    would inherit the main campus's citations. Unmatched schools stay blank.
    """
    print("matching OpenAlex")
    oa = openalex_snapshot()
    pinned = oa[oa.oa.isin(OPENALEX_IDS.values())].set_index("oa", drop=False)
    oa = oa[(oa.type == "education") & ~oa.oa.isin(OPENALEX_IDS.values())].reset_index(drop=True)
    oa["dom"], oa["tok"] = oa.url.map(domain), oa.name.map(tokens)
    matched, pairs = {u: pinned.loc[i] for u, i in OPENALEX_IDS.items() if i in pinned.index}, []
    for uid, s in schools.iterrows():
        if uid in matched:
            continue
        names = [tokens(n) for n in [s.INSTNM, *re.split(r"[|;,]", str(s.IALIAS or ""))]]
        names = [n for i, n in enumerate(names) if n and (i == 0 or len(n) > 1)]
        near = haversine(s.LATITUDE, s.LONGITUDE, num(oa.lat), num(oa.lon)) < 30
        same_site = oa.dom == domain(s.INSTURL)
        for r in oa[near | same_site].itertuples():
            overlap = max(len(n & r.tok) / len(n | r.tok) for n in names)
            if overlap >= (0.5 if same_site[r.Index] else 0.75):
                pairs.append((overlap + 0.3 * same_site[r.Index], s.UGDS, r.works, uid, r))
    taken = set()
    for *_, uid, r in sorted(pairs, key=lambda p: p[:3], reverse=True):
        if uid not in matched and r.oa not in taken:
            matched[uid] = r
            taken.add(r.oa)
    papers = openalex_papers(list(matched.values()))
    facts = pd.DataFrame.from_dict({uid: dict(cited=b.cited, papers=b.recent) for uid, b in matched.items()}, orient="index")
    return facts, {uid: papers[b.oa] for uid, b in matched.items()}


# ---------------------------------------------------------------------------
# Place: climate, terrain, coast, walkability, crime
# ---------------------------------------------------------------------------
def haversine(lat1, lon1, lat2, lon2):
    """Miles between points; the second pair may be arrays."""
    a1, a2 = np.radians(lat1), np.radians(lat2)
    h = np.sin((a2 - a1) / 2) ** 2 + np.cos(a1) * np.cos(a2) * np.sin(np.radians(np.subtract(lon2, lon1)) / 2) ** 2
    return 3958.8 * 2 * np.arcsin(np.sqrt(h))


def climate_stations() -> pd.DataFrame:
    cache = RAW / "climate_stations.csv"
    if not cache.exists():
        print("  reading climate stations")
        want = {"LATITUDE": "lat", "LONGITUDE": "lon", "DJF-TAVG-NORMAL": "winter", "JJA-TMAX-NORMAL": "summer",
                "ANN-PRCP-AVGNDS-GE010HI": "wetDays", "ELEVATION": "elevation"}
        rows = []
        with tarfile.open(RAW / "noaa_normals.tar.gz") as t:
            for m in t:
                if not m.name.endswith(".csv"):
                    continue
                df = pd.read_csv(t.extractfile(m), dtype=str, usecols=lambda c: c in want)
                r = {v: pd.to_numeric(df[k].iloc[0], errors="coerce") if k in df else np.nan for k, v in want.items()}
                rows.append({k: v if v > -900 else np.nan for k, v in r.items()})
        pd.DataFrame(rows).to_csv(cache, index=False)
    return pd.read_csv(cache)


def add_climate(df: pd.DataFrame) -> None:
    """Weather: distance-weighted average of the three nearest stations that report it.
    Relief: how far the highest station within 50 miles sits above campus, in feet.
    Stations are dense in mountains (water managers need them), so this finds ranges well."""
    print("climate and terrain")
    st = climate_stations()
    warm, wet, high = st[st.winter.notna() & st.summer.notna()], st[st.wetDays.notna()], st[st.elevation.notna()]

    def nearby(table, lat, lon, col):
        near = haversine(lat, lon, table.lat, table.lon).nsmallest(3)
        near = near[near <= max(30, near.iloc[0])]
        return np.average(table.loc[near.index, col], weights=1 / (near + 2) ** 2)

    rows = []
    for s in df.itertuples():
        at = s.LATITUDE, s.LONGITUDE
        around = high.elevation[haversine(*at, high.lat, high.lon) <= 50]
        rows.append([nearby(warm, *at, "winter"), nearby(warm, *at, "summer"), nearby(wet, *at, "wetDays"),
                     max(0, around.max() - nearby(high, *at, "elevation")) * 3.281 if len(around) else 0])
    df[["winterF", "summerF", "wetDays", "relief"]] = np.array(rows)


def coast_points() -> np.ndarray:
    """Points along the ocean and Great Lakes coastline, as [lat, lon]."""
    with zipfile.ZipFile(RAW / "coastline.zip") as z:
        shp = z.read(next(n for n in z.namelist() if n.endswith(".shp")))
    out, at = [], 100
    while at < len(shp):  # each record: 8-byte header, then type, box, part and point counts, parts, points
        size = struct.unpack(">i", shp[at + 4:at + 8])[0] * 2
        if struct.unpack("<i", shp[at + 8:at + 12])[0] == 3:
            parts, points = struct.unpack("<ii", shp[at + 44:at + 52])
            xy = np.frombuffer(shp, "<f8", points * 2, at + 52 + 4 * parts).reshape(-1, 2)
            out.append(xy[::10, ::-1])
        at += 8 + size
    return np.concatenate(out)


def add_places(df: pd.DataFrame) -> None:
    print("coast, walkability, crime")
    coast = coast_points()
    df["coast"] = [haversine(s.LATITUDE, s.LONGITUDE, coast[:, 0], coast[:, 1]).min() for s in df.itertuples()]

    if not walkability.OUT.exists():
        print("  downloading walkability (200 MB, keeps 4 MB)")
        walkability.main()
    walk = pd.read_csv(walkability.OUT, dtype={"bg": str}).set_index("bg").walk
    bg = pd.read_csv(RAW / "bg_centers.txt", dtype=str, encoding="utf-8-sig")
    bg["walk"] = (bg.STATEFP + bg.COUNTYFP + bg.TRACTCE + bg.BLKGRPCE).map(walk)
    bg["lat"], bg["lon"] = num(bg.LATITUDE), num(bg.LONGITUDE)
    bg = bg[bg.walk.notna()]

    def walk_near(s):
        """Average over the neighbourhoods within a mile of campus, or the nearest one."""
        d = haversine(s.LATITUDE, s.LONGITUDE, bg.lat, bg.lon)
        near = d[d <= 1]
        near = near if len(near) else d.nsmallest(1)
        return bg.walk[near.index].mean() if near.iloc[0] < 15 else np.nan
    df["walk"] = [walk_near(s) for s in df.itertuples()]

    # Murder, robbery, aggravated assault and burglary, on campus and on the streets beside it.
    # Left out: sexual offences, whose counts mostly track how safe students feel reporting,
    # and vehicle theft, which since 2022 is largely scooters.
    crimes = students = 0
    with zipfile.ZipFile(RAW / "campus_crime.zip") as z:
        for place in ("Oncampus", "Publicproperty"):
            c = pd.read_excel(io.BytesIO(z.read(next(n for n in z.namelist() if re.match(rf"{place}crime\d+\.xls$", n)))))
            c = c[c.UNITID_P.astype(str).str.endswith("001")]  # main campus only
            c.index = c.UNITID_P.astype(str).str[:-3].astype(int)
            cols = [k for k in c if re.match(r"(MURD|ROBBE|AGG_A|BURGLA)\d\d$", k)]
            crimes = c[cols].apply(num).sum(axis=1).add(crimes, fill_value=0)
            students = num(c.Total)
    usual = crimes.sum() / (students.sum() * 3)
    # Adding 2,000 typical students keeps one bad year at a tiny school from defining it.
    df["crime"] = ((crimes + usual * 2000) / (students * 3 + 2000) * 1000).reindex(df.index)


def zip_areas() -> dict[str, list]:
    """First three digits of a ZIP code -> [state, latitude, longitude] of the area it covers."""
    with zipfile.ZipFile(RAW / "zcta_gazetteer.zip") as z:
        g = pd.read_csv(io.BytesIO(z.read(z.namelist()[0])), sep="\t", dtype={"GEOID": str})
    g.columns = [c.strip() for c in g.columns]
    rel = pd.read_csv(RAW / "zcta_county.txt", sep="|", dtype=str, encoding="utf-8-sig")
    rel = rel[rel.GEOID_ZCTA5_20.notna()]
    rel["area"] = num(rel.AREALAND_PART)
    fips = rel.sort_values("area").groupby("GEOID_ZCTA5_20").GEOID_COUNTY_20.last().str[:2]
    g["state"] = g.GEOID.map(fips).map(FIPS)
    g["zip3"] = g.GEOID.str[:3]
    return {z3: [a.state.mode().iat[0], round(a.INTPTLAT.median(), 1), round(a.INTPTLONG.median(), 1)]
            for z3, a in g[g.state.notna()].groupby("zip3")}


FIPS = dict(zip(
    "01 02 04 05 06 08 09 10 11 12 13 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 44 45 46 47 48 49 50 51 53 54 55 56 72".split(),
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR".split()))


# ---------------------------------------------------------------------------
# Names
# ---------------------------------------------------------------------------
def clean_name(uid: int, name: str) -> str:
    if uid in NAMES:
        return NAMES[uid]
    name = re.sub(r"\s*-\s*Main Campus$", "", name.strip())
    name = re.sub(r"^University of California-", "UC ", name)
    name = re.sub(r"^California State University-", "Cal State ", name)
    name = re.sub(r"^California State Polytechnic University-", "Cal Poly ", name)
    name = re.sub(r"^California Polytechnic State University-", "Cal Poly ", name)
    name = re.sub(r"^The ", "", name)
    name = re.sub(r"^Pennsylvania State University-Penn State ", "Penn State ", name)
    # "University of Maryland-College Park" -> "University of Maryland, College Park",
    # but leave real hyphenated names such as Embry-Riddle alone.
    name = re.sub(r"^(University of [A-Za-z ]+?|.*?(?:University|College|Institute of Technology))-(?=[A-Z])", r"\1, ", name)
    name = re.sub(r", (.+) Campus$", r", \1", name).replace(" A & M", " A&M")
    return re.sub(r"\s+", " ", name)


# ---------------------------------------------------------------------------
# Join everything
# ---------------------------------------------------------------------------
def build() -> tuple[pd.DataFrame, list[str], dict]:
    print("scorecard")
    sc = read_zip_csv("scorecard_institution.zip")
    sc = sc[sc.UNITID < 1_000_000].set_index("UNITID")
    for c in sc.columns.difference(["INSTNM", "CITY", "STABBR", "INSTURL", "NPCURL", "ALIAS", "ZIP"]):
        if sc[c].dtype == object:
            sc[c] = num(sc[c])

    # Students at *any* college within 10 miles: what makes a place a college town.
    every = sc[sc.UGDS.notna() & sc.LATITUDE.notna() & (sc.CURROPER == 1) & (sc.DISTANCEONLY != 1)]

    df = sc[
        (sc.CURROPER == 1) & sc.CONTROL.isin([1, 2]) & (sc.PREDDEG == 3) & (sc.DISTANCEONLY != 1)
        & (sc.UGDS >= MIN_UNDERGRADS) & sc.LATITUDE.notna()
        & ~sc.CCBASIC.isin(SKIP_CARNEGIE) & ~sc.INSTNM.str.contains(SKIP_NAMES)
        # Without any price there is nothing to rate affordability on. The service
        # academies are the exception: tuition, room and board are free.
        & (sc.COSTT4_A.notna() | sc.NPT4_PUB.notna() | sc.NPT4_PRIV.notna() | sc.index.isin(FREE))
    ].copy()
    df["nearbyStudents"] = [
        max(0, every.UGDS[haversine(s.LATITUDE, s.LONGITUDE, every.LATITUDE, every.LONGITUDE) <= 10].sum() - s.UGDS)
        for s in df.itertuples()
    ]

    print("ipeds")
    hd = read_zip_csv("HD2024.zip", ["UNITID", "IALIAS", "CBSA"]).set_index("UNITID")
    df = df.join(hd)
    pop = pd.read_csv(RAW / "cbsa_population.csv", encoding="latin-1")
    pop = pop[pop.LSAD.isin(["Metropolitan Statistical Area", "Micropolitan Statistical Area"])]
    df["metroPop"] = df.CBSA.map(pop.set_index("CBSA").POPESTIMATE2024)

    # Research spending lives in a different form for public and private schools.
    f1 = read_zip_csv("F2223_F1A.zip", ["UNITID", "F1C021"]).set_index("UNITID").F1C021
    f2 = read_zip_csv("F2223_F2.zip", ["UNITID", "F2E021"]).set_index("UNITID").F2E021
    df["research"] = num(f1).reindex(df.index).fillna(num(f2).reindex(df.index))

    scores = ["SATVR25", "SATMT25", "SATVR75", "SATMT75", "ACTCM25", "ACTCM75"]
    adm = read_zip_csv("ADM2023.zip", ["UNITID", "ADMSSN", "ENRLT", "ADMCON7", "SATPCT", "ACTPCT", *scores]).set_index("UNITID").apply(num)
    df["yield"] = (adm.ENRLT / adm.ADMSSN).reindex(df.index)

    def typical_score(a: pd.DataFrame) -> pd.Series:
        """Middle of the enrolled class on the SAT scale, from whichever tests are reported."""
        sat = (a.SATVR25 + a.SATMT25 + a.SATVR75 + a.SATMT75) / 2
        act = (a.ACTCM25 + a.ACTCM75) / 2
        return pd.concat([sat, pd.Series(np.interp(act, *ACT_SAT), act.index).where(act.notna())], axis=1).mean(axis=1)

    df["score"] = typical_score(adm).reindex(df.index)
    df["scoreShare"] = (adm.SATPCT.fillna(0) + adm.ACTPCT.fillna(0)).clip(upper=100).reindex(df.index)
    df["score2019"] = typical_score(read_zip_csv("ADM2019.zip", ["UNITID", *scores]).set_index("UNITID").apply(num)).reindex(df.index)
    # 2 required, 1 optional, 0 not looked at
    df["tests"] = adm.ADMCON7.map({1: 2, 5: 1, 3: 0}).reindex(df.index)
    df.loc[df.index.isin(TESTS_BACK), "tests"] = 2
    places = [[c.strip() for c in line.split("|")] for line in RESIDENCY.read_text().splitlines() if line[:1].isdigit()]
    rate = lambda col: pd.Series({int(r[0]): float(r[col]) / 100 for r in places if r[col] != "-"}).reindex(df.index)
    df["admitIn"], df["admitOut"] = rate(1), rate(2)

    sfa = read_zip_csv("SFA2223.zip", ["UNITID", "AGRNT_P"] + [f"{k}GRNT_{s}" for k in "PSI" for s in "PA"]).set_index("UNITID")
    df = df.join(sfa.apply(num))

    ic23 = read_zip_csv("IC2023.zip", ["UNITID", "ROOMCAP", "ROOM"]).set_index("UNITID").apply(num)
    df["dorm"] = (ic23.ROOMCAP.where(ic23.ROOM == 1, 0)).reindex(df.index) / df.UGDS

    with zipfile.ZipFile(RAW / "IC2024_Dict.zip") as z:
        freq = pd.read_excel(io.BytesIO(z.read(z.namelist()[0])), sheet_name="Frequencies", dtype=str)
    freq.columns = [c.lower() for c in freq.columns]
    conf = {v: dict(zip(g.codevalue, g.valuelabel)) for v, g in freq.groupby("varname") if v in ("CONFNO1", "CONFNO2")}
    ic = read_zip_csv("IC2024.zip", ["UNITID", "SPORT1", "CONFNO1", "SPORT2", "CONFNO2", "ASSOC1", "ASSOC2"]).set_index("UNITID")

    def athletics(r) -> int:
        """4 power-conference football, 3 other D1 with football, 2 D1, 1 other NCAA/NAIA, 0 none."""
        fb = conf["CONFNO1"].get(str(r.CONFNO1), "") if str(r.SPORT1) == "1" else ""
        bb = conf["CONFNO2"].get(str(r.CONFNO2), "") if str(r.SPORT2) == "1" else ""
        if fb in D1_POWER or (bb in D1_POWER and str(r.SPORT1) == "1"):
            return 4
        if bb in D1_POWER | D1_OTHER:
            return 3 if str(r.SPORT1) == "1" else 2
        return 1 if "1" in (str(r.ASSOC1), str(r.ASSOC2)) else 0

    df["sports"] = ic.apply(athletics, axis=1).reindex(df.index)

    cips, degrees = programs(set(df.index))
    research, papers = match_openalex(df)
    df = df.join(research)
    add_climate(df)
    add_places(df)
    wue = {int(line.split()[0]) for line in WUE.read_text().splitlines() if line[:1].isdigit()}

    # -- flatten to the output columns ---------------------------------------
    pub = df.CONTROL == 1
    o = pd.DataFrame(index=df.index)
    o["id"] = df.index
    o["name"] = [clean_name(i, n) for i, n in zip(df.index, df.INSTNM)]
    alias = df.IALIAS.fillna("").astype(str).str.replace("|", ", ").str.strip()
    o["alias"] = [f"{n}, {a}".strip(", ") if n != m else a for n, a, m in zip(df.INSTNM, alias, o.name)]
    o["city"], o["state"] = df.CITY, df.STABBR
    o["url"] = df.INSTURL.map(lambda u: re.sub(r"^https?://|/$", "", u) if isinstance(u, str) else None)
    o["npc"] = df.NPCURL.map(lambda u: re.sub(r"^https?://", "", u) if isinstance(u, str) else None)
    o["public"] = pub.astype(int)
    o["locale"] = df.LOCALE
    o["lat"], o["lon"] = df.LATITUDE.round(3), df.LONGITUDE.round(3)
    o["undergrads"], o["grads"] = df.UGDS, df.GRADS.fillna(0)
    o["ratio"] = df.STUFACR
    o["admit"] = df.ADM_RATE.where(df.OPENADMP != 1, 1.0).round(3)
    o["sat"] = df.SAT_AVG
    o["sat25"], o["sat75"] = df.SATVR25 + df.SATMT25, df.SATVR75 + df.SATMT75
    o["yield"] = df["yield"].round(3)
    o["admitIn"], o["admitOut"] = df.admitIn.round(3), df.admitOut.round(3)  # US applicants, where known to differ
    o["tests"] = df.tests  # 2 required, 1 optional, 0 not looked at
    o["score"], o["scoreShare"] = df.score.round(), df.scoreShare  # fall 2023, and % of students who sent one
    o["score2019"] = df.score2019.round()
    o["gradRate"], o["retention"] = df.C150_4.round(3), df.RET_FT4.round(3)
    o["carnegie"] = df.CARNEGIERSCH
    o["research"] = (df.research / 1e6).round(2)  # $ millions
    o["cited"] = df.cited
    o["papers"] = df.papers  # published 2020-25
    o["earn10"] = df.MD_EARN_WNE_P10
    o["endow"] = (df.ENDOWEND / 1e6).round(1)  # $ millions
    o["partTime"] = df.PPTUG_EF.round(3)
    o["dorm"] = df.dorm.round(2)
    o["sports"] = df.sports
    o["nearbyStudents"] = df.nearbyStudents.round(-2)
    o["metroPop"] = (df.metroPop / 1e3).round()  # thousands
    o["winterF"], o["summerF"], o["wetDays"] = df.winterF.round(), df.summerF.round(), df.wetDays.round()
    o["relief"] = df.relief.round(-2)  # feet to the highest ground within 50 miles
    o["coast"] = df.coast.round()  # miles to an ocean or Great Lake
    o["walk"] = df.walk.round(1)  # EPA walkability near campus, 1-20
    o["crime"] = df.crime.round(1)  # a year, per 1,000 students
    # Costs. For public schools net prices describe in-state students only.
    o["coa"] = df.COSTT4_A
    o["tuitionIn"], o["tuitionOut"] = df.TUITIONFEE_IN, df.TUITIONFEE_OUT
    o["net"] = df.NPT4_PUB.where(pub, df.NPT4_PRIV)
    for i in range(1, 6):
        o[f"net{i}"] = df[f"NPT4{i}_PUB"].where(pub, df[f"NPT4{i}_PRIV"])
    o["grantPct"] = df.AGRNT_P
    o["pellPct"], o["pellAvg"] = df.PGRNT_P, df.PGRNT_A
    o["statePct"], o["stateAvg"] = df.SGRNT_P, df.SGRNT_A
    o["instPct"], o["instAvg"] = df.IGRNT_P, df.IGRNT_A
    o["debt"] = df.GRAD_DEBT_MDN  # median federal loans owed at graduation, among borrowers
    o["borrowPct"] = (df.PCTFLOAN * 100).round()
    o["wue"] = o.id.isin(wue).astype(int)
    o["flag"] = [
        " ".join(k for k, v in (("HBCU", h), ("women", w), ("men", m)) if v == 1) or None
        for h, w, m in zip(df.HBCU, df.WOMENONLY, df.MENONLY)
    ]
    free = o.id.isin(FREE)
    o.loc[free, ["coa", "tuitionIn", "tuitionOut", "net"] + [f"net{i}" for i in range(1, 6)]] = 0
    o.loc[o.id.isin(SERVICE), "flag"] = "service"
    # Tell apart schools that share a name, e.g. Anderson University (IN) and (SC).
    same = o.name.duplicated(keep=False)
    o.loc[same, "name"] = o.name[same] + " (" + o.state[same] + ")"
    subjects = {"cips": cips, "degrees": degrees, "papers": {str(u): p for u, p in papers.items()}, "zips": zip_areas()}
    return o.sort_values("name"), list(o), subjects


def main() -> None:
    RAW.mkdir(parents=True, exist_ok=True)
    refresh = "--refresh" in sys.argv
    if refresh:
        for p in [*RAW.glob("openalex_*.json"), RAW / "climate_stations.csv", walkability.OUT]:
            p.unlink(missing_ok=True)
    for name in SOURCES:
        fetch(name, refresh)
    o, fields, subjects = build()

    def cell(v):
        if v is None or (isinstance(v, float) and math.isnan(v)):
            return None
        if isinstance(v, (float, np.floating)):
            return int(v) if float(v).is_integer() else round(float(v), 3)
        return int(v) if isinstance(v, np.integer) else v

    rows = [[cell(v) for v in r] for r in o[fields].itertuples(index=False)]
    # Column names once, then bare rows: about a third the size of an object per school.
    payload = {"built": date.today().isoformat(), "fields": fields, "rows": rows}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {len(rows)} schools, {OUT.stat().st_size / 1e3:.0f} KB -> {OUT.relative_to(ROOT)}")
    OUT_PROGRAMS.write_text(json.dumps(subjects, separators=(",", ":"), ensure_ascii=False))
    print(f"wrote {len(subjects['degrees'])} subjects, {OUT_PROGRAMS.stat().st_size / 1e3:.0f} KB -> {OUT_PROGRAMS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
