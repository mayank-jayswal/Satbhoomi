"""Authentication, RBAC user management, and account lockout endpoints."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, require_admin
from app.core.config import get_settings
from app.core.database import get_db
from app.core.security import create_access_token, hash_password, verify_password
from app.models.entities import User
from app.schemas.dto import LoginRequest, TokenResponse, UserCreateRequest, UserResponse
from app.services.audit_service import record_audit_event

router = APIRouter(prefix="/auth", tags=["auth"])


def _as_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


@router.post("/login", response_model=TokenResponse)
async def login(
    payload: LoginRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
) -> TokenResponse:
    """Authenticate user with Argon2id verification, lockout enforcement, and audit logging."""
    settings = get_settings()
    now = datetime.now(timezone.utc)

    user = await db.scalar(select(User).where(User.username == payload.username))
    if user is None:
        await record_audit_event(
            db,
            user_id=None,
            action="LOGIN_FAILED",
            entity_type="user",
            entity_id=payload.username,
            details={"reason": "unknown_username"},
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    locked_until = _as_utc(user.locked_until)
    if locked_until is not None and locked_until > now:
        await record_audit_event(
            db,
            user_id=user.id,
            action="LOGIN_BLOCKED_LOCKED",
            entity_type="user",
            entity_id=user.id,
            details={"locked_until": locked_until.isoformat()},
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail=f"Account temporarily locked until {locked_until.isoformat()}.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="User account is inactive.",
        )

    if not verify_password(payload.password, user.password_hash):
        user.failed_login_attempts += 1
        details = {"failed_attempts": user.failed_login_attempts}
        if user.failed_login_attempts >= settings.MAX_FAILED_LOGIN_ATTEMPTS:
            user.locked_until = now + timedelta(minutes=settings.LOCKOUT_DURATION_MINUTES)
            details["locked_until"] = user.locked_until.isoformat()
        await record_audit_event(
            db,
            user_id=user.id,
            action="LOGIN_FAILED",
            entity_type="user",
            entity_id=user.id,
            details=details,
        )
        await db.commit()
        if user.locked_until and _as_utc(user.locked_until) > now:
            raise HTTPException(
                status_code=status.HTTP_423_LOCKED,
                detail=(
                    f"Account locked for {settings.LOCKOUT_DURATION_MINUTES} minutes "
                    "after repeated failed login attempts."
                ),
            )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid username or password.",
        )

    # Successful login: reset lockout counters and emit immutable audit entry.
    user.failed_login_attempts = 0
    user.locked_until = None
    token = create_access_token(subject=user.username, role=user.role, user_id=user.id)

    await record_audit_event(
        db,
        user_id=user.id,
        action="LOGIN_SUCCESS",
        entity_type="user",
        entity_id=user.id,
        details={"username": user.username, "role": user.role},
    )
    await db.commit()

    return TokenResponse(
        access_token=token,
        expires_in_minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES,
        username=user.username,
        role=user.role,
    )


@router.post("/users", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreateRequest,
    admin_user: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> UserResponse:
    """Create a new officer or admin user (admin role required)."""
    existing = await db.scalar(select(User).where(User.username == payload.username))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Username '{payload.username}' already exists.",
        )

    user = User(
        username=payload.username,
        full_name=payload.full_name,
        password_hash=hash_password(payload.password),
        role=payload.role,
        is_active=True,
    )
    db.add(user)
    await db.flush()

    await record_audit_event(
        db,
        user_id=admin_user.id,
        action="USER_CREATED",
        entity_type="user",
        entity_id=user.id,
        details={"created_username": user.username, "role": user.role},
    )
    await db.commit()
    await db.refresh(user)
    return UserResponse.model_validate(user)


@router.get("/users", response_model=list[UserResponse])
async def list_users(
    _admin_user: Annotated[User, Depends(require_admin)],
    db: Annotated[AsyncSession, Depends(get_db)],
) -> list[UserResponse]:
    """List registered users (admin role required)."""
    users = (await db.scalars(select(User).order_by(User.id))).all()
    return [UserResponse.model_validate(u) for u in users]


@router.get("/me", response_model=UserResponse)
async def read_current_user(
    current_user: Annotated[User, Depends(get_current_user)],
) -> UserResponse:
    """Return profile details for the authenticated user."""
    return UserResponse.model_validate(current_user)
