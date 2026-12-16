# INVENTRA System Architecture & Database Schema

## 1. Security & Tenant Isolation
- **Password Security:** Argon2id hashing via `argon2-cffi`.
- **Sessions:** JWT (`HS256`) signed tokens paired with a `user_sessions` table storing `jti`, expiration, and `revoked_at`. Logout and "Revoke Other Sessions" immediately invalidate tokens server-side.
- **Role-Based Access Control (RBAC):** FastAPI dependencies (`require_admin`, `get_current_user`, `verify_store_access`) enforce access on every endpoint—never relying solely on frontend visibility.
- **Shopkeeper Isolation:** Every operational query verifies `store.owner_id == current_user.id`. Cross-tenant requests return `HTTP 403`.

## 2. Database Tables
- `users`, `user_sessions`
- `stores` (multi-store ownership + configurable `allow_negative_stock`)
- `suppliers`
- `products` (unique `(store_id, sku)` constraint)
- `inventory_movements` (immutable audit ledger of stock changes)
- `purchase_orders`, `purchase_order_items` (Draft/Pending/Approved/Rejected/Partially received/Received/Cancelled)
- `sales`, `sale_items` (atomic deduction + partial/full returns)
- `alerts_recommendations` (`source_type` separates `rule_reorder` vs `ml_dqn_integrated`)
- `forecast_runs`, `optimization_runs`
- `audit_logs`

## 3. ML Integration Architecture (`backend/app/ml/`)
- `research_constants.py`: Immutable recorded research benchmark values & 37-day simulation trajectories.
- `xgboost_service.py`: Loads XGBoost + preprocessing pipeline if artifacts exist; provides Pandas CSV schema validator (`date, sku, demand, lag_1, lag_7, rolling_mean_7, day_of_week, is_weekend, unit_price`).
- `dqn_service.py`: PyTorch 6-state, 7-action (`[0, 250, 500, 750, 1000, 1250, 1500]`) `QNetwork` loader + simulator fallback in `DEMO_MODE`.
- `integrated_service.py`: Runs the 9-step forecast -> environment -> RL -> diagnostics -> confirmation workflow without altering stock or creating POs until confirmed by the shopkeeper.
