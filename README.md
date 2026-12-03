# SatBhoomi Score + Raksha

**Explainable Satellite-Assisted Agricultural Credit Decision-Support Prototype (Rabi Wheat — Anand District, Gujarat)**

SatBhoomi Score + Raksha is an original, deterministic decision-support prototype designed for agricultural credit officers evaluating Rabi wheat plots in **Anand district, Gujarat, India**. It combines:

- **SatBhoomi Score (`AgronomicRulesBaseline v2.0`)**: A deterministic, rules-based in-season risk assessment (`satbhoomi-rules-v2.0-relative-20261114`) strictly restricted to pre-cut-off features available on or before **January 31** of each Rabi season (`Nov 1 – Apr 15`). Scores (`Low = 10`, `Medium = 45`, `High = 85`) are heuristic encodings for decision support—not calibrated probabilities—and ML training is intentionally frozen due to proxy-label scarcity.
- **Raksha Alert Replay**: A checkpoint monitoring engine evaluated at **December 15**, **January 15**, and **January 31** across crop-health (NDVI decline `>= 15%`), cumulative rainfall deficit (`>= 30%`, weighted by irrigation category), APMC market-price drops (`>= 20%`), and observation `data_gap` notices. Every alert pairs with supportive officer outreach actions (field visits, irrigation checks, PMFBY insurance assistance, mandi guidance).

> **Human-in-the-Loop Guardrail:** Every credit decision remains exclusively with a human bank officer. SatBhoomi never outputs automated `approve`, `reject`, or loan recovery decisions, and `ALLOW_REAL_DATA=false` blocks real farmer PII.

---

## Key Features & Officer Workflows

1. **Authentication, RBAC & Audit Governance**: Argon2id password hashing, HS256 JWT (`30`-minute expiry), `5`-attempt / `15`-minute account lockout, `admin`/`officer` role separation, consent lifecycle tracking, and an insert-only `audit_ledger` protected by SQLite `BEFORE UPDATE` and `BEFORE DELETE` triggers.
2. **Portfolio Dashboard**: KPI overview, interactive **Leaflet** map of 21 Anand district synthetic plot centroids, risk-band distribution charts, APMC wheat modal price trends, and district aggregate yield context.
3. **Synthetic Plot Registration & Consent**: Register synthetic centroids (`ALLOW_REAL_DATA=false` Pydantic guard) and record farmer consent history.
4. **Score Assessment**: Run `AgronomicRulesBaseline v2.0` per plot-season with top-3 plain-language reasons, interactive pre-cut-off (`<= Jan 31`) Sentinel-2 NDVI and NASA POWER rainfall charts, and frozen 12-feature snapshots.
5. **What-If Scenario Explorer**: Re-evaluate deterministic rules under officer-supplied NDVI, rainfall, price-volatility, or irrigation assumptions with explicit non-causal notices.
6. **Raksha Monitoring & Replay**: Replay checkpoints across individual or all 5 Rabi seasons (`2020-21` through `2024-25`) with spatial severity mapping.
7. **Alert Playbook**: Supportive action cards filtered by alert type and severity.
8. **Relief Report View**: Printable HTML briefing referencing the RBI `33%` crop-loss threshold strictly as regulatory context.
9. **Farmer Summary Preview**: Template-based Gujarati (`ગુજરાતી`) and Hindi (`हिन्दी`) summaries (marked as unreviewed prototype templates).

---

## Tech Stack

