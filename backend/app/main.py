from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text
from .config import settings
from .database import Base, SessionLocal, engine
from .routers import (
    admin,
    alerts,
    analytics,
    auth,
    csv_import,
    inventory,
    ml,
    products,
    purchase_orders,
    reports,
    sales,
    stores,
    suppliers,
)
from .seed import seed_database


def _ensure_localized_columns() -> None:
    """Safely add India localization columns to existing SQLite tables and enforce INR default."""
    if not str(engine.url).startswith("sqlite"):
        return
    alters = [
        ("stores", "state", "VARCHAR(80)"),
        ("stores", "pincode", "VARCHAR(12)"),
        ("stores", "gstin", "VARCHAR(25)"),
        ("suppliers", "state", "VARCHAR(80)"),
        ("suppliers", "pincode", "VARCHAR(12)"),
        ("suppliers", "gstin", "VARCHAR(25)"),
        ("products", "hsn_code", "VARCHAR(16)"),
        ("products", "gst_rate_pct", "FLOAT NOT NULL DEFAULT 5.0"),
    ]
    with engine.begin() as conn:
        for table, col, ddl in alters:
            cols = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()}
            if col not in cols:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {ddl}"))
        conn.execute(text("UPDATE stores SET currency = 'INR' WHERE currency = 'USD'"))


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_localized_columns()
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title=settings.APP_NAME,
    version="1.0.0",
    description=(
        "INVENTRA — Intelligent Inventory Optimization Using Predictive Analytics "
        "(XGBoost) and Reinforcement Learning (DQN)."
    ),
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(admin.router)
app.include_router(stores.router)
app.include_router(suppliers.router)
app.include_router(products.router)
app.include_router(inventory.router)
app.include_router(purchase_orders.router)
app.include_router(sales.router)
app.include_router(alerts.router)
app.include_router(csv_import.router)
app.include_router(reports.router)
app.include_router(analytics.router)
app.include_router(ml.router)


@app.get("/api/health")
def health_check():
    return {"status": "healthy", "app": settings.APP_NAME}
