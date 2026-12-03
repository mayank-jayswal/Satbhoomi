"""Relational database schema definitions using SQLAlchemy 2.0 mapped columns."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    """Return timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class User(Base):
    """Bank officer or administrator user account."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    username: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(128), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    role: Mapped[str] = mapped_column(String(32), nullable=False, default="officer")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    failed_login_attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class Plot(Base):
    """Synthetic or prototype agricultural plot centroid in Anand district."""

    __tablename__ = "plots"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plot_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    taluka: Mapped[str] = mapped_column(String(64), nullable=False, default="Anand")
    latitude: Mapped[float] = mapped_column(Float, nullable=False)
    longitude: Mapped[float] = mapped_column(Float, nullable=False)
    plot_area_ha: Mapped[float] = mapped_column(Float, nullable=False)
    irrigation_category: Mapped[str] = mapped_column(String(32), nullable=False)
    insurance_indicator: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    is_synthetic: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    external_identifier: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    feature_snapshots: Mapped[list[FeatureSnapshot]] = relationship(
        back_populates="plot", cascade="all, delete-orphan"
    )
    assessments: Mapped[list[Assessment]] = relationship(
        back_populates="plot", cascade="all, delete-orphan"
    )
    alerts: Mapped[list[Alert]] = relationship(
        back_populates="plot", cascade="all, delete-orphan"
    )
    consent_records: Mapped[list[ConsentRecord]] = relationship(
        back_populates="plot", cascade="all, delete-orphan"
    )


class FeatureSnapshot(Base):
    """Frozen pre-cutoff (<= Jan 31) feature snapshot and NDVI proxy label per plot-season."""

    __tablename__ = "feature_snapshots"
    __table_args__ = (UniqueConstraint("plot_id", "season", name="uq_snapshot_plot_season"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plot_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("plots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    season: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    cutoff_date: Mapped[str] = mapped_column(String(16), nullable=False)
    features_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False)
    proxy_label: Mapped[str] = mapped_column(String(32), nullable=False, default="unlabelled")
    seasonal_peak_ndvi: Mapped[float | None] = mapped_column(Float, nullable=True)
    prior_peak_baseline: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    plot: Mapped[Plot] = relationship(back_populates="feature_snapshots")


class Assessment(Base):
    """Deterministic AgronomicRulesBaseline v2.0 decision-support assessment."""

    __tablename__ = "assessments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plot_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("plots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    feature_snapshot_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("feature_snapshots.id", ondelete="SET NULL"), nullable=True
    )
    season: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    model_version: Mapped[str] = mapped_column(
        String(64), nullable=False, default="satbhoomi-rules-v2.0-relative-20261114"
    )
    score: Mapped[float | None] = mapped_column(Float, nullable=True)
    risk_band: Mapped[str] = mapped_column(String(32), nullable=False)
    reasons_json: Mapped[list[str]] = mapped_column(JSON, nullable=False, default=list)
    scenario_overrides_json: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    is_what_if: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    plot: Mapped[Plot] = relationship(back_populates="assessments")


class Alert(Base):
    """Raksha checkpoint alert or data-gap notice for supportive officer action."""

    __tablename__ = "alerts"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plot_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("plots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    season: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    checkpoint_date: Mapped[str] = mapped_column(String(16), nullable=False)
    alert_type: Mapped[str] = mapped_column(String(32), nullable=False)
    severity: Mapped[str] = mapped_column(String(16), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    suggested_action: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    plot: Mapped[Plot] = relationship(back_populates="alerts")


class AuditLedger(Base):
    """Append-only audit log protected by SQLite BEFORE UPDATE / BEFORE DELETE triggers."""

    __tablename__ = "audit_ledger"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    timestamp: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    action: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(64), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False)
    details: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)


class ConsentRecord(Base):
    """Prototype-level farmer consent lifecycle record."""

    __tablename__ = "consent_records"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    plot_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("plots.id", ondelete="CASCADE"), nullable=False, index=True
    )
    consent_status: Mapped[str] = mapped_column(String(32), nullable=False, default="granted")
    consent_scope: Mapped[str] = mapped_column(
        String(128), nullable=False, default="satellite_credit_decision_support"
    )
    recorded_by_user_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    plot: Mapped[Plot] = relationship(back_populates="consent_records")
