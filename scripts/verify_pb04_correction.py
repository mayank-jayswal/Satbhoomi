"""Verify Sentinel-2 PB 04.00 BOA_ADD_OFFSET (-1000) correction on live STAC scenes.

Queries Microsoft Planetary Computer STAC for scenes before and after 2022-01-25
around Anand district centroid (ANAND-SYN-01) and reports peak NDVI before vs.
after applying BOA_ADD_OFFSET = -1000 across all 5 Rabi seasons.
"""

from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.geospatial.seasons import RABI_SEASONS
from app.geospatial.sentinel import Sentinel2Processor, requires_pb04_offset


def main() -> None:
    lat, lon = 22.5645, 72.9512
    proc = Sentinel2Processor()

    print("=== Live Planetary Computer STAC Check (Before & After 2022-01-25) ===", flush=True)
    pre_items = proc.search_items(lat, lon, date(2021, 12, 15), date(2022, 1, 10), max_cloud_cover=30.0)
    post_items = proc.search_items(lat, lon, date(2022, 2, 1), date(2022, 2, 28), max_cloud_cover=30.0)
    print(
        f"Found {len(pre_items)} items (2021-12-15..2022-01-10) and "
        f"{len(post_items)} items (2022-02-01..2022-02-28)",
        flush=True,
    )

    for label, subset in [("Pre-2022-01-25", pre_items[:1]), ("Post-2022-01-25", post_items[:1])]:
        for item in subset:
            props = item.properties
            dt = date.fromisoformat(props["datetime"][:10])
            need_offset = requires_pb04_offset(props, dt)
            print(
                f"  {label}: id={item.id} date={dt} "
                f"s2:processing_baseline={props.get('s2:processing_baseline')} "
                f"requires_pb04_offset={need_offset}",
                flush=True,
            )

    print("\n=== Seasonal Peak NDVI Before vs. After PB 04.00 Correction (ANAND-SYN-01) ===", flush=True)
    report_df = proc.compare_pb04_correction(
        plot_code="ANAND-SYN-01",
        latitude=lat,
        longitude=lon,
        seasons=RABI_SEASONS,
        max_cloud_cover=20.0,
        max_items_per_season=4,
    )
    print(report_df.to_string(index=False), flush=True)
    raw_mean = report_df["raw_peak_ndvi"].dropna().mean()
    corr_mean = report_df["pb04_corrected_peak_ndvi"].dropna().mean()
    print(f"\nMean Seasonal Peak NDVI: raw={raw_mean:.4f} -> PB04-corrected={corr_mean:.4f}", flush=True)


if __name__ == "__main__":
    main()
