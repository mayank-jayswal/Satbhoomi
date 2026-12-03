"""Feature engineering restricted strictly to pre-cutoff (<= January 31) observations.

Temporal leakage prevention:
    Every input series (NDVI, NASA POWER precipitation, APMC prices) is filtered
    to [season_start_date, cutoff_date] (Nov 1 - Jan 31) BEFORE any aggregation,
    variance, or regression slope is computed. District-level yield data is never
    included in plot-level features. Historical baselines use only strictly earlier
    completed seasons.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from typing import Any

import numpy as np
import pandas as pd

from app.geospatial.seasons import parse_season_window

PROXY_STRESS_DECLINE_THRESHOLD = 0.15


@dataclass(frozen=True)
class PlotMetadata:
    """Static agronomic metadata for a plot."""

    plot_area_ha: float
    irrigation_category: str
    insurance_indicator: int


def compute_proxy_label(
    seasonal_peak_ndvi: float | None,
    prior_seasonal_peaks: list[float],
) -> tuple[str, float | None]:
    """Assign vegetation-decline proxy label (never a financial default label).

    Rule:
        A plot-season is labelled 'proxy_stressed' if the relative decline in
        seasonal peak NDVI compared to the plot's prior completed seasons is >= 15%.
        For the first season (no prior peaks), returns ('unlabelled', None).
    """
    if seasonal_peak_ndvi is None or not prior_seasonal_peaks:
        return "unlabelled", None

    baseline_peak = float(np.mean(prior_seasonal_peaks))
    if baseline_peak <= 0.0:
        return "normal", baseline_peak

    relative_decline = (baseline_peak - seasonal_peak_ndvi) / baseline_peak
    if relative_decline >= PROXY_STRESS_DECLINE_THRESHOLD:
        return "proxy_stressed", round(baseline_peak, 6)
    return "normal", round(baseline_peak, 6)


class FeatureBuilder:
    """Builds the 12 deterministic pre-cutoff features for SatBhoomi Score v2.0."""

    FEATURE_NAMES: tuple[str, ...] = (
        "early_season_ndvi",
        "pre_cutoff_ndvi_mean",
        "pre_cutoff_ndvi_std",
        "pre_cutoff_ndvi_trend",
        "pre_cutoff_rainfall_total",
        "pre_cutoff_rainfall_deficit",
        "pre_cutoff_price_volatility",
        "prior_stress_count",
        "previous_season_peak_ndvi",
        "plot_area_ha",
        "irrigation_category",
        "insurance_indicator",
    )

    @staticmethod
    def _coerce_dates(df: pd.DataFrame, col: str = "date") -> pd.DataFrame:
        if df.empty:
            return df.copy()
        out = df.copy()
        out[col] = pd.to_datetime(out[col]).dt.date
        return out

    def build_features(
        self,
        season: str,
        plot_meta: PlotMetadata,
        ndvi_df: pd.DataFrame,
        weather_df: pd.DataFrame,
        prices_df: pd.DataFrame,
        prior_seasons_pre_cutoff_rainfall: list[float] | None = None,
        prior_stress_count: int = 0,
        previous_season_peak_ndvi: float | None = None,
    ) -> dict[str, Any]:
        """Compute the 12 pre-cutoff features for a single plot-season.

        All observations after `window.cutoff_date` (January 31) are discarded at
        entry to prevent temporal leakage into in-season credit scoring.
        """
        window = parse_season_window(season)
        start_dt: date = window.start_date
        early_end_dt: date = window.early_end_date
        cutoff_dt: date = window.cutoff_date

        # --- TEMPORAL CUT-OFF GUARD (STRICT <= Jan 31) ---
        ndvi_clean = self._coerce_dates(ndvi_df)
        if not ndvi_clean.empty:
            ndvi_pre = ndvi_clean[
                (ndvi_clean["date"] >= start_dt) & (ndvi_clean["date"] <= cutoff_dt)
            ].sort_values("date")
        else:
            ndvi_pre = ndvi_clean

        weather_clean = self._coerce_dates(weather_df)
        if not weather_clean.empty:
            weather_pre = weather_clean[
                (weather_clean["date"] >= start_dt) & (weather_clean["date"] <= cutoff_dt)
            ]
        else:
            weather_pre = weather_clean

        prices_clean = self._coerce_dates(prices_df)
        if not prices_clean.empty:
            prices_pre = prices_clean[
                (prices_clean["date"] >= start_dt) & (prices_clean["date"] <= cutoff_dt)
            ]
        else:
            prices_pre = prices_clean

        # 1. early_season_ndvi (Nov 1 - Dec 15)
        if not ndvi_pre.empty:
            early_slice = ndvi_pre[ndvi_pre["date"] <= early_end_dt]["ndvi_mean"].dropna()
            early_season_ndvi = float(early_slice.mean()) if not early_slice.empty else None
        else:
            early_season_ndvi = None

        # 2-4. pre_cutoff_ndvi_mean, std, linear trend (Nov 1 - Jan 31)
        ndvi_vals = ndvi_pre["ndvi_mean"].dropna() if not ndvi_pre.empty else pd.Series(dtype=float)
        if not ndvi_vals.empty:
            pre_cutoff_ndvi_mean = float(ndvi_vals.mean())
            pre_cutoff_ndvi_std = float(np.std(ndvi_vals.to_numpy(dtype=float), ddof=0))
            if len(ndvi_vals) >= 2:
                days_since_start = np.array(
                    [(d - start_dt).days for d in ndvi_pre.loc[ndvi_vals.index, "date"]],
                    dtype=float,
                )
                if np.ptp(days_since_start) > 0:
                    slope, _ = np.polyfit(days_since_start, ndvi_vals.to_numpy(dtype=float), 1)
                    pre_cutoff_ndvi_trend = float(slope)
                else:
                    pre_cutoff_ndvi_trend = 0.0
            else:
                pre_cutoff_ndvi_trend = 0.0
        else:
            pre_cutoff_ndvi_mean = None
            pre_cutoff_ndvi_std = None
            pre_cutoff_ndvi_trend = None

        # 5-6. pre_cutoff_rainfall_total & deficit vs prior seasons' Nov 1 - Jan 31 totals
        if not weather_pre.empty:
            pre_cutoff_rainfall_total = float(
                pd.to_numeric(weather_pre["prectotcorr_mm"], errors="coerce").fillna(0.0).sum()
            )
        else:
            pre_cutoff_rainfall_total = 0.0

        prior_rain = [float(x) for x in (prior_seasons_pre_cutoff_rainfall or [])]
        if prior_rain:
            long_term_avg_rain = float(np.mean(prior_rain))
            pre_cutoff_rainfall_deficit = long_term_avg_rain - pre_cutoff_rainfall_total
        else:
            pre_cutoff_rainfall_deficit = 0.0

        # 7. pre_cutoff_price_volatility (std of daily APMC modal_price in Nov 1 - Jan 31)
        if not prices_pre.empty:
            # Aggregate daily across Anand & Umreth markets first if multiple markets exist.
            daily_modal = (
                prices_pre.groupby("date", as_index=False)["modal_price"]
                .mean()["modal_price"]
                .dropna()
            )
            pre_cutoff_price_volatility = (
                float(np.std(daily_modal.to_numpy(dtype=float), ddof=0))
                if not daily_modal.empty
                else 0.0
            )
        else:
            pre_cutoff_price_volatility = 0.0

        def _r(val: float | None) -> float | None:
            return round(val, 6) if val is not None else None

        return {
            "early_season_ndvi": _r(early_season_ndvi),
            "pre_cutoff_ndvi_mean": _r(pre_cutoff_ndvi_mean),
            "pre_cutoff_ndvi_std": _r(pre_cutoff_ndvi_std),
            "pre_cutoff_ndvi_trend": _r(pre_cutoff_ndvi_trend),
            "pre_cutoff_rainfall_total": round(pre_cutoff_rainfall_total, 4),
            "pre_cutoff_rainfall_deficit": round(pre_cutoff_rainfall_deficit, 4),
            "pre_cutoff_price_volatility": round(pre_cutoff_price_volatility, 4),
            "prior_stress_count": int(prior_stress_count),
            "previous_season_peak_ndvi": _r(previous_season_peak_ndvi),
            "plot_area_ha": round(float(plot_meta.plot_area_ha), 4),
            "irrigation_category": str(plot_meta.irrigation_category),
            "insurance_indicator": int(plot_meta.insurance_indicator),
        }
