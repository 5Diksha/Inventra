# INVENTRA — Intelligent Inventory Optimization System

**Project Title:** *Intelligent Inventory Optimization Using Predictive Analytics and Reinforcement Learning*

INVENTRA is a full-stack retail inventory intelligence platform built for a final-year Data Science research project. It combines multi-store operational inventory management with an XGBoost demand forecasting service, a Deep Q-Network (DQN) replenishment policy optimizer, an integrated 9-step decision workflow, and a 37-day experimental benchmark dashboard.

---

## Architecture & Technology Stack

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, Framer Motion (with `prefers-reduced-motion` support), Recharts, Lucide React.
- **Backend:** Python 3.10+, FastAPI, SQLAlchemy 2.0, Pydantic v2, Argon2id password hashing, JWT bearer sessions with database session revocation (`user_sessions`).
- **Database:** SQLite (`backend/inventra.db`) out of the box with zero external credentials; PostgreSQL supported via `DATABASE_URL` in `backend/.env`.
- **Data Processing & Exports:** Pandas, NumPy, fpdf2 (structured CSV & PDF exports).
- **Machine Learning Layer:** XGBoost (`xgboost`) & PyTorch (`torch`) model-service wrappers with explicit artifact loading, feature schema validation, and clearly labelled **DEMO MODE** fallback when trained model files are absent.

---

## Demo Accounts (Seeded Automatically)

| Role | Email | Password | Scope |
|---|---|---|---|
| **Admin** | `admin@inventra.ai` | `Admin@2026` | Platform metrics, shopkeeper activation/deactivation, role permissions, audit history |
| **Shopkeeper 1** | `shopkeeper@inventra.ai` | `Shop@2026` | **Sharma General Stores** (`STR-SGS-01`, Pune) & **FreshMart Pune — Kothrud** (`STR-FMP-02`) |
| **Shopkeeper 2** | `priya.retail@inventra.ai` | `Retail@2026` | **Patil Supermarket** (`STR-PSM-01`, Bengaluru) — demonstrates strict tenant isolation |

*All shop names, customer profiles, GSTINs, PIN codes, and phone numbers in the database are fictional demo records formatted in INR (₹) and `DD-MM-YYYY`.*

---

## Local Setup & Run Instructions

### 1. Backend Setup

```powershell
cd backend
python -m venv --system-site-packages .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env  # Already pre-created for local SQLite
uvicorn app.main:app --reload --port 8000
```

- FastAPI Swagger docs: `http://127.0.0.1:8000/docs`
- Health check: `http://127.0.0.1:8000/api/health`

### 2. Frontend Setup

```powershell
cd frontend
npm install
npm run dev
```

- Open `http://localhost:5173` (Vite proxies `/api/*` directly to `http://127.0.0.1:8000`).

### 3. Optional Quick Launch (Windows PowerShell)

```powershell
.\start.ps1
```

### 4. Running Automated Backend Tests

```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

---

## Research Model Artifacts & Honesty Policy

Place trained research artifacts in `backend/models_artifacts/` to switch from `DEMO_MODE` to `ARTIFACT_MODEL`:
- `xgboost_demand_model.json`
- `xgboost_preprocessor.joblib`
- `dqn_agent_ep120.pt`
- `research_historical_demand.csv`

When artifacts are absent:
- Endpoints and UI banners clearly display **DEMO MODE** and never misrepresent heuristic/simulated outputs as trained-model inference.
- Recorded research metrics (**XGBoost MAE `74.1223`, RMSE `89.1504`, WAPE `23.9585%`**) and **37-day evaluation benchmarks** (**DQN cost `27,267.85` / 531 stockouts / `95.361%` fulfilment** vs Forecast Baseline **`43,834.90`** and No-Replenishment **`208,981.60`**) are labelled strictly as recorded simulation setup results.
- Research datasets and operational shopkeeper databases remain cleanly decoupled; models are never automatically retrained from operational transactions.

---

## Explicit Project Exclusions (Future Work)

The following capabilities are intentionally excluded from this release:
- Live external POS hardware/webhook integrations
- Live external inventory synchronization
- Live supplier API ordering integrations
- Separate native Android application
- Product pricing optimization
- Perishable-product expiry optimization
- Multi-warehouse supply-chain optimization