| Layer | Technology | Details |
|---|---|---|
| **Frontend Web App** | **React 18 + TypeScript + Vite 6** | Single-page Officer Workbench (`frontend/`) with **Leaflet** interactive maps, **Recharts** analytics, and **Lucide** icons |
| **Backend API** | **FastAPI (`0.161.1`) + Uvicorn** | Async REST API (`/api/v1/*`), OpenAPI docs (`/docs`), and static SPA hosting (`frontend/dist`) |
| **Schemas & Validation** | **Pydantic v2 (`2.14.1`) + pydantic-settings** | Strict DTO validation and `ALLOW_REAL_DATA=false` PII guardrails |
| **ORM & Migrations** | **SQLAlchemy 2.0 (async) + Alembic** | Async SQLite (`aiosqlite`) with WAL mode and foreign-key enforcement |
| **Database** | **SQLite** | 7 tables (`users`, `plots`, `feature_snapshots`, `assessments`, `alerts`, `audit_ledger`, `consent_records`) + immutability triggers |
| **Authentication** | **Argon2id (`argon2-cffi`) + HS256 JWT (`PyJWT`)** | 30-minute tokens, 5-attempt lockout, `admin` / `officer` RBAC |
| **Geospatial Processing** | **pystac-client, planetary-computer, odc-stac, rasterio, xarray, numpy** | Sentinel-2 L2A STAC queries, SCL masking, PB 04.00 `BOA_ADD_OFFSET = -1000` correction, Parquet/GeoJSON caching |
| **Weather & Data** | **httpx (async), pandas, numpy** | NASA POWER Daily `PRECTOTCORR` connector + local JSON cache; synthetic APMC & yield CSV loaders |
| **Testing** | **pytest, pytest-asyncio, httpx** | Automated tests for auth lockout, RBAC, audit immutability, PB 04.00 offset, temporal leakage, rules determinism, and Raksha replay |
| **Legacy UI (Optional)** | **Streamlit + pydeck** | Preserved in `dashboard/app.py` |

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│  REACT + TYPESCRIPT OFFICER WORKBENCH (frontend/)                    │
│  Login → Portfolio (Leaflet Map & Charts) → Plot Creation & Consent  │
│  → Assessment → What-If → Monitoring & Replay → Alert Playbook →     │
│  Relief HTML → Gujarati/Hindi Summary → Audit & Governance           │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ REST over HTTP (fetch / JSON)
┌───────────────────────────────▼──────────────────────────────────────┐
│  FASTAPI BACKEND (app/main.py)                                       │
│  ├── Auth & RBAC       (Argon2id, HS256 JWT 30m, 5-try lockout)      │
│  ├── Assessment Engine (AgronomicRulesBaseline v2.0, <= Jan 31)      │
│  ├── Raksha Replay     (Dec 15 / Jan 15 / Jan 31 checkpoints)        │
│  ├── Geospatial        (Planetary Computer STAC Sentinel-2 L2A/PB04) │
│  ├── Weather           (NASA POWER Daily PRECTOTCORR, ~0.5° grid)    │
│  └── Market Context    (Synthetic Anand/Umreth APMC & Yield CSVs)    │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ SQLAlchemy 2.0 Async + Alembic
┌───────────────────────────────▼──────────────────────────────────────┐
│  SQLITE DATABASE (WAL mode, FK enforced, audit_ledger triggers)      │
│  users | plots | feature_snapshots | assessments | alerts |          │
│  audit_ledger (insert-only) | consent_records                        │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Data Sources (Live vs. Synthetic)

| Source | Status | Details & Notes |
|---|---|---|
| **Sentinel-2 Level-2A** | **Live (Free STAC)** | Microsoft Planetary Computer STAC (`sentinel-2-l2a`), UTC dates, 100 m plot buffer, SCL cloud/shadow/cirrus/snow/no-data masking, and PB 04.00 `BOA_ADD_OFFSET = -1000` radiometric correction. Cached in `cache/stac/`. |
| **NASA POWER Precipitation** | **Live (Free API)** | Daily `PRECTOTCORR` at Anand centroid (`22.56°N, 72.95°E`). **Limitation:** ~0.5° × 0.5° (~55 km) grid resolution shared across plots. Cached in `cache/weather/`. |
| **Plot Centroids (`app/data/sample_plots.json`)** | **Synthetic** | 21 synthetic coordinates clustered across Anand, Umreth, Petlad, Borsad, and Sojitra talukas. No real farmer PII or parcel boundaries. |
| **APMC Wheat Prices (`app/data/apmc_prices.csv`)** | **Synthetic Sample** | 280 synthetic wheat modal/min/max price records (2020–2025) for Anand & Umreth mandis. |
| **District Yield (`app/data/district_yield.csv`)** | **Synthetic Aggregate** | 5 seasonal aggregate yield rows (kg/ha) for Anand district context only; never used as plot-level ground truth. |

---

## How to Run

### Quick Run (Already Installed & Seeded Workspace — Windows PowerShell)

**Single-Server Mode (API + Built React Web App):**
```powershell
cd d:\Personal\temPONLY\satbhoomi
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
- **Officer Web App:** `http://127.0.0.1:8000`
- **Swagger API Docs:** `http://127.0.0.1:8000/docs`

**Optional Vite Hot-Reload Dev Mode (2 Terminals):**
- Terminal 1: run the `uvicorn` command above.
- Terminal 2:
  ```powershell
  cd d:\Personal\temPONLY\satbhoomi\frontend
  npm run dev
  ```
  Open `http://127.0.0.1:5173`.

### Seeded Prototype Login Credentials
- **Admin:** `admin` / `Admin@123`
- **Officer:** `officer1` / `Officer@123`

> **Security Note:** Copy `.env.example` to `.env`, set a strong random `JWT_SECRET`, and rotate these default credentials before any shared deployment.

---

### Fresh Setup from Scratch

```bash
cd satbhoomi

# 1. Python environment
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux / macOS:      source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env

# 2. Database migrations & seed data
alembic upgrade head
python scripts/seed_db.py        # Add --live-stac to fetch all 21 plots x 5 seasons live

# 3. Build React frontend
cd frontend
npm install
npm run build
cd ..

# 4. Start application
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

---

## Verification & Tests

```powershell
cd d:\Personal\temPONLY\satbhoomi

# Run full pytest suite (auth lockout, RBAC, audit immutability, PB 04.00, temporal leakage, rules & Raksha)
.\.venv\Scripts\pytest.exe -v

# Verify live Planetary Computer STAC PB 04.00 radiometric shift
.\.venv\Scripts\python.exe scripts\verify_pb04_correction.py
```

---

## Further Documentation
- See [LIMITATIONS.md](LIMITATIONS.md) for threats to validity, proxy-label caveats, weather grid resolution limits, and prototype scope boundaries.
