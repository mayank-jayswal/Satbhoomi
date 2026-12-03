"""Plot portfolio, plot creation, context datasets, and farmer consent endpoints."""

from __future__ import annotations

from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_officer_or_admin
from app.core.database import get_db
from app.geospatial.market import MarketDataConnector
from app.geospatial.seasons import parse_season_window
from app.geospatial.sentinel import Sentinel2Processor
from app.geospatial.weather import WeatherConnector
from app.models.entities import Alert, Assessment, ConsentRecord, Plot, User
from app.schemas.dto import (
    ConsentCreateRequest,
    ConsentResponse,
    PlotCreateRequest,
    PlotPortfolioSummary,
    PlotResponse,
)
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/plots", tags=["plots"])


@router.get("", response_model=list[PlotPortfolioSummary])
async def list_portfolio_plots(
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[PlotPortfolioSummary]:
    """List all plots with latest risk band, alert count, and last assessment date."""
    plots = (await db.scalars(select(Plot).order_by(Plot.id))).all()
    if not plots:
        return []

    alert_rows = (
        await db.execute(
            select(Alert.plot_id, func.count(Alert.id))
            .where(Alert.alert_type != "data_gap")
            .group_by(Alert.plot_id)
        )
    ).all()
    alert_counts = {pid: int(cnt) for pid, cnt in alert_rows}

    assessments = (
        await db.scalars(
            select(Assessment)
            .where(Assessment.is_what_if.is_(False))
            .order_by(Assessment.created_at.desc(), Assessment.id.desc())
        )
    ).all()
    latest_by_plot: dict[int, Assessment] = {}
    for a in assessments:
        latest_by_plot.setdefault(a.plot_id, a)

    summaries: list[PlotPortfolioSummary] = []
    for p in plots:
        latest = latest_by_plot.get(p.id)
        summaries.append(
            PlotPortfolioSummary(
                id=p.id,
                plot_code=p.plot_code,
                taluka=p.taluka,
                latitude=p.latitude,
                longitude=p.longitude,
                plot_area_ha=p.plot_area_ha,
                irrigation_category=p.irrigation_category,
                insurance_indicator=p.insurance_indicator,
                is_synthetic=p.is_synthetic,
                external_identifier=p.external_identifier,
                created_at=p.created_at,
                latest_risk_band=latest.risk_band if latest else None,
                latest_score=latest.score if latest else None,
                alert_count=alert_counts.get(p.id, 0),
                last_assessment_at=latest.created_at if latest else None,
            )
        )
    return summaries


@router.post("", response_model=PlotResponse, status_code=status.HTTP_201_CREATED)
async def create_plot(
    payload: PlotCreateRequest,
    current_user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PlotResponse:
    """Register a synthetic plot centroid (ALLOW_REAL_DATA=false enforced on schema)."""
    existing = await db.scalar(select(Plot).where(Plot.plot_code == payload.plot_code))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Plot with plot_code '{payload.plot_code}' already exists.",
        )

    plot = Plot(
        plot_code=payload.plot_code,
        taluka=payload.taluka,
        latitude=payload.latitude,
        longitude=payload.longitude,
        plot_area_ha=payload.plot_area_ha,
        irrigation_category=payload.irrigation_category,
        insurance_indicator=payload.insurance_indicator,
        is_synthetic=payload.is_synthetic,
        external_identifier=payload.external_identifier,
        created_by_user_id=current_user.id,
    )
    db.add(plot)
    await db.flush()

    await record_audit_event(
        db,
        user_id=current_user.id,
        action="PLOT_CREATED",
        entity_type="plot",
        entity_id=plot.id,
        details={"plot_code": plot.plot_code, "irrigation_category": plot.irrigation_category},
    )
    await db.commit()
    await db.refresh(plot)
    return PlotResponse.model_validate(plot)


@router.get("/context/district-yield")
async def get_district_yield_context(
    _user: Annotated[User, Depends(require_officer_or_admin)],
) -> dict[str, Any]:
    """Return synthetic Anand district wheat yield records (aggregate context only)."""
    df = MarketDataConnector().load_district_yield()
    return {
        "notice": "Synthetic aggregate district-level context only; never used as plot-level ground truth.",
        "records": df.to_dict(orient="records"),
    }


@router.get("/context/apmc-prices")
async def get_apmc_prices_context(
    _user: Annotated[User, Depends(require_officer_or_admin)],
    limit: int = 100,
) -> dict[str, Any]:
    """Return synthetic Anand & Umreth APMC wheat price records."""
    df = MarketDataConnector().load_apmc_prices().tail(limit)
    df["date"] = df["date"].astype(str)
    return {
        "notice": "Synthetic sample APMC wheat modal price records for prototype market-volatility context.",
        "records": df.to_dict(orient="records"),
    }


@router.get("/{plot_id}/timeseries/{season}")
async def get_plot_pre_cutoff_timeseries(
    plot_id: int,
    season: str,
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> dict[str, Any]:
    """Return cached pre-cutoff (<= Jan 31) NDVI and precipitation series for charting."""
    import pandas as pd

    plot = await db.scalar(select(Plot).where(Plot.id == plot_id))
    if plot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found.")

    win = parse_season_window(season)
    sentinel = Sentinel2Processor()
    cache_file = sentinel._cache_file(
        plot.plot_code, win.start_date, win.end_date, apply_pb04_correction=True
    )
    ndvi_points: list[dict[str, Any]] = []
    if cache_file.exists():
        df = pd.read_parquet(cache_file)
        if not df.empty:
            df["date"] = pd.to_datetime(df["date"]).dt.date
            pre = df[(df["date"] >= win.start_date) & (df["date"] <= win.cutoff_date)].sort_values("date")
            ndvi_points = [
                {"date": row["date"].isoformat(), "ndvi_mean": float(row["ndvi_mean"])}
                for _, row in pre.iterrows()
            ]

    weather = WeatherConnector()
    rain_points: list[dict[str, Any]] = []
    try:
        wdf = await weather.fetch_season_precipitation(season=season)
        if not wdf.empty:
            wpre = wdf[(wdf["date"] >= win.start_date) & (wdf["date"] <= win.cutoff_date)].sort_values("date")
            rain_points = [
                {"date": row["date"].isoformat(), "prectotcorr_mm": float(row["prectotcorr_mm"])}
                for _, row in wpre.iterrows()
            ]
    except Exception:
        rain_points = []

    return {
        "plot_id": plot.id,
        "plot_code": plot.plot_code,
        "season": season,
        "cutoff_date": win.cutoff_date.isoformat(),
        "ndvi": ndvi_points,
        "rainfall": rain_points,
    }


@router.get("/{plot_id}", response_model=PlotResponse)
async def get_plot(
    plot_id: int,
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> PlotResponse:
    """Fetch a single plot by ID."""
    plot = await db.scalar(select(Plot).where(Plot.id == plot_id))
    if plot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found.")
    return PlotResponse.model_validate(plot)


@router.post("/consent", response_model=ConsentResponse, status_code=status.HTTP_201_CREATED)
async def record_consent(
    payload: ConsentCreateRequest,
    current_user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ConsentResponse:
    """Record farmer consent status for a plot (prototype lifecycle endpoint)."""
    plot = await db.scalar(select(Plot).where(Plot.id == payload.plot_id))
    if plot is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Plot not found.")

    consent = ConsentRecord(
        plot_id=payload.plot_id,
        consent_status=payload.consent_status,
        consent_scope=payload.consent_scope,
        recorded_by_user_id=current_user.id,
        notes=payload.notes,
    )
    db.add(consent)
    await db.flush()

    await record_audit_event(
        db,
        user_id=current_user.id,
        action="CONSENT_RECORDED",
        entity_type="consent_record",
        entity_id=consent.id,
        details={"plot_id": payload.plot_id, "consent_status": payload.consent_status},
    )
    await db.commit()
    await db.refresh(consent)
    return ConsentResponse.model_validate(consent)


@router.get("/{plot_id}/consent", response_model=list[ConsentResponse])
async def list_plot_consent(
    plot_id: int,
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[ConsentResponse]:
    """List recorded consent history for a plot."""
    rows = (
        await db.scalars(
            select(ConsentRecord)
            .where(ConsentRecord.plot_id == plot_id)
            .order_by(ConsentRecord.recorded_at.desc())
        )
    ).all()
    return [ConsentResponse.model_validate(r) for r in rows]
