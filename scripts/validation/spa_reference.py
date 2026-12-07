"""Regenerate the NREL SPA reference values used in app/src/lib/core.test.ts.

  .venv/bin/python -I scripts/validation/spa_reference.py

Uses pvlib's NREL SPA implementation (Reda & Andreas 2004) at Barrio 20 (−34.6750, −58.4660),
America/Argentina/Buenos_Aires. The browser uses the NOAA algorithm; tests require
|Δelevation| < 0.05° and |Δazimuth| < 0.1° against these values.
"""
import pandas as pd
import pvlib

LAT, LON = -34.675, -58.466
TIMES = ["2026-12-21 09:00", "2026-12-21 13:00", "2026-12-21 18:30",
         "2026-06-21 12:00", "2026-03-20 08:00", "2027-01-15 15:45"]

idx = pd.DatetimeIndex(TIMES).tz_localize("America/Argentina/Buenos_Aires")
sp = pvlib.solarposition.get_solarposition(idx, LAT, LON, method="nrel_numpy")
for t, row in sp.iterrows():
    print(f"{t:%Y-%m-%d %H:%M}  apparent_elevation={row.apparent_elevation:.4f}  azimuth={row.azimuth:.4f}")
st = pvlib.solarposition.sun_rise_set_transit_spa(pd.DatetimeIndex(["2026-12-21"]).tz_localize("America/Argentina/Buenos_Aires"), LAT, LON)
print("sunrise 2026-12-21:", st.sunrise.iloc[0])
