"""Tests for AgronomicRulesBaseline v2.0 determinism, Raksha replay, and What-If API."""

from __future__ import annotations

from datetime import date, timedelta

import httpx
import pandas as pd
import pytest

from app.raksha.replay import RakshaReplay
from app.scoring.rules_baseline import MODEL_VERSION, AgronomicRulesBaseline


def test_rules_baseline_determinism_and_bands() -> None:
    scorer = AgronomicRulesBaseline()

    # First season -> insufficient_data, score is None
    r_first = scorer.score(
        features={
            "pre_cutoff_ndvi_mean": 0.45,
            "pre_cutoff_rainfall_total": 10.0,
            "pre_cutoff_rainfall_deficit": 0.0,
            "irrigation_category": "rainfed",
            "prior_stress_count": 0,
        },
        prior_pre_cutoff_ndvi_means=[],
    )
    assert r_first.risk_band == "insufficient_data"
    assert r_first.score is None
    assert r_first.model_version == MODEL_VERSION

    # Moderate lag (>= 15% decline) -> Medium (45)
    features_mod = {
        "pre_cutoff_ndvi_mean": 0.40,
        "pre_cutoff_rainfall_total": 20.0,
        "pre_cutoff_rainfall_deficit": 0.0,
        "irrigation_category": "canal",
        "prior_stress_count": 0,
    }
    r_mod_1 = scorer.score(features_mod, prior_pre_cutoff_ndvi_means=[0.50], prior_rainfall_totals=[20.0])
    r_mod_2 = scorer.score(features_mod, prior_pre_cutoff_ndvi_means=[0.50], prior_rainfall_totals=[20.0])
    assert r_mod_1 == r_mod_2
    assert r_mod_1.risk_band == "medium"
    assert r_mod_1.score == 45.0
    assert "moderate_vegetation_lag" in r_mod_1.flags

    # Acute lag (>= 25% decline) -> High (85)
    r_high = scorer.score(
        {**features_mod, "pre_cutoff_ndvi_mean": 0.35},
        prior_pre_cutoff_ndvi_means=[0.50],
        prior_rainfall_totals=[20.0],
    )
    assert r_high.risk_band == "high"
    assert r_high.score == 85.0
    assert "acute_vegetation_lag" in r_high.flags

    # Severe rainfall deficit escalates rainfed plots, remains secondary for canal plots
    r_rainfed = scorer.score(
        {
            "pre_cutoff_ndvi_mean": 0.41,
            "pre_cutoff_rainfall_total": 5.0,
            "pre_cutoff_rainfall_deficit": 15.0,
            "irrigation_category": "rainfed",
            "prior_stress_count": 0,
        },
        prior_pre_cutoff_ndvi_means=[0.50],
        prior_rainfall_totals=[20.0],
    )
    r_canal = scorer.score(
        {
            "pre_cutoff_ndvi_mean": 0.41,
            "pre_cutoff_rainfall_total": 5.0,
            "pre_cutoff_rainfall_deficit": 15.0,
            "irrigation_category": "canal",
            "prior_stress_count": 0,
        },
        prior_pre_cutoff_ndvi_means=[0.50],
        prior_rainfall_totals=[20.0],
    )
    assert r_rainfed.risk_band == "high"
    assert r_canal.risk_band == "medium"
    for text_item in r_rainfed.reasons + r_canal.reasons:
        assert "approve" not in text_item.lower()
        assert "reject" not in text_item.lower()


