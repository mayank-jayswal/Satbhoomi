"""Read-only endpoint for inspecting the immutable audit ledger."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_officer_or_admin
from app.core.database import get_db
from app.models.entities import AuditLedger, User
from app.schemas.dto import AuditLedgerResponse

router = APIRouter(prefix="/audit", tags=["audit"])


@router.get("/ledger", response_model=list[AuditLedgerResponse])
async def list_audit_ledger(
    _user: Annotated[User, Depends(require_officer_or_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
    limit: int = Query(default=100, ge=1, le=500),
    action: str | None = Query(default=None),
) -> list[AuditLedgerResponse]:
    """Return recent entries from the insert-only audit_ledger table."""
    stmt = select(AuditLedger).order_by(AuditLedger.id.desc()).limit(limit)
    if action:
        stmt = stmt.where(AuditLedger.action == action)
    rows = (await db.scalars(stmt)).all()
    return [AuditLedgerResponse.model_validate(r) for r in rows]
