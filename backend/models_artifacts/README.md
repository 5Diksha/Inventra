# Research Model Artifacts Directory

Place the trained research artifacts here to switch INVENTRA from **DEMO MODE** to **ARTIFACT-BACKED INFERENCE MODE**:

1. `xgboost_demand_model.json` (or `.ubj` / `.joblib`): Trained XGBoost regressor model.
2. `xgboost_preprocessor.joblib`: Preprocessing pipeline / scaler / encoder / feature schema metadata (`feature_columns`).
3. `dqn_agent_ep120.pt`: PyTorch state dictionary for the trained 6-state, 7-action Deep Q-Network agent (best recorded checkpoint: Episode 120 of 200, seed 42).
4. `research_historical_demand.csv`: Compatible historical research dataset for forecast validation.

## Behavior When Artifacts Are Absent

- INVENTRA checks this directory on startup and before inference calls.
- When artifacts are missing, the ML services explicitly report `mode: "DEMO_MODE"` and `artifacts_loaded: false`.
- The UI displays clear **DEMO MODE** banners and never misrepresents synthetic/simulated fallback outputs as real trained-model predictions.
- Recorded research metrics (MAE `74.1223`, RMSE `89.1504`, WAPE `23.9585%`) and the 37-day evaluation benchmarks are displayed strictly as recorded research results from the experimental setup.