def test_raksha_replay_counts_across_21_plots_and_5_seasons() -> None:
    """Verify Raksha produces expected order-of-magnitude alert counts across 21 plots x 5 seasons."""
    replay = RakshaReplay()

    def _make_ndvi(season_start_year: int, scale: float) -> pd.DataFrame:
        d0 = date(season_start_year, 11, 1)
        return pd.DataFrame(
            {
                "date": [d0 + timedelta(days=d) for d in (20, 40, 58, 72, 88)],
                "ndvi_mean": [0.30 * scale, 0.45 * scale, 0.55 * scale, 0.62 * scale, 0.64 * scale],
            }
        )

    def _make_rain(season_start_year: int, total_mm: float) -> pd.DataFrame:
        d0 = date(season_start_year, 11, 1)
        return pd.DataFrame(
            {
                "date": [d0 + timedelta(days=5), d0 + timedelta(days=40)],
                "prectotcorr_mm": [total_mm * 0.6, total_mm * 0.4],
            }
        )

    prices_rows = []
    for y in range(2020, 2025):
        d0 = date(y, 11, 1)
        for i in range(20):
            prices_rows.append({"date": d0 + timedelta(days=i * 6), "modal_price": 2400.0 + i * 5})
    prices_df = pd.DataFrame(prices_rows)

    seasons = ["2020-21", "2021-22", "2022-23", "2023-24", "2024-25"]
    weather_map = {
        "2020-21": _make_rain(2020, 20.0),
        "2021-22": _make_rain(2021, 18.0),
        "2022-23": _make_rain(2022, 8.0),   # dry season -> rainfall deficit
        "2023-24": _make_rain(2023, 22.0),
        "2024-25": _make_rain(2024, 19.0),
    }

    all_alerts = []
    for plot_idx in range(1, 22):
        irr = "rainfed" if plot_idx % 3 == 0 else "tube_well"
        ndvi_map = {}
        for s in seasons:
            yr = int(s[:4])
            # Induce >=15% NDVI decline on ~11 plot-seasons in 2022-23 / 2023-24
            scale = 0.78 if (s == "2022-23" and plot_idx <= 7) or (s == "2023-24" and plot_idx <= 4) else 1.0
            ndvi_map[s] = _make_ndvi(yr, scale)

        for idx, s in enumerate(seasons):
            prior_s = seasons[:idx]
            alerts = replay.evaluate_plot_season(
                plot_id=plot_idx,
                plot_code=f"ANAND-SYN-{plot_idx:02d}",
                irrigation_category=irr,
                season=s,
                ndvi_df=ndvi_map[s],
                prior_ndvi_dfs=[(ps, ndvi_map[ps]) for ps in prior_s],
                weather_df=weather_map[s],
                prior_weather_dfs=[(ps, weather_map[ps]) for ps in prior_s],
                prices_df=prices_df,
            )
            all_alerts.extend(alerts)

    non_gap = [a for a in all_alerts if a.alert_type != "data_gap"]
    crop_cnt = sum(1 for a in non_gap if a.alert_type == "crop_health")
    rain_cnt = sum(1 for a in non_gap if a.alert_type == "rainfall_deficit")
    price_cnt = sum(1 for a in non_gap if a.alert_type == "market_price")

    assert crop_cnt == 33
    assert rain_cnt > 0
    assert price_cnt == 0
    assert len(non_gap) >= 40


@pytest.mark.asyncio
async def test_what_if_api_endpoint_and_non_causal_notice(client: httpx.AsyncClient) -> None:
    login = await client.post(
        "/api/v1/auth/login",
        json={"username": "officer1", "password": "Officer@123"},
    )
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}

    plot_resp = await client.post(
        "/api/v1/plots",
        headers=headers,
        json={
            "plot_code": "ANAND-SYN-WIF",
            "taluka": "Anand",
            "latitude": 22.56,
            "longitude": 72.95,
            "plot_area_ha": 1.0,
            "irrigation_category": "rainfed",
            "insurance_indicator": 1,
            "is_synthetic": True,
        },
    )
    plot_id = plot_resp.json()["id"]

    wi_resp = await client.post(
        "/api/v1/assessments/what-if",
        headers=headers,
        json={
            "plot_id": plot_id,
            "season": "2023-24",
            "overrides": {
                "pre_cutoff_ndvi_mean": 0.35,
                "irrigation_category": "rainfed",
            },
        },
    )
    assert wi_resp.status_code == 201
    data = wi_resp.json()
    assert data["is_what_if"] is True
    assert "NOT causal estimates" in data["non_causal_notice"]
    assert data["model_version"] == MODEL_VERSION
