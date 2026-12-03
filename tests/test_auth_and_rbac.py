"""Tests for Argon2id/JWT auth, account lockout, RBAC, and synthetic data guardrails."""

from __future__ import annotations

import httpx
import pytest

from app.core.security import decode_access_token


async def _login(client: httpx.AsyncClient, username: str, password: str) -> httpx.Response:
    return await client.post(
        "/api/v1/auth/login",
        json={"username": username, "password": password},
    )


@pytest.mark.asyncio
async def test_login_returns_valid_hs256_jwt(client: httpx.AsyncClient) -> None:
    resp = await _login(client, "admin", "Admin@123")
    assert resp.status_code == 200
    body = resp.json()
    assert body["token_type"] == "bearer"
    assert body["expires_in_minutes"] == 30
    claims = decode_access_token(body["access_token"])
    assert claims["sub"] == "admin"
    assert claims["role"] == "admin"


@pytest.mark.asyncio
async def test_account_lockout_after_five_failed_attempts(client: httpx.AsyncClient) -> None:
    for attempt in range(4):
        resp = await _login(client, "officer1", f"WrongPass{attempt}")
        assert resp.status_code == 401

    # 5th failed attempt triggers 15-minute account lockout (423 Locked).
    resp_fifth = await _login(client, "officer1", "WrongPass5")
    assert resp_fifth.status_code == 423

    # Even with the correct password, the locked account must reject login.
    resp_correct = await _login(client, "officer1", "Officer@123")
    assert resp_correct.status_code == 423


@pytest.mark.asyncio
async def test_rbac_only_admin_can_create_users(client: httpx.AsyncClient) -> None:
    officer_login = await _login(client, "officer1", "Officer@123")
    officer_token = officer_login.json()["access_token"]

    denied = await client.post(
        "/api/v1/auth/users",
        headers={"Authorization": f"Bearer {officer_token}"},
        json={
            "username": "officer2",
            "full_name": "Second Officer",
            "password": "Password@123",
            "role": "officer",
        },
    )
    assert denied.status_code == 403

    admin_login = await _login(client, "admin", "Admin@123")
    admin_token = admin_login.json()["access_token"]
    created = await client.post(
        "/api/v1/auth/users",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "username": "officer2",
            "full_name": "Second Officer",
            "password": "Password@123",
            "role": "officer",
        },
    )
    assert created.status_code == 201
    assert created.json()["username"] == "officer2"


@pytest.mark.asyncio
async def test_allow_real_data_false_blocks_pii_plots(client: httpx.AsyncClient) -> None:
    officer_login = await _login(client, "officer1", "Officer@123")
    token = officer_login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    # Real non-synthetic flag rejected
    r1 = await client.post(
        "/api/v1/plots",
        headers=headers,
        json={
            "plot_code": "ANAND-TEST-01",
            "taluka": "Anand",
            "latitude": 22.56,
            "longitude": 72.95,
            "plot_area_ha": 1.1,
            "irrigation_category": "rainfed",
            "insurance_indicator": 0,
            "is_synthetic": False,
        },
    )
    assert r1.status_code == 422

    # External real farmer identifier rejected
    r2 = await client.post(
        "/api/v1/plots",
        headers=headers,
        json={
            "plot_code": "ANAND-TEST-02",
            "taluka": "Anand",
            "latitude": 22.56,
            "longitude": 72.95,
            "plot_area_ha": 1.1,
            "irrigation_category": "canal",
            "insurance_indicator": 1,
            "is_synthetic": True,
            "external_identifier": "AADHAAR-9999-0000",
        },
    )
    assert r2.status_code == 422

    # Valid synthetic plot accepted
    r3 = await client.post(
        "/api/v1/plots",
        headers=headers,
        json={
            "plot_code": "ANAND-SYN-TEST",
            "taluka": "Anand",
            "latitude": 22.56,
            "longitude": 72.95,
            "plot_area_ha": 1.1,
            "irrigation_category": "tube_well",
            "insurance_indicator": 1,
            "is_synthetic": True,
        },
    )
    assert r3.status_code == 201
