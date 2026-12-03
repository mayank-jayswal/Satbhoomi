"""Tests verifying SQLite triggers enforce audit_ledger immutability."""

from __future__ import annotations

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.audit_service import record_audit_event


@pytest.mark.asyncio
async def test_audit_ledger_blocks_update_and_delete(db_session: AsyncSession) -> None:
    entry = await record_audit_event(
        db_session,
        user_id=1,
        action="TEST_EVENT",
        entity_type="plot",
        entity_id="1",
        details={"note": "immutable check"},
    )
    await db_session.commit()
    entry_id = entry.id

    with pytest.raises((IntegrityError, OperationalError)) as upd_exc:
        await db_session.execute(
            text("UPDATE audit_ledger SET action = 'TAMPERED' WHERE id = :id"),
            {"id": entry_id},
        )
    assert "immutable" in str(upd_exc.value).lower()
    await db_session.rollback()

    with pytest.raises((IntegrityError, OperationalError)) as del_exc:
        await db_session.execute(
            text("DELETE FROM audit_ledger WHERE id = :id"),
            {"id": entry_id},
        )
    assert "immutable" in str(del_exc.value).lower()
    await db_session.rollback()
