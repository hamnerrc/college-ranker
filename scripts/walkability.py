#!/usr/bin/env python3
"""Boil EPA's 200 MB Smart Location Database down to data/raw/walkability.csv.

Keeps one number per census block group: the National Walkability Index (1-20),
which blends street layout, mix of shops, homes and jobs, and distance to transit.
Reads the download as it arrives, so it needs little memory and never stores the
full file.
"""
import csv
import io
import urllib.request
from pathlib import Path

URL = "https://edg.epa.gov/EPADataCommons/public/OA/EPA_SmartLocationDatabase_V3_Jan_2021_Final.csv"
OUT = Path(__file__).resolve().parent.parent / "data" / "raw" / "walkability.csv"


def main() -> None:
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    part, n = OUT.with_suffix(".part"), 0
    with urllib.request.urlopen(req, timeout=120) as r, part.open("w") as out:
        out.write("bg,walk\n")
        for row in csv.DictReader(io.TextIOWrapper(r, encoding="utf-8-sig", errors="replace")):
            # The GEOID columns were rounded by a spreadsheet, so rebuild the code from its parts.
            bg = f"{int(row['STATEFP']):02d}{int(row['COUNTYFP']):03d}{int(row['TRACTCE']):06d}{int(row['BLKGRPCE'])}"
            out.write(f"{bg},{float(row['NatWalkInd']):.1f}\n")
            n += 1
    if n < 200_000:
        raise SystemExit(f"only {n} block groups arrived; the download was cut short")
    part.rename(OUT)
    print(f"  {n} block groups")


if __name__ == "__main__":
    main()
