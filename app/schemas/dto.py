"""Pydantic v2 DTOs including ALLOW_REAL_DATA=false PII guardrails."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.core.config import get_settings

IrrigationType = Literal["rainfed", "tube_well", "canal"]
RoleType = Literal["admin", "officer"]
ConsentStatusType = Literal["granted", "revoked", "pending"]


class TokenResponse(BaseModel):
    """JWT bearer token response."""

    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    username: str
    role: str


class LoginRequest(BaseModel):
    """User login payload."""

    username: str = Field(min_length=2, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class UserCreateRequest(BaseModel):
    """Admin-only user creation payload."""

    username: str = Field(min_length=3, max_length=64, pattern=r"^[a-zA-Z0-9_.-]+$")
    full_name: str = Field(min_length=2, max_length=128)
    password: str = Field(min_length=8, max_length=128)
    role: RoleType = "officer"


class UserResponse(BaseModel):
    """Public user representation (never exposes password hash)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    username: str
    full_name: str
    role: str
    is_active: bool
    failed_login_attempts: int
    locked_until: datetime | None
    created_at: datetime


class PlotCreateRequest(BaseModel):
    """Create a plot centroid; enforces ALLOW_REAL_DATA=false prototype guard."""

    plot_code: str = Field(min_length=3, max_length=64)
    taluka: str = Field(default="Anand", min_length=2, max_length=64)
    latitude: float = Field(ge=21.5, le=23.5)
    longitude: float = Field(ge=72.0, le=74.0)
    plot_area_ha: float = Field(gt=0.05, le=50.0)
    irrigation_category: IrrigationType
    insurance_indicator: int = Field(default=0, ge=0, le=1)
    is_synthetic: bool = True
    external_identifier: str | None = Field(
        default=None,
        description="Real farmer/borrower identifier (blocked when ALLOW_REAL_DATA=false).",
    )

    @model_validator(mode="after")
    def enforce_synthetic_guard(self) -> PlotCreateRequest:
        """Block creation of plots with real farmer identifiers when ALLOW_REAL_DATA=false."""
        settings = get_settings()
        if not settings.ALLOW_REAL_DATA:
            if not self.is_synthetic:
                raise ValueError(
                    "ALLOW_REAL_DATA is false: only synthetic plots (is_synthetic=true) are permitted."
                )
            if self.external_identifier and self.external_identifier.strip():
                raise ValueError(
                    "ALLOW_REAL_DATA is false: external_identifier (real farmer PII) is prohibited."
                )
            lowered = self.plot_code.lower()
            for forbidden in ("aadhaar", "pan_", "kcc_", "farmer_", "real_"):
                if forbidden in lowered:
                    raise ValueError(
                        "ALLOW_REAL_DATA is false: plot_code appears to reference a real farmer identifier."
                    )
        return self


class PlotResponse(BaseModel):
    """Plot metadata with optional portfolio summary fields."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    plot_code: str
    taluka: str
    latitude: float
    longitude: float
    plot_area_ha: float
    irrigation_category: str
    insurance_indicator: int
    is_synthetic: bool
    external_identifier: str | None
    created_at: datetime


class PlotPortfolioSummary(PlotResponse):
    """Plot enriched with latest assessment band, alert count, and last assessment timestamp."""

    latest_risk_band: str | None = None
    latest_score: float | None = None
    alert_count: int = 0
    last_assessment_at: datetime | None = None


class AssessmentRunRequest(BaseModel):
    """Run deterministic AgronomicRulesBaseline v2.0 assessment for a plot-season."""

    plot_id: int
    season: str = Field(pattern=r"^\d{4}-\d{2}$")
    use_live_connectors: bool = True


class WhatIfOverrides(BaseModel):
    """Optional scenario adjustments for officer What-If exploration (non-causal)."""

    pre_cutoff_ndvi_mean: float | None = Field(default=None, ge=-1.0, le=1.0)
    pre_cutoff_rainfall_total: float | None = Field(default=None, ge=0.0, le=5000.0)
    pre_cutoff_rainfall_deficit: float | None = Field(default=None, ge=-1000.0, le=1000.0)
    pre_cutoff_price_volatility: float | None = Field(default=None, ge=0.0, le=5000.0)
    irrigation_category: IrrigationType | None = None


class WhatIfRequest(BaseModel):
    """What-If scenario simulation request."""

    plot_id: int
    season: str = Field(pattern=r"^\d{4}-\d{2}$")
    overrides: WhatIfOverrides


class AssessmentResponse(BaseModel):
    """Decision-support assessment output (never an automated approve/reject decision)."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    plot_id: int
    season: str
    model_version: str
    score: float | None
    risk_band: str
    reasons: list[str]
    features: dict[str, Any]
    is_what_if: bool
    scenario_overrides: dict[str, Any] | None = None
    decision_support_notice: str = (
        "Heuristic decision-support indicator only (not a calibrated probability or "
        "automated loan decision). Final credit judgment remains with the human officer."
    )
    non_causal_notice: str | None = None
    created_at: datetime


class RakshaReplayRequest(BaseModel):
    """Trigger Raksha checkpoint alert replay for one season or all 5 seasons."""

    season: str | None = Field(default=None, pattern=r"^\d{4}-\d{2}$")
    plot_id: int | None = None
    replace_existing: bool = True


class AlertResponse(BaseModel):
    """Raksha checkpoint alert record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    plot_id: int
    plot_code: str | None = None
    taluka: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    season: str
    checkpoint_date: str
    alert_type: str
    severity: str
    reason: str
    suggested_action: str
    created_at: datetime


class RakshaReplaySummary(BaseModel):
    """Summary counts returned after running Raksha replay."""

    seasons_evaluated: list[str]
    plots_evaluated: int
    total_alerts: int
    counts_by_type: dict[str, int]
    alerts: list[AlertResponse]


class ConsentCreateRequest(BaseModel):
    """Prototype-level farmer consent record payload."""

    plot_id: int
    consent_status: ConsentStatusType = "granted"
    consent_scope: str = Field(default="satellite_credit_decision_support", max_length=128)
    notes: str | None = Field(default=None, max_length=500)


class ConsentResponse(BaseModel):
    """Stored consent lifecycle record."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    plot_id: int
    consent_status: str
    consent_scope: str
    recorded_by_user_id: int | None
    recorded_at: datetime
    notes: str | None


class AuditLedgerResponse(BaseModel):
    """Immutable audit log entry."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    timestamp: datetime
    user_id: int | None
    action: str
    entity_type: str
    entity_id: str
    details: dict[str, Any]
