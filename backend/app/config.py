import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / ".env")


class Settings:
    APP_NAME: str = os.getenv("APP_NAME", "INVENTRA — Intelligent Inventory Optimization System")
    APP_ENV: str = os.getenv("APP_ENV", "development")
    DEBUG: bool = os.getenv("DEBUG", "true").lower() == "true"

    DATABASE_URL: str = os.getenv("DATABASE_URL", f"sqlite:///{(BASE_DIR / 'inventra.db').as_posix()}")
    SECRET_KEY: str = os.getenv("SECRET_KEY", "inventra-local-dev-secret-key-2026-research-project")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = int(os.getenv("ACCESS_TOKEN_EXPIRE_MINUTES", "720"))

    CORS_ORIGINS: list[str] = [
        origin.strip()
        for origin in os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
        if origin.strip()
    ]

    MODEL_ARTIFACTS_DIR: Path = (BASE_DIR / os.getenv("MODEL_ARTIFACTS_DIR", "./models_artifacts")).resolve()
    XGBOOST_MODEL_FILE: str = os.getenv("XGBOOST_MODEL_FILE", "xgboost_demand_model.json")
    XGBOOST_PREPROCESSOR_FILE: str = os.getenv("XGBOOST_PREPROCESSOR_FILE", "xgboost_preprocessor.joblib")
    DQN_CHECKPOINT_FILE: str = os.getenv("DQN_CHECKPOINT_FILE", "dqn_agent_ep120.pt")
    RESEARCH_DATASET_FILE: str = os.getenv("RESEARCH_DATASET_FILE", "research_historical_demand.csv")


settings = Settings()
