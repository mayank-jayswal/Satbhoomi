"""SatBhoomi Score v2.0 assessment and What-If scenario endpoints."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_officer_or_admin
from app.core.database import get_db
from app.models.entities import Assessment, FeatureSnapshot, Plot, User
from app.schemas.dto import AssessmentResponse, AssessmentRunRequest, WhatIfRequest
from app.services.pipeline_service import PipelineService

router = APIRouter(prefix="/assessments", tags=["assessments"])


def _to_response(
    assessment: Assessment,
    features: dict,
) -> AssessmentResponse:
    non_causal = (
        "Scenario output reflects deterministic rule re-evaluation under officer-supplied "
        "assumptions; differences from the observed baseline are NOT causal estimates."
        if assessment.is_what_if
        else None
    )
    return AssessmentResponse(
        id=assessment.id,
        plot_id=assessment.plot_id,
        season=assessment.season,
        model_version=assessment.model_version,
        score=assessment.score,
        risk_band=assessment.risk_band,
        reasons=list(assessment.reasons_json or []),
        features=features,
        is_what_if=assessment.is_what_if,
        scenario_overrides=assessment.scenario_overrides_json,
        non_causal_notice=non_causal,
        created_at=assessment.created_at,
    )


@router.post("/run", response_model=AssessmentResponse, status_code=status.HTTP_201_CREATED)
async def run_assessment(
    payload: AssessmentRunRequest,
    current_user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AssessmentResponse:
    """Run deterministic AgronomicRulesBaseline v2.0 scoring for a plot and Rabi season."""
    plot = await db.scalar(select(Plot).where(Plot.id == payload.plot_id))
    if plot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found.")

    pipeline = PipelineService()
    assessment, snapshot, _ = await pipeline.run_assessment(
        db=db,
        plot=plot,
        season=payload.season,
        user_id=current_user.id,
        use_live_connectors=payload.use_live_connectors,
    )
    await db.commit()
    await db.refresh(assessment)
    return _to_response(assessment, snapshot.features_json)


@router.post("/what-if", response_model=AssessmentResponse, status_code=status.HTTP_201_CREATED)
async def run_what_if_assessment(
    payload: WhatIfRequest,
    current_user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> AssessmentResponse:
    """Evaluate a non-causal What-If scenario by overriding selected pre-cutoff inputs."""
    plot = await db.scalar(select(Plot).where(Plot.id == payload.plot_id))
    if plot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found.")

    overrides = payload.overrides.model_dump(exclude_none=True)
    if not overrides:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one What-If override field must be provided.",
        )

    pipeline = PipelineService()
    assessment, snapshot, _ = await pipeline.run_assessment(
        db=db,
        plot=plot,
        season=payload.season,
        user_id=current_user.id,
        use_live_connectors=False,
        overrides=overrides,
    )
    merged_features = dict(snapshot.features_json)
    merged_features.update(overrides)
    await db.commit()
    await db.refresh(assessment)
    return _to_response(assessment, merged_features)


@router.get("", response_model=list[AssessmentResponse])
async def list_assessments(
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    plot_id: int | None = Query(default=None),
    season: str | None = Query(default=None),
) -> list[AssessmentResponse]:
    """List persisted assessments with their frozen feature snapshots."""
    stmt = select(Assessment).order_by(Assessment.created_at.desc(), Assessment.id.desc())
    if plot_id is not None:
        stmt = stmt.where(Assessment.plot_id == plot_id)
    if season is not None:
        stmt = stmt.where(Assessment.season == season)
    rows = (await db.scalars(stmt.limit(200))).all()

    snap_ids = [r.feature_snapshot_id for r in rows if r.feature_snapshot_id is not None]
    snap_map: dict[int, dict] = {}
    if snap_ids:
        snaps = (
            await db.scalars(select(FeatureSnapshot).where(FeatureSnapshot.id.in_(snap_ids)))
        ).all()
        snap_map = {s.id: s.features_json for s in snaps}

    output: list[AssessmentResponse] = []
    for row in rows:
        base_features = dict(snap_map.get(row.feature_snapshot_id or -1, {}))
        if row.scenario_overrides_json:
            base_features.update(row.scenario_overrides_json)
        output.append(_to_response(row, base_features))
    return output


@router.get("/{plot_id}/snapshot/{season}")
async def get_feature_snapshot(
    plot_id: int,
    season: str,
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> dict:
    """Return stored pre-cutoff FeatureSnapshot and proxy label for a plot-season."""
    snap = await db.scalar(
        select(FeatureSnapshot).where(
            FeatureSnapshot.plot_id == plot_id,
            FeatureSnapshot.season == season,
        )
    )
    if snap is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Feature snapshot not found for plot and season.",
        )
    return {
        "id": snap.id,
        "plot_id": snap.plot_id,
        "season": snap.season,
        "cutoff_date": snap.cutoff_date,
        "proxy_label": snap.proxy_label,
        "seasonal_peak_ndvi": snap.seasonal_peak_ndvi,
        "prior_peak_baseline": snap.prior_peak_baseline,
        "features": snap.features_json,
    }
