"""AgronomicRulesBaseline v2.0 deterministic risk-scoring engine.

Note on calibration and scope:
    Scores (Low = 10, Medium = 45, High = 85) are heuristic decision-support
    encodings, NOT calibrated default probabilities. This engine evaluates
    vegetation-decline and weather stress proxies for human loan officers and
    never emits automated loan approval, rejection, or recovery decisions.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np

MODEL_VERSION = "satbhoomi-rules-v2.0-relative-20261114"

SCORE_MAP: dict[str, float] = {
    "low": 10.0,
    "medium": 45.0,
    "high": 85.0,
}

# Risk bands: Low (0-34), Medium (35-69), High (70-100)
MODERATE_VEGETATION_DECLINE_THRESHOLD = 0.15
ACUTE_VEGETATION_DECLINE_THRESHOLD = 0.25
SEVERE_RAINFALL_DEFICIT_FRACTION = 0.30


@dataclass(frozen=True)
class ScoringResult:
    """Output of AgronomicRulesBaseline v2.0 for a single plot-season."""

    model_version: str
    score: float | None
    risk_band: str
    reasons: list[str]
    flags: list[str]
    baseline_ndvi_mean: float | None
    relative_ndvi_decline: float | None
    is_calibrated_probability: bool = False


class AgronomicRulesBaseline:
    """Deterministic, explainable rules engine for in-season Rabi wheat stress."""

    model_version: str = MODEL_VERSION

    def score(
        self,
        features: dict[str, Any],
        prior_pre_cutoff_ndvi_means: list[float],
        prior_rainfall_totals: list[float] | None = None,
    ) -> ScoringResult:
        """Compute risk score, band, and up to 3 plain-language reasons.

        Args:
            features: Dictionary of 12 pre-cutoff features from FeatureBuilder.
            prior_pre_cutoff_ndvi_means: Prior seasons' pre_cutoff_ndvi_mean values
                for this plot (expanding historical baseline).
            prior_rainfall_totals: Optional prior seasons' pre_cutoff_rainfall_total
                values for relative rainfall deficit context.
        """
        current_ndvi = features.get("pre_cutoff_ndvi_mean")
        valid_prior_ndvi = [float(v) for v in prior_pre_cutoff_ndvi_means if v is not None]

        # Insufficient data guard: first season or missing pre-cutoff NDVI observations.
        if current_ndvi is None or not valid_prior_ndvi:
            return ScoringResult(
                model_version=self.model_version,
                score=None,
                risk_band="insufficient_data",
                reasons=[
                    "Insufficient historical baseline: at least one prior completed season "
                    "with pre-cutoff NDVI is required for relative comparison."
                ],
                flags=["insufficient_data"],
                baseline_ndvi_mean=None,
                relative_ndvi_decline=None,
            )

        baseline_ndvi = float(np.mean(valid_prior_ndvi))
        if baseline_ndvi <= 0.0:
            return ScoringResult(
                model_version=self.model_version,
                score=None,
                risk_band="insufficient_data",
                reasons=["Historical NDVI baseline is non-positive; cannot compute relative lag."],
                flags=["insufficient_data"],
                baseline_ndvi_mean=round(baseline_ndvi, 6),
                relative_ndvi_decline=None,
            )

        relative_decline = (baseline_ndvi - float(current_ndvi)) / baseline_ndvi
        irrigation = str(features.get("irrigation_category", "rainfed")).lower()
        rainfall_deficit = float(features.get("pre_cutoff_rainfall_deficit") or 0.0)
        rainfall_total = float(features.get("pre_cutoff_rainfall_total") or 0.0)
        prior_stress_count = int(features.get("prior_stress_count") or 0)

        # Compute relative rainfall deficit percentage when historical rainfall > 0.
        prior_rain_vals = [float(x) for x in (prior_rainfall_totals or []) if x is not None]
        if prior_rain_vals and float(np.mean(prior_rain_vals)) > 0.0:
            rain_avg = float(np.mean(prior_rain_vals))
            rain_deficit_pct = (rain_avg - rainfall_total) / rain_avg
        elif rainfall_deficit > 0.0 and (rainfall_total + rainfall_deficit) > 0.0:
            rain_avg = rainfall_total + rainfall_deficit
            rain_deficit_pct = rainfall_deficit / rain_avg
        else:
            rain_deficit_pct = 0.0

        flags: list[str] = []
        reasons: list[str] = []
        risk_band = "low"

        # Rule 1: Vegetation lag relative to plot's expanding historical baseline.
        if relative_decline >= ACUTE_VEGETATION_DECLINE_THRESHOLD:
            flags.append("acute_vegetation_lag")
            reasons.append(
                f"NDVI declined {relative_decline * 100:.1f}% vs. historical baseline "
                f"({current_ndvi:.3f} vs. {baseline_ndvi:.3f})"
            )
            risk_band = "high"
        elif relative_decline >= MODERATE_VEGETATION_DECLINE_THRESHOLD:
            flags.append("moderate_vegetation_lag")
            reasons.append(
                f"NDVI declined {relative_decline * 100:.1f}% vs. historical baseline "
                f"({current_ndvi:.3f} vs. {baseline_ndvi:.3f})"
            )
            risk_band = "medium"

        # Rule 2: Rainfall deficit (severe condition applies only to rainfed plots).
        if rain_deficit_pct >= SEVERE_RAINFALL_DEFICIT_FRACTION:
            if irrigation == "rainfed":
                flags.append("severe_rainfed_rainfall_deficit")
                reasons.append(
                    f"Rainfall deficit {rain_deficit_pct * 100:.1f}% below normal on rainfed plot"
                )
                # Elevate rainfed severe rainfall deficit: high if combined with vegetation lag,
                # or at least medium if vegetation lag was below 15%.
                if risk_band == "medium":
                    risk_band = "high"
                elif risk_band == "low":
                    risk_band = "medium"
            else:
                flags.append("secondary_irrigated_rainfall_deficit")
                reasons.append(
                    f"Rainfall deficit {rain_deficit_pct * 100:.1f}% below normal "
                    f"(secondary factor for {irrigation} irrigation)"
                )
                if risk_band == "low" and prior_stress_count >= 1:
                    risk_band = "medium"

        # Rule 3: Historical proxy-stress recurrence.
        if prior_stress_count > 0:
            flags.append("prior_proxy_stress")
            reasons.append(
                f"Prior vegetation-decline stress observed in {prior_stress_count} prior season(s)"
            )
            if prior_stress_count >= 2 and risk_band == "medium":
                risk_band = "high"

        # Ensure at least one plain-language reason when risk is low.
        if not reasons:
            if relative_decline <= 0.0:
                reasons.append(
                    f"Pre-cutoff NDVI is {abs(relative_decline) * 100:.1f}% above/at historical baseline "
                    f"({current_ndvi:.3f} vs. {baseline_ndvi:.3f})"
                )
            else:
                reasons.append(
                    f"Pre-cutoff NDVI within normal range ({relative_decline * 100:.1f}% below baseline)"
                )
            if irrigation in {"canal", "tube_well"}:
                reasons.append(f"Plot has {irrigation.replace('_', ' ')} irrigation access")

        score = SCORE_MAP[risk_band]
        return ScoringResult(
            model_version=self.model_version,
            score=score,
            risk_band=risk_band,
            reasons=reasons[:3],
            flags=flags,
            baseline_ndvi_mean=round(baseline_ndvi, 6),
            relative_ndvi_decline=round(relative_decline, 6),
        )
