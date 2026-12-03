"""Raksha historical alert replay and in-season monitoring engine.

Checkpoints: December 15, January 15, January 31.
All alerts trigger supportive officer actions (field visit, irrigation check,
insurance-claim assistance, market guidance) — never punitive or automated credit
decisions.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any

import numpy as np
import pandas as pd

from app.geospatial.seasons import parse_season_window

CROP_HEALTH_DECLINE_THRESHOLD = 0.15
CROP_HEALTH_HIGH_THRESHOLD = 0.25
RAINFALL_DEFICIT_THRESHOLD = 0.30
MARKET_PRICE_DECLINE_THRESHOLD = 0.20

PLAYBOOK_ACTIONS: dict[str, dict[str, str]] = {
    "crop_health": {
        "high": (
            "Schedule priority officer field visit within 7 days; verify crop stand, "
            "root-zone moisture, and assist farmer with PMFBY crop-insurance intimation if needed."
        ),
        "medium": (
            "Conduct supportive check-in call or field visit; assess nutrient/irrigation "
            "needs and review insurance coverage status."
        ),
    },
    "rainfall_deficit": {
        "high": (
            "Rainfed moisture alert: verify soil moisture conservation and explore "
            "emergency supplemental irrigation or relief eligibility."
        ),
        "medium": (
            "Tube-well irrigation verification: check pump availability/power supply "
            "and schedule supplemental irrigation."
        ),
        "low": (
            "Canal rotation check: confirm scheduled canal water release and monitor "
            "subsequent checkpoint NDVI."
        ),
    },
    "market_price": {
        "medium": (
            "Share Anand/Umreth APMC mandi price advisory, MSP procurement schedule, "
            "and short-term warehouse receipt financing options."
        ),
    },
    "data_gap": {
        "info": (
            "Log observation gap (cloud cover or missing baseline); schedule manual "
            "agronomic check-in or wait for next Sentinel-2 overpass."
        ),
    },
}


@dataclass(frozen=True)
class ReplayAlert:
    """Generated Raksha checkpoint alert record."""

    plot_id: int
    plot_code: str
    season: str
    checkpoint_date: str
    alert_type: str
    severity: str
    reason: str
    suggested_action: str


class RakshaReplay:
    """Replays checkpoint monitoring rules across plots and Rabi seasons."""

    @staticmethod
    def _coerce_dates(df: pd.DataFrame) -> pd.DataFrame:
        if df.empty:
            return df.copy()
        out = df.copy()
        out["date"] = pd.to_datetime(out["date"]).dt.date
        return out

    @staticmethod
    def _checkpoint_ndvi_value(
        ndvi_df: pd.DataFrame,
        season_start: date,
        checkpoint_dt: date,
        lookback_days: int = 21,
    ) -> float | None:
        """Return recent pre-checkpoint mean NDVI (within lookback window up to checkpoint)."""
        if ndvi_df.empty:
            return None
        win_start = max(season_start, checkpoint_dt - timedelta(days=lookback_days))
        sub = ndvi_df[(ndvi_df["date"] >= win_start) & (ndvi_df["date"] <= checkpoint_dt)]
        if sub.empty:
            # Fall back to any observation from Nov 1 up to checkpoint_dt if lookback is cloudy.
            sub = ndvi_df[(ndvi_df["date"] >= season_start) & (ndvi_df["date"] <= checkpoint_dt)]
        vals = sub["ndvi_mean"].dropna()
        if vals.empty:
            return None
        return float(vals.mean())

    @staticmethod
    def _cumulative_rainfall_to(
        weather_df: pd.DataFrame,
        season_start: date,
        checkpoint_dt: date,
    ) -> float | None:
        if weather_df.empty:
            return None
        sub = weather_df[
            (weather_df["date"] >= season_start) & (weather_df["date"] <= checkpoint_dt)
        ]
        if sub.empty:
            return None
        return float(pd.to_numeric(sub["prectotcorr_mm"], errors="coerce").fillna(0.0).sum())

    def evaluate_plot_season(
        self,
        plot_id: int,
        plot_code: str,
        irrigation_category: str,
        season: str,
        ndvi_df: pd.DataFrame,
        prior_ndvi_dfs: list[tuple[str, pd.DataFrame]],
        weather_df: pd.DataFrame,
        prior_weather_dfs: list[tuple[str, pd.DataFrame]],
        prices_df: pd.DataFrame,
    ) -> list[ReplayAlert]:
        """Evaluate Dec 15, Jan 15, and Jan 31 checkpoints for one plot-season."""
        window = parse_season_window(season)
        ndvi_clean = self._coerce_dates(ndvi_df)
        weather_clean = self._coerce_dates(weather_df)
        prices_clean = self._coerce_dates(prices_df)

        alerts: list[ReplayAlert] = []

        for ckpt_idx, ckpt_dt in enumerate(window.checkpoints):
            ckpt_iso = ckpt_dt.isoformat()

            # 1. Crop-health decline check (NDVI vs historical checkpoint average).
            curr_ckpt_ndvi = self._checkpoint_ndvi_value(ndvi_clean, window.start_date, ckpt_dt)
            hist_ckpt_values: list[float] = []
            for prior_season, prior_df in prior_ndvi_dfs:
                p_win = parse_season_window(prior_season)
                p_ckpt_dt = p_win.checkpoints[ckpt_idx]
                p_val = self._checkpoint_ndvi_value(
                    self._coerce_dates(prior_df), p_win.start_date, p_ckpt_dt
                )
                if p_val is not None:
                    hist_ckpt_values.append(p_val)

            if curr_ckpt_ndvi is None or not hist_ckpt_values:
                reason = (
                    "Insufficient cloud-free Sentinel-2 observations up to checkpoint."
                    if curr_ckpt_ndvi is None
                    else "No prior seasonal NDVI baseline available at this checkpoint."
                )
                alerts.append(
                    ReplayAlert(
                        plot_id=plot_id,
                        plot_code=plot_code,
                        season=season,
                        checkpoint_date=ckpt_iso,
                        alert_type="data_gap",
                        severity="info",
                        reason=reason,
                        suggested_action=PLAYBOOK_ACTIONS["data_gap"]["info"],
                    )
                )
            else:
                hist_avg = float(np.mean(hist_ckpt_values))
                if hist_avg > 0.0:
                    decline = (hist_avg - curr_ckpt_ndvi) / hist_avg
                    if decline >= CROP_HEALTH_DECLINE_THRESHOLD:
                        sev = "high" if decline >= CROP_HEALTH_HIGH_THRESHOLD else "medium"
                        alerts.append(
                            ReplayAlert(
                                plot_id=plot_id,
                                plot_code=plot_code,
                                season=season,
                                checkpoint_date=ckpt_iso,
                                alert_type="crop_health",
                                severity=sev,
                                reason=(
                                    f"Checkpoint NDVI declined {decline * 100:.1f}% vs. historical "
                                    f"checkpoint average ({curr_ckpt_ndvi:.3f} vs. {hist_avg:.3f})."
                                ),
                                suggested_action=PLAYBOOK_ACTIONS["crop_health"][sev],
                            )
                        )

            # 2. Cumulative rainfall deficit check (Nov 1 -> checkpoint).
            curr_rain = self._cumulative_rainfall_to(weather_clean, window.start_date, ckpt_dt)
            hist_rain_vals: list[float] = []
            for prior_season, p_wdf in prior_weather_dfs:
                p_win = parse_season_window(prior_season)
                p_rain = self._cumulative_rainfall_to(
                    self._coerce_dates(p_wdf), p_win.start_date, p_win.checkpoints[ckpt_idx]
                )
                if p_rain is not None:
                    hist_rain_vals.append(p_rain)

            if curr_rain is not None and hist_rain_vals:
                hist_rain_avg = float(np.mean(hist_rain_vals))
                if hist_rain_avg > 0.0:
                    rain_deficit_pct = (hist_rain_avg - curr_rain) / hist_rain_avg
                    if rain_deficit_pct >= RAINFALL_DEFICIT_THRESHOLD:
                        irr = irrigation_category.lower()
                        if irr == "rainfed":
                            sev = "high"
                        elif irr == "tube_well":
                            sev = "medium"
                        else:
                            sev = "low"
                        alerts.append(
                            ReplayAlert(
                                plot_id=plot_id,
                                plot_code=plot_code,
                                season=season,
                                checkpoint_date=ckpt_iso,
                                alert_type="rainfall_deficit",
                                severity=sev,
                                reason=(
                                    f"Cumulative rainfall since Nov 1 is {rain_deficit_pct * 100:.1f}% "
                                    f"below long-term average ({curr_rain:.1f} mm vs. {hist_rain_avg:.1f} mm; "
                                    f"irrigation: {irr})."
                                ),
                                suggested_action=PLAYBOOK_ACTIONS["rainfall_deficit"][sev],
                            )
                        )

            # 3. Market-price decline check (latest APMC price vs prior 30-day average).
            if not prices_clean.empty:
                daily_prices = (
                    prices_clean[prices_clean["date"] <= ckpt_dt]
                    .groupby("date", as_index=False)["modal_price"]
                    .mean()
                    .sort_values("date")
                )
                if not daily_prices.empty:
                    latest_row = daily_prices.iloc[-1]
                    latest_dt = latest_row["date"]
                    latest_price = float(latest_row["modal_price"])
                    win_30_start = ckpt_dt - timedelta(days=30)
                    prior_30 = daily_prices[
                        (daily_prices["date"] >= win_30_start) & (daily_prices["date"] < latest_dt)
                    ]
                    if not prior_30.empty:
                        avg_30 = float(prior_30["modal_price"].mean())
                        if avg_30 > 0.0:
                            price_drop = (avg_30 - latest_price) / avg_30
                            if price_drop >= MARKET_PRICE_DECLINE_THRESHOLD:
                                alerts.append(
                                    ReplayAlert(
                                        plot_id=plot_id,
                                        plot_code=plot_code,
                                        season=season,
                                        checkpoint_date=ckpt_iso,
                                        alert_type="market_price",
                                        severity="medium",
                                        reason=(
                                            f"APMC wheat modal price dropped {price_drop * 100:.1f}% "
                                            f"below prior 30-day average (INR {latest_price:.0f} vs. INR {avg_30:.0f})."
                                        ),
                                        suggested_action=PLAYBOOK_ACTIONS["market_price"]["medium"],
                                    )
                                )

        return alerts
