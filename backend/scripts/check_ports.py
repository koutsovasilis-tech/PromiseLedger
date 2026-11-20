"""Sanity-check the Route Planning port presets against the real routing engine.

Run from the backend folder (needs `searoute`, i.e. `pip install -r requirements.txt`):

    python -m scripts.check_ports

Every port in frontend/src/lib/maritime.js is routed to Piraeus (and Singapore for the Atlantic/Pacific ones) with no
chokepoints closed. For each it prints the distance searoute had to bridge from the preset point to its nearest
sea-lane node. A big gap (> ~40 NM) or a routing error means the preset sits on land or in a dead-end basin and should be
nudged further offshore. Pure check: it changes nothing.
"""
import re
import sys
from pathlib import Path

from app.services.geo import haversine_nm
from app.services.trip_service import calculate_route

SRC = Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "maritime.js"
ROW = re.compile(r"name: '([^']+)', locode: '([A-Z]{5})'.*?lat: (-?[\d.]+), lon: (-?[\d.]+)")
HUBS = {"Piraeus": [23.64, 37.94], "Singapore": [103.82, 1.26]}
MAX_SNAP_NM = 40.0


def main() -> int:
    ports = [(n, c, float(la), float(lo)) for n, c, la, lo in ROW.findall(SRC.read_text(encoding="utf-8"))]
    if not ports:
        print(f"No ports parsed from {SRC}")
        return 2
    bad = 0
    print(f"{'Port':<22}{'LOCODE':<8}{'snap NM':>8}  route")
    for name, locode, lat, lon in ports:
        point = [lon, lat]
        hub = "Singapore" if lon > 60 or lon < -30 else "Piraeus"
        if hub == "Piraeus" and name == "Piraeus":
            hub = "Singapore"
        try:
            route = calculate_route(point, HUBS[hub])
            coords = route["route_coordinates"]
            snap = haversine_nm(point, coords[1]) if len(coords) > 1 else 0.0
            ok = snap <= MAX_SNAP_NM
            note = f"OK -> {hub} {route['distance_nm']:.0f} NM" if ok else f"CHECK: {snap:.0f} NM to nearest sea node"
        except Exception as e:  # routing / validation errors
            ok, snap, note = False, float("nan"), f"ERROR: {e}"
        bad += not ok
        print(f"{name:<22}{locode:<8}{snap:>8.1f}  {note}")
    print(f"\n{len(ports) - bad}/{len(ports)} ports routed cleanly.")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
