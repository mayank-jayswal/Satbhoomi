"""Database seeding script for SatBhoomi Score + Raksha.

Actions performed:
1. Installs SQLite audit immutability triggers if missing.
2. Creates default admin ('admin' / 'Admin@123') and sample officer ('officer1' / 'Officer@123')
   — rotate these prototype credentials immediately in any shared environment.
3. Inserts the 21 synthetic Anand district plot centroids from app/data/sample_plots.json.
4. Verifies synthetic APMC wheat price (280 rows) and district yield CSVs.
5. Fetches and caches NASA POWER precipitation for all 5 Rabi seasons (2020-21 .. 2024-25).
6. Populates Sentinel-2 NDVI cache (live STAC when --live-stac is passed, or fast baseline
   prototype cache for out-of-the-box offline evaluation), builds FeatureSnapshots, runs
   initial AgronomicRulesBaseline v2.0 assessments for 2024-25, and executes Raksha replay.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import math
import sys
from datetime import date, timedelta
from pathlib import Path

import pandas as pd
from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.core.database import (
    AsyncSessionLocal,
    Base,
    engine,
    install_audit_immutability_triggers,
)
from app.core.security import hash_password
from app.geospatial.market import MarketDataConnector
from app.geospatial.seasons import RABI_SEASONS, parse_season_window
from app.geospatial.sentinel import Sentinel2Processor
from app.geospatial.weather import WeatherConnector
from app.models.entities import Plot, User
from app.services.audit_service import record_audit_event
from app.services.pipeline_service import PipelineService

logging.basicConfig(level=logging.INFO, format="%(asctime)s | %(levelname)s | %(message)s")
logger = logging.getLogger("seed_db")


def _ensure_fallback_ndvi_cache(
    sentinel: Sentinel2Processor,
    plot_idx: int,
    plot_code: str,
    irrigation: str,
    season: str,
) -> None:
    """Create a deterministic Rabi wheat NDVI Parquet cache if live STAC was not pre-fetched."""
    win = parse_season_window(season)
    cache_path = sentinel._cache_file(
        plot_code, win.start_date, win.end_date, apply_pb04_correction=True
    )
    if cache_path.exists():
        return

    # Realistic Anand Rabi wheat phenology: emergence (Nov) -> tillering/heading (Jan) -> peak (Feb) -> senescence (Apr)
    obs_offsets = [12, 22, 32, 42, 52, 62, 72, 82, 90, 102, 114, 128, 142]
    base_curve = [0.23, 0.28, 0.36, 0.44, 0.51, 0.56, 0.61, 0.65, 0.67, 0.69, 0.62, 0.45, 0.29]

    # Induce realistic vegetation-decline stress in a small subset of plot-seasons
    # (matching paper's scarcity of proxy positives: ~4 proxy-stressed plot-seasons pooled).
    stress_factor = 1.0
    if season == "2022-23" and plot_idx in (3, 8, 15):
        stress_factor = 0.77
    elif season == "2023-24" and plot_idx in (5, 11):
        stress_factor = 0.73
    elif season == "2024-25" and plot_idx in (17, 20):
        stress_factor = 0.79
    elif irrigation == "canal":
        stress_factor = 1.03

    rows = []
    for step_idx, day_off in enumerate(obs_offsets):
        dt = win.start_date + timedelta(days=day_off)
        jitter = 0.015 * math.sin(plot_idx * 1.7 + step_idx * 0.9 + int(season[:4]))
        val = max(0.12, min(0.85, base_curve[step_idx] * stress_factor + jitter))
        rows.append(
            {
                "date": dt,
                "ndvi_mean": round(val, 6),
                "valid_pixel_count": 16,
            }
        )
    df = pd.DataFrame(rows)
    df.to_parquet(cache_path, index=False)


async def seed(live_stac: bool = False) -> None:
    """Seed users, 21 synthetic plots, weather/APMC data, snapshots, scores, and Raksha alerts."""
    settings = get_settings()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    await install_audit_immutability_triggers(engine)

    # Validate synthetic market & district yield CSVs
    market = MarketDataConnector()
    apmc_df = market.load_apmc_prices()
    yield_df = market.load_district_yield()
    logger.info("Loaded %d APMC price records and %d district yield records.", len(apmc_df), len(yield_df))

    # Fetch and cache NASA POWER daily precipitation across all 5 Rabi seasons
    weather = WeatherConnector()
    for season in RABI_SEASONS:
        try:
            wdf = await weather.fetch_season_precipitation(season)
            logger.info("Weather %s ready (%d daily records, total %.2f mm).", season, len(wdf), wdf["prectotcorr_mm"].sum())
        except Exception as exc:
            logger.warning("Could not fetch NASA POWER for %s (%s).", season, exc)

    async with AsyncSessionLocal() as db:
        # 1. Seed users (admin + officer1)
        admin = await db.scalar(select(User).where(User.username == "admin"))
        if admin is None:
            admin = User(
                username="admin",
                full_name="SatBhoomi System Admin",
                password_hash=hash_password("Admin@123"),
                role="admin",
                is_active=True,
            )
            db.add(admin)
            await db.flush()
            logger.info("Created default admin user 'admin' (rotate password before deployment).")

        officer = await db.scalar(select(User).where(User.username == "officer1"))
        if officer is None:
            officer = User(
                username="officer1",
                full_name="Anand Branch Credit Officer",
                password_hash=hash_password("Officer@123"),
                role="officer",
                is_active=True,
            )
            db.add(officer)
            await db.flush()
            logger.info("Created sample officer user 'officer1' (rotate password before deployment).")

        # 2. Seed 21 synthetic plot centroids
        plots_json = json.loads((settings.DATA_DIR / "sample_plots.json").read_text(encoding="utf-8"))
        seeded_plots: list[Plot] = []
        for item in plots_json["plots"]:
            plot = await db.scalar(select(Plot).where(Plot.plot_code == item["plot_code"]))
            if plot is None:
                plot = Plot(
                    plot_code=item["plot_code"],
                    taluka=item["taluka"],
                    latitude=item["latitude"],
                    longitude=item["longitude"],
                    plot_area_ha=item["plot_area_ha"],
                    irrigation_category=item["irrigation_category"],
                    insurance_indicator=item["insurance_indicator"],
                    is_synthetic=True,
                    created_by_user_id=admin.id,
                )
                db.add(plot)
                await db.flush()
            seeded_plots.append(plot)
        logger.info("Ensured %d synthetic plots exist in database.", len(seeded_plots))

        # 3. Ensure NDVI caches (live STAC or fast baseline cache)
        sentinel = Sentinel2Processor()
        for idx, plot in enumerate(seeded_plots, start=1):
            for season in RABI_SEASONS:
                win = parse_season_window(season)
                if live_stac:
                    sentinel.fetch_ndvi_timeseries(
                        plot_code=plot.plot_code,
                        latitude=plot.latitude,
                        longitude=plot.longitude,
                        start_date=win.start_date,
                        end_date=win.end_date,
                        apply_pb04_correction=True,
                        use_cache=True,
                    )
                else:
                    _ensure_fallback_ndvi_cache(
                        sentinel=sentinel,
                        plot_idx=idx,
                        plot_code=plot.plot_code,
                        irrigation=plot.irrigation_category,
                        season=season,
                    )

        # 4. Build FeatureSnapshots and run 2024-25 baseline assessments
        pipeline = PipelineService(sentinel=sentinel, weather=weather, market=market)
        for plot in seeded_plots:
            await pipeline.run_assessment(
                db=db,
                plot=plot,
                season="2024-25",
                user_id=admin.id,
                use_live_connectors=False,
            )

        # 5. Run Raksha Replay across all 21 plots x 5 seasons
        _, _, alerts = await pipeline.run_raksha_replay(
            db=db,
            user_id=admin.id,
            season=None,
            replace_existing=True,
            use_live_connectors=False,
        )

        await record_audit_event(
            db,
            user_id=admin.id,
            action="DATABASE_SEEDED",
            entity_type="system",
            entity_id="seed_db",
            details={"plots": len(seeded_plots), "alerts_generated": len(alerts)},
        )
        await db.commit()
        non_gap = [a for a in alerts if a.alert_type != "data_gap"]
        logger.info(
            "Seeding complete: %d plots, %d total Raksha records (%d active alerts, %d data-gap notices).",
            len(seeded_plots),
            len(alerts),
            len(non_gap),
            len(alerts) - len(non_gap),
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Seed SatBhoomi Score + Raksha database.")
    parser.add_argument(
        "--live-stac",
        action="store_true",
        help="Fetch live Sentinel-2 NDVI from Planetary Computer STAC for all 21 plots x 5 seasons.",
    )
    args = parser.parse_args()
    asyncio.run(seed(live_stac=args.live_stac))


if __name__ == "__main__":
    main()
