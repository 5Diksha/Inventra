from __future__ import annotations

import os
import sys
from contextlib import contextmanager
from pathlib import Path
from typing import Callable, TypeVar

import streamlit as st
from fastapi import HTTPException
from pydantic import ValidationError

ROOT_DIR = Path(__file__).resolve().parent.parent
BACKEND_DIR = ROOT_DIR / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


def _inject_streamlit_secrets() -> None:
    """Propagate Streamlit Cloud secrets into os.environ only when a secrets.toml exists."""
    candidate_paths = [
        ROOT_DIR / ".streamlit" / "secrets.toml",
        Path.home() / ".streamlit" / "secrets.toml",
        Path("/app/.streamlit/secrets.toml"),
    ]
    if not any(p.exists() for p in candidate_paths):
        return
    try:
        secrets = st.secrets
        for key in ("DATABASE_URL", "SECRET_KEY", "APP_ENV", "DEBUG", "MODEL_ARTIFACTS_DIR"):
            if key in secrets and str(secrets[key]).strip():
                os.environ.setdefault(key, str(secrets[key]).strip())
    except Exception:
        pass


_inject_streamlit_secrets()

from sqlalchemy.orm import sessionmaker  # noqa: E402
from app.database import Base, SessionLocal, engine  # noqa: E402
from app.main import _ensure_localized_columns  # noqa: E402
from app.models import Store, User  # noqa: E402
from app.seed import seed_database  # noqa: E402

StreamlitSessionLocal = sessionmaker(
    autocommit=False,
    autoflush=False,
    expire_on_commit=False,
    bind=engine,
)

T = TypeVar("T")


@st.cache_resource(show_spinner="Initializing INVENTRA database and research engine...")
def init_inventra_db() -> str:
    """Ensure schema tables, India columns, and sample seed data are ready once per process."""
    Base.metadata.create_all(bind=engine)
    _ensure_localized_columns()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    return str(engine.url).split("://")[0]


@contextmanager
def get_db_session():
    """Yield a transactional SQLAlchemy session with expire_on_commit=False for Streamlit safety."""
    db = StreamlitSessionLocal()
    try:
        yield db
    finally:
        db.close()


def call_backend(fn: Callable[..., T], *args, **kwargs) -> tuple[bool, T | str]:
    """Execute a backend router/service call cleanly and surface friendly error text."""
    try:
        result = fn(*args, **kwargs)
        return True, result
    except HTTPException as exc:
        return False, str(exc.detail)
    except ValidationError as exc:
        msgs = [f"{'.'.join(str(x) for x in err.get('loc', []))}: {err.get('msg')}" for err in exc.errors()]
        return False, "; ".join(msgs)
    except Exception as exc:
        return False, str(exc)


def load_active_user(db, user_id: int | None) -> User | None:
    if not user_id:
        return None
    user = db.query(User).filter(User.id == user_id).first()
    if not user or not user.is_active:
        return None
    return user


def get_accessible_stores(db, user: User) -> list[Store]:
    if user.role == "admin":
        return db.query(Store).order_by(Store.id.asc()).all()
    return db.query(Store).filter(Store.owner_id == user.id).order_by(Store.id.asc()).all()
