"""Initial schema for SatBhoomi Score + Raksha with audit immutability triggers.

Revision ID: 0001_initial_schema
Revises: None
Create Date: 2026-12-01
"""

from __future__ import annotations

import sqlalchemy as sa
from alembic import op

revision = "0001_initial_schema"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("username", sa.String(length=64), nullable=False),
        sa.Column("full_name", sa.String(length=128), nullable=False),
        sa.Column("password_hash", sa.String(length=256), nullable=False),
        sa.Column("role", sa.String(length=32), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("failed_login_attempts", sa.Integer(), nullable=False),
        sa.Column("locked_until", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("username"),
    )
    op.create_index("ix_users_username", "users", ["username"], unique=True)

    op.create_table(
        "plots",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("plot_code", sa.String(length=64), nullable=False),
        sa.Column("taluka", sa.String(length=64), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False),
        sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("plot_area_ha", sa.Float(), nullable=False),
        sa.Column("irrigation_category", sa.String(length=32), nullable=False),
        sa.Column("insurance_indicator", sa.Integer(), nullable=False),
        sa.Column("is_synthetic", sa.Boolean(), nullable=False),
        sa.Column("external_identifier", sa.String(length=128), nullable=True),
        sa.Column("created_by_user_id", sa.Integer(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["created_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("plot_code"),
    )
    op.create_index("ix_plots_plot_code", "plots", ["plot_code"], unique=True)

    op.create_table(
        "feature_snapshots",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("plot_id", sa.Integer(), nullable=False),
        sa.Column("season", sa.String(length=16), nullable=False),
        sa.Column("cutoff_date", sa.String(length=16), nullable=False),
        sa.Column("features_json", sa.JSON(), nullable=False),
        sa.Column("proxy_label", sa.String(length=32), nullable=False),
        sa.Column("seasonal_peak_ndvi", sa.Float(), nullable=True),
        sa.Column("prior_peak_baseline", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["plot_id"], ["plots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("plot_id", "season", name="uq_snapshot_plot_season"),
    )
    op.create_index("ix_feature_snapshots_plot_id", "feature_snapshots", ["plot_id"], unique=False)
    op.create_index("ix_feature_snapshots_season", "feature_snapshots", ["season"], unique=False)

    op.create_table(
        "assessments",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("plot_id", sa.Integer(), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("feature_snapshot_id", sa.Integer(), nullable=True),
        sa.Column("season", sa.String(length=16), nullable=False),
        sa.Column("model_version", sa.String(length=64), nullable=False),
        sa.Column("score", sa.Float(), nullable=True),
        sa.Column("risk_band", sa.String(length=32), nullable=False),
        sa.Column("reasons_json", sa.JSON(), nullable=False),
        sa.Column("scenario_overrides_json", sa.JSON(), nullable=True),
        sa.Column("is_what_if", sa.Boolean(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["feature_snapshot_id"], ["feature_snapshots.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["plot_id"], ["plots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_assessments_plot_id", "assessments", ["plot_id"], unique=False)
    op.create_index("ix_assessments_season", "assessments", ["season"], unique=False)

    op.create_table(
        "alerts",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("plot_id", sa.Integer(), nullable=False),
        sa.Column("season", sa.String(length=16), nullable=False),
        sa.Column("checkpoint_date", sa.String(length=16), nullable=False),
        sa.Column("alert_type", sa.String(length=32), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("suggested_action", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(["plot_id"], ["plots.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_alerts_plot_id", "alerts", ["plot_id"], unique=False)
    op.create_index("ix_alerts_season", "alerts", ["season"], unique=False)

    op.create_table(
        "audit_ledger",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("user_id", sa.Integer(), nullable=True),
        sa.Column("action", sa.String(length=64), nullable=False),
        sa.Column("entity_type", sa.String(length=64), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False),
        sa.Column("details", sa.JSON(), nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_audit_ledger_action", "audit_ledger", ["action"], unique=False)

    op.create_table(
        "consent_records",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("plot_id", sa.Integer(), nullable=False),
        sa.Column("consent_status", sa.String(length=32), nullable=False),
        sa.Column("consent_scope", sa.String(length=128), nullable=False),
        sa.Column("recorded_by_user_id", sa.Integer(), nullable=True),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.ForeignKeyConstraint(["plot_id"], ["plots.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["recorded_by_user_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_consent_records_plot_id", "consent_records", ["plot_id"], unique=False)

    # SQLite immutability triggers for the insert-only audit ledger.
    op.execute(
        """
        CREATE TRIGGER prevent_audit_update
        BEFORE UPDATE ON audit_ledger
        BEGIN
            SELECT RAISE(ABORT, 'Audit ledger is immutable');
        END;
        """
    )
    op.execute(
        """
        CREATE TRIGGER prevent_audit_delete
        BEFORE DELETE ON audit_ledger
        BEGIN
            SELECT RAISE(ABORT, 'Audit ledger is immutable');
        END;
        """
    )


def downgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS prevent_audit_delete;")
    op.execute("DROP TRIGGER IF EXISTS prevent_audit_update;")
    op.drop_table("consent_records")
    op.drop_table("audit_ledger")
    op.drop_table("alerts")
    op.drop_table("assessments")
    op.drop_table("feature_snapshots")
    op.drop_table("plots")
    op.drop_table("users")
