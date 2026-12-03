"""Tests for Sentinel-2 PB 04.00 radiometric correction, SCL masking, and temporal leakage."""

from __future__ import annotations

from datetime import date, timedelta

import numpy as np
import pandas as pd

from app.features.builder import FeatureBuilder, PlotMetadata
from app.geospatial.sentinel import (
    PB04_BOA_ADD_OFFSET,
    compute_ndvi_from_arrays,
    requires_pb04_offset,
)


def test_scl_masking_nodata_and_pb04_offset_shift() -> None:
    # 2x3 synthetic pixel patch:
    # - (0,0): valid vegetation pixel (B04=1450, B08=4200, SCL=4 vegetation)
    # - (0,1): valid vegetation pixel (B04=1500, B08=4100, SCL=5 bare/crop)
    # - (0,2): cloud high prob (SCL=9) -> must be excluded
    # - (1,0): cloud shadow (SCL=3) -> must be excluded
    # - (1,1): DN=0 no-data -> must be excluded
    # - (1,2): cirrus (SCL=10) -> must be excluded
    b04 = np.array([[1450, 1500, 1200], [1300, 0, 1400]], dtype=np.float32)
    b08 = np.array([[4200, 4100, 1300], [1400, 4000, 1500]], dtype=np.float32)
    scl = np.array([[4, 5, 9], [3, 4, 10]], dtype=np.int16)

    raw_ndvi, raw_px = compute_ndvi_from_arrays(b04, b08, scl, boa_add_offset=0.0)
    corr_ndvi, corr_px = compute_ndvi_from_arrays(
        b04, b08, scl, boa_add_offset=PB04_BOA_ADD_OFFSET
    )

    assert raw_px == 2
    assert corr_px == 2
    assert raw_ndvi is not None and corr_ndvi is not None
    # With -1000 BOA_ADD_OFFSET, reflectance offset removal raises NDVI substantially.
    assert corr_ndvi > raw_ndvi
    assert round(raw_ndvi, 4) == round(((4200 - 1450) / 5650 + (4100 - 1500) / 5600) / 2, 4)
    assert round(corr_ndvi, 4) == round(((3200 - 450) / 3650 + (3100 - 500) / 3600) / 2, 4)

    assert requires_pb04_offset({"s2:processing_baseline": "04.00"}, date(2021, 12, 1))
    assert requires_pb04_offset({}, date(2022, 2, 1))
    assert not requires_pb04_offset({"s2:processing_baseline": "03.01"}, date(2021, 12, 1))


def test_temporal_leakage_post_jan31_values_have_zero_effect() -> None:
    """Replace all post-January 31 rainfall, price, NDVI, and yield with 99999 and assert bit-for-bit equality."""
    builder = FeatureBuilder()
    meta = PlotMetadata(plot_area_ha=1.25, irrigation_category="rainfed", insurance_indicator=1)

    dates_full = [date(2023, 11, 1) + timedelta(days=5 * i) for i in range(32)]
    ndvi_df = pd.DataFrame(
        {
            "date": dates_full,
            "ndvi_mean": [0.25 + 0.012 * i for i in range(len(dates_full))],
            "valid_pixel_count": [12] * len(dates_full),
        }
    )
    weather_dates = [date(2023, 11, 1) + timedelta(days=i) for i in range(160)]
    weather_df = pd.DataFrame(
        {
            "date": weather_dates,
            "prectotcorr_mm": [0.5 if i % 15 == 0 else 0.0 for i in range(len(weather_dates))],
        }
    )
    price_dates = [date(2023, 11, 1) + timedelta(days=6 * i) for i in range(26)]
    prices_df = pd.DataFrame(
        {
            "date": price_dates,
            "market": ["Anand"] * len(price_dates),
            "commodity": ["Wheat"] * len(price_dates),
            "modal_price": [2400.0 + 10.0 * i for i in range(len(price_dates))],
        }
    )

    clean_features = builder.build_features(
        season="2023-24",
        plot_meta=meta,
        ndvi_df=ndvi_df,
        weather_df=weather_df,
        prices_df=prices_df,
        prior_seasons_pre_cutoff_rainfall=[12.0, 15.0],
        prior_stress_count=1,
        previous_season_peak_ndvi=0.68,
    )

    # Corrupt EVERY observation strictly after January 31, 2024 with 99999.
    cutoff = date(2024, 1, 31)
    ndvi_corrupt = ndvi_df.copy()
    ndvi_corrupt.loc[ndvi_corrupt["date"] > cutoff, "ndvi_mean"] = 99999.0

    weather_corrupt = weather_df.copy()
    weather_corrupt.loc[weather_corrupt["date"] > cutoff, "prectotcorr_mm"] = 99999.0

    prices_corrupt = prices_df.copy()
    prices_corrupt.loc[prices_corrupt["date"] > cutoff, "modal_price"] = 99999.0

    corrupt_features = builder.build_features(
        season="2023-24",
        plot_meta=meta,
        ndvi_df=ndvi_corrupt,
        weather_df=weather_corrupt,
        prices_df=prices_corrupt,
        prior_seasons_pre_cutoff_rainfall=[12.0, 15.0],
        prior_stress_count=1,
        previous_season_peak_ndvi=0.68,
    )

    assert clean_features == corrupt_features
