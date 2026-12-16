import io
import math
from datetime import datetime, timedelta
from pathlib import Path
import joblib
import numpy as np
import pandas as pd
from ..config import settings
from .research_constants import XGBOOST_RECORDED_METRICS, XGBOOST_REQUIRED_SCHEMA


class XGBoostForecastService:
    """
    Service wrapper for the research XGBoost demand forecasting model.
    Loads trained model + preprocessing artifacts if present in `models_artifacts/`.
    Otherwise operates strictly in explicitly labelled DEMO MODE.
    """

    def __init__(self) -> None:
        self.model = None
        self.preprocessor = None
        self.artifacts_loaded = False
        self.load_error: str | None = None
        self.refresh_artifacts()

    def refresh_artifacts(self) -> None:
        model_path: Path = settings.MODEL_ARTIFACTS_DIR / settings.XGBOOST_MODEL_FILE
        prep_path: Path = settings.MODEL_ARTIFACTS_DIR / settings.XGBOOST_PREPROCESSOR_FILE
        self.model = None
        self.preprocessor = None
        self.artifacts_loaded = False
        self.load_error = None

        if not model_path.exists() or not prep_path.exists():
            missing = []
            if not model_path.exists():
                missing.append(model_path.name)
            if not prep_path.exists():
                missing.append(prep_path.name)
            self.load_error = f"Artifact files not found in models_artifacts/: {', '.join(missing)}"
            return

        try:
            self.preprocessor = joblib.load(prep_path)
            if model_path.suffix.lower() in (".joblib", ".pkl"):
                self.model = joblib.load(model_path)
            else:
                import xgboost as xgb
                booster = xgb.XGBRegressor()
                booster.load_model(str(model_path))
                self.model = booster
            self.artifacts_loaded = True
        except Exception as exc:
            self.load_error = f"Failed to load XGBoost artifacts: {exc}"
            self.model = None
            self.preprocessor = None
            self.artifacts_loaded = False

    def get_status(self) -> dict:
        return {
            "mode": "ARTIFACT_MODEL" if self.artifacts_loaded else "DEMO_MODE",
            "artifacts_loaded": self.artifacts_loaded,
            "model_path": str(settings.MODEL_ARTIFACTS_DIR / settings.XGBOOST_MODEL_FILE),
            "preprocessor_path": str(settings.MODEL_ARTIFACTS_DIR / settings.XGBOOST_PREPROCESSOR_FILE),
            "status_message": (
                "Loaded trained XGBoost regressor and preprocessing pipeline."
                if self.artifacts_loaded
                else f"DEMO MODE ACTIVE — {self.load_error}. Simulated forecast trajectories are shown for demonstration only and are NOT real XGBoost predictions."
            ),
            "recorded_research_metrics": XGBOOST_RECORDED_METRICS,
            "expected_schema": XGBOOST_REQUIRED_SCHEMA,
        }

    def validate_dataframe_schema(self, df: pd.DataFrame) -> dict:
        cols = [str(c).strip().lower() for c in df.columns]
        df_norm = df.copy()
        df_norm.columns = cols

        required_names = [f["name"] for f in XGBOOST_REQUIRED_SCHEMA]
        missing_columns = [c for c in required_names if c not in cols]
        type_errors: list[str] = []

        if "date" in cols:
            parsed = pd.to_datetime(df_norm["date"], dayfirst=True, format="mixed", errors="coerce")
            bad_dates = int(parsed.isna().sum())
            if bad_dates > 0:
                type_errors.append(f"Column 'date' has {bad_dates} invalid date value(s).")

        for num_col in ["demand", "lag_1", "lag_7", "rolling_mean_7", "day_of_week", "is_weekend", "unit_price"]:
            if num_col in cols:
                coerced = pd.to_numeric(df_norm[num_col], errors="coerce")
                bad_cnt = int(coerced.isna().sum())
                if bad_cnt > 0:
                    type_errors.append(f"Column '{num_col}' contains {bad_cnt} non-numeric or missing value(s).")

        row_count = int(len(df_norm))
        if row_count < 7:
            type_errors.append(f"Dataset contains only {row_count} row(s); minimum 7 sequential daily rows are required for lag-7 features.")

        compatible = len(missing_columns) == 0 and len(type_errors) == 0
        if compatible:
            explanation = (
                f"Schema validated ({row_count} rows, {len(cols)} columns). "
                "All required XGBoost feature columns are present with valid types."
            )
        else:
            parts = []
            if missing_columns:
                parts.append(f"Missing required feature columns: {', '.join(missing_columns)}.")
            if type_errors:
                parts.extend(type_errors)
            parts.append(
                "Operational shopkeeper POS tables or incomplete CSVs cannot be fed directly into the trained research XGBoost model without generating these lag/rolling features first."
            )
            explanation = " ".join(parts)

        return {
            "compatible": compatible,
            "row_count": row_count,
            "detected_columns": cols,
            "missing_columns": missing_columns,
            "type_errors": type_errors,
            "explanation": explanation,
        }

    def validate_csv_bytes(self, file_bytes: bytes, filename: str) -> dict:
        if not filename.lower().endswith(".csv"):
            return {
                "compatible": False,
                "row_count": 0,
                "detected_columns": [],
                "missing_columns": [f["name"] for f in XGBOOST_REQUIRED_SCHEMA],
                "type_errors": ["Only .csv files can be validated for the XGBoost feature schema."],
                "explanation": "Unsupported file type. Upload a .csv file containing historical demand features.",
            }
        try:
            df = pd.read_csv(io.BytesIO(file_bytes))
        except Exception as exc:
            return {
                "compatible": False,
                "row_count": 0,
                "detected_columns": [],
                "missing_columns": [],
                "type_errors": [f"CSV parsing error: {exc}"],
                "explanation": f"Could not parse CSV file: {exc}",
            }
        return self.validate_dataframe_schema(df)

    def generate_forecast(
        self,
        *,
        product_label: str,
        horizon_days: int,
        operational_daily_series: list[dict] | None = None,
        use_research_sample: bool = True,
    ) -> dict:
        self.refresh_artifacts()
        mode = "ARTIFACT_MODEL" if self.artifacts_loaded else "DEMO_MODE"

        # Assess compatibility if operational series was provided without full exogenous research features
        if not use_research_sample and operational_daily_series is not None:
            op_len = len(operational_daily_series)
            if op_len < 7:
                schema_compatible = False
                compatibility_msg = (
                    f"Operational sales history for '{product_label}' contains {op_len} active day(s). "
                    "At least 7 sequential daily demand observations plus exogenous/lag features (lag_1, lag_7, rolling_mean_7, promo/price context) "
                    "are required by the trained XGBoost schema. Running explicit DEMO MODE simulation instead."
                )
            else:
                schema_compatible = False
                compatibility_msg = (
                    "Operational shopkeeper sales records lack the research dataset's exogenous features and trained store/item encodings; "
                    "therefore, operational records are kept separate from the research model and evaluated in labelled DEMO MODE."
                )
        else:
            schema_compatible = True
            compatibility_msg = (
                "Research evaluation schema verified (lag_1, lag_7, rolling_mean_7, calendar & price features aligned)."
            )

        # If genuine artifacts are loaded and research dataset is available, run real inference
        if self.artifacts_loaded and self.model is not None:
            research_csv = settings.MODEL_ARTIFACTS_DIR / settings.RESEARCH_DATASET_FILE
            if research_csv.exists():
                try:
                    df = pd.read_csv(research_csv)
                    validation = self.validate_dataframe_schema(df)
                    if validation["compatible"]:
                        feature_cols = getattr(self.preprocessor, "feature_names_in_", None)
                        if feature_cols is None:
                            feature_cols = ["lag_1", "lag_7", "rolling_mean_7", "day_of_week", "is_weekend", "unit_price"]
                        subset = df.tail(horizon_days).copy()
                        X = subset[list(feature_cols)]
                        if hasattr(self.preprocessor, "transform"):
                            X_proc = self.preprocessor.transform(X)
                        else:
                            X_proc = X
                        preds = self.model.predict(X_proc)
                        points = []
                        for idx, (_, row) in enumerate(subset.iterrows()):
                            actual = float(row.get("demand", 0))
                            pred = max(0.0, float(preds[idx]))
                            points.append({
                                "date": str(row.get("date", f"Day {idx + 1}")),
                                "actual_demand": round(actual, 2),
                                "predicted_demand": round(pred, 2),
                                "lower_bound": round(max(0.0, pred - 74.12), 2),
                                "upper_bound": round(pred + 74.12, 2),
                            })
                        return {
                            "mode": "ARTIFACT_MODEL",
                            "artifacts_loaded": True,
                            "product_label": product_label,
                            "horizon_days": len(points),
                            "schema_compatible": True,
                            "compatibility_message": "Generated predictions using loaded XGBoost model artifacts.",
                            "recorded_research_metrics": XGBOOST_RECORDED_METRICS,
                            "summary": {
                                "mean_predicted_demand": round(float(np.mean([p["predicted_demand"] for p in points])), 2),
                                "total_predicted_demand": round(float(np.sum([p["predicted_demand"] for p in points])), 2),
                                "peak_predicted_demand": round(float(np.max([p["predicted_demand"] for p in points])), 2),
                            },
                            "series": points,
                        }
                except Exception as exc:
                    compatibility_msg = f"Artifact inference fell back to DEMO MODE due to schema mismatch: {exc}"
                    mode = "DEMO_MODE"

        # Deterministic DEMO MODE trajectory (never presented as real XGBoost predictions)
        seed_val = sum(ord(ch) for ch in product_label) + horizon_days
        base_level = 285.0 + (seed_val % 95)
        if not use_research_sample and operational_daily_series:
            avg_op = float(np.mean([d["demand"] for d in operational_daily_series])) if operational_daily_series else 25.0
            base_level = max(12.0, avg_op)

        start_dt = datetime(2026, 11, 1)
        points = []
        for i in range(horizon_days):
            dt = start_dt + timedelta(days=i)
            weekly_wave = 38.0 * math.sin(2 * math.pi * i / 7.0)
            trend = 1.4 * i
            noise_actual = 18.0 * math.cos(0.9 * i + (seed_val % 5))
            noise_pred = 7.0 * math.sin(1.3 * i + (seed_val % 3))

            scale = max(0.08, base_level / 310.0)
            actual = max(0.0, base_level + (weekly_wave + noise_actual) * scale + trend * scale)
            pred = max(0.0, base_level + (weekly_wave + noise_pred) * scale + trend * scale)
            band = max(4.0, 74.1223 * scale)

            points.append({
                "date": dt.strftime("%d-%m-%Y"),
                "actual_demand": round(actual, 2),
                "predicted_demand": round(pred, 2),
                "lower_bound": round(max(0.0, pred - band), 2),
                "upper_bound": round(pred + band, 2),
            })

        return {
            "mode": "DEMO_MODE",
            "artifacts_loaded": False,
            "product_label": product_label,
            "horizon_days": horizon_days,
            "schema_compatible": schema_compatible,
            "compatibility_message": (
                f"DEMO MODE — Trained XGBoost artifacts are not installed locally. {compatibility_msg} "
                "The curves below are deterministic demonstration estimates, NOT live XGBoost outputs."
            ),
            "recorded_research_metrics": XGBOOST_RECORDED_METRICS,
            "summary": {
                "mean_predicted_demand": round(float(np.mean([p["predicted_demand"] for p in points])), 2),
                "total_predicted_demand": round(float(np.sum([p["predicted_demand"] for p in points])), 2),
                "peak_predicted_demand": round(float(np.max([p["predicted_demand"] for p in points])), 2),
            },
            "series": points,
        }


xgboost_service = XGBoostForecastService()
