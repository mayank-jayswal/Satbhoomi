"""Raksha checkpoint alert replay and alert query endpoints."""

from __future__ import annotations

from collections import Counter
from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_officer_or_admin
from app.core.database import get_db
from app.models.entities import Alert, Plot, User
from app.schemas.dto import AlertResponse, RakshaReplayRequest, RakshaReplaySummary
from app.services.pipeline_service import PipelineService

router = APIRouter(prefix="/raksha", tags=["raksha"])


@router.post("/replay", response_model=RakshaReplaySummary)
async def trigger_raksha_replay(
    payload: RakshaReplayRequest,
    current_user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> RakshaReplaySummary:
    """Replay Dec 15, Jan 15, and Jan 31 monitoring checkpoints across plots and seasons."""
    pipeline = PipelineService()
    seasons_evaluated, plots_evaluated, alerts = await pipeline.run_raksha_replay(
        db=db,
        user_id=current_user.id,
        season=payload.season,
        plot_id=payload.plot_id,
        replace_existing=payload.replace_existing,
        use_live_connectors=False,
    )
    await db.commit()

    plot_ids = list({a.plot_id for a in alerts})
    plot_map: dict[int, Plot] = {}
    if plot_ids:
        plots = (await db.scalars(select(Plot).where(Plot.id.in_(plot_ids)))).all()
        plot_map = {p.id: p for p in plots}

    counts = Counter(a.alert_type for a in alerts)
    alert_dtos = []
    for a in alerts:
        p = plot_map.get(a.plot_id)
        alert_dtos.append(
            AlertResponse(
                id=a.id,
                plot_id=a.plot_id,
                plot_code=p.plot_code if p else None,
                taluka=p.taluka if p else None,
                latitude=p.latitude if p else None,
                longitude=p.longitude if p else None,
                season=a.season,
                checkpoint_date=a.checkpoint_date,
                alert_type=a.alert_type,
                severity=a.severity,
                reason=a.reason,
                suggested_action=a.suggested_action,
                created_at=a.created_at,
            )
        )

    return RakshaReplaySummary(
        seasons_evaluated=seasons_evaluated,
        plots_evaluated=plots_evaluated,
        total_alerts=len(alert_dtos),
        counts_by_type=dict(counts),
        alerts=alert_dtos,
    )


@router.get("/alerts", response_model=list[AlertResponse])
async def list_alerts(
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    season: str | None = Query(default=None),
    plot_id: int | None = Query(default=None),
    alert_type: str | None = Query(default=None),
) -> list[AlertResponse]:
    """List Raksha alerts joined with plot coordinates for dashboard playbook and map."""
    stmt = (
        select(Alert, Plot)
        .join(Plot, Alert.plot_id == Plot.id)
        .order_by(Alert.season.desc(), Alert.checkpoint_date.desc(), Alert.id.desc())
    )
    if season is not None:
        stmt = stmt.where(Alert.season == season)
    if plot_id is not None:
        stmt = stmt.where(Alert.plot_id == plot_id)
    if alert_type is not None:
        stmt = stmt.where(Alert.alert_type == alert_type)

    rows = (await db.execute(stmt.limit(2000))).all()
    return [
        AlertResponse(
            id=a.id,
            plot_id=a.plot_id,
            plot_code=p.plot_code,
            taluka=p.taluka,
            latitude=p.latitude,
            longitude=p.longitude,
            season=a.season,
            checkpoint_date=a.checkpoint_date,
            alert_type=a.alert_type,
            severity=a.severity,
            reason=a.reason,
            suggested_action=a.suggested_action,
            created_at=a.created_at,
        )
        for a, p in rows
    ]
