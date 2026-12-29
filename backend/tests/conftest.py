"""Pytest fixtures for Urraka backend test suite."""

from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# Configure isolated test environment BEFORE importing app modules
_tmp_dir = tempfile.TemporaryDirectory()
os.environ["APP_ENV"] = "test"
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp_dir.name) / 'test_urraka.db'}"
os.environ["STORAGE_BACKEND"] = "database"
os.environ["SECRET_KEY"] = "test-secret-key-with-more-than-32-characters-0123456789"
os.environ["AI_PROVIDER"] = "local"

from app.config import get_settings  # noqa: E402

get_settings.cache_clear()

from app.database import engine  # noqa: E402
from app.main import create_app  # noqa: E402
from app.security import login_rate_limiter  # noqa: E402


@pytest.fixture(scope="session")
def client():
    app = create_app()
    with TestClient(app) as tc:
        yield tc
    engine.dispose()
    _tmp_dir.cleanup()


@pytest.fixture(autouse=True)
def reset_rate_limiter():
    login_rate_limiter._hits.clear()
    yield
    login_rate_limiter._hits.clear()


def register_and_login(client: TestClient, email: str, password: str = "CiberSegura#2026!", full_name: str = "Auditor Demo"):
    resp = client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "full_name": full_name,
            "organization": "SecLab Corp",
            "password": password,
        },
    )
    if resp.status_code == 409:
        resp = client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert resp.status_code in (200, 201), resp.text
    data = resp.json()
    return data["access_token"], data["refresh_token"], data["user"]
