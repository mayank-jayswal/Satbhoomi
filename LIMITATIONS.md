# Limitations & Threats to Validity

This prototype (**SatBhoomi Score + Raksha**) is built strictly for research and decision-support demonstration. Before any operational banking or policy deployment, the following methodological, data, and security limitations must be recognized:

## 1. Small Sample Size and Frozen Machine Learning
- The evaluation universe consists of **21 synthetic plot centroids** across **5 Rabi seasons (2020-21 through 2024-25)**.
- Because proxy-positive stress events are scarce (below minimum statistical feasibility thresholds of ≥5 positives in a held-out test season and ≥10 pooled positives), **machine learning model training is intentionally frozen**.
- Only the deterministic, human-readable `AgronomicRulesBaseline v2.0` (`satbhoomi-rules-v2.0-relative-20261114`) is implemented.

## 2. Synthetic Plot Centroids and Absence of Ground-Truth Default Labels
- The 21 coordinates in `app/data/sample_plots.json` are synthetic centroids clustered around Anand district, Gujarat (`22.56°N, 72.95°E`). They do **not** represent real farm polygons, cadastral boundaries, or real borrower accounts.
- No verified financial loan default or audited crop-cutting yield labels are available.
- Season stress labels (`proxy_stressed` vs. `normal`) are **vegetation-decline proxies** (≥15% decline in seasonal peak NDVI relative to prior seasons), which measure canopy vigor changes rather than farm income, yield loss, or repayment behavior.

## 3. Uncalibrated Heuristic Scores
- The numerical scores (`Low = 10`, `Medium = 45`, `High = 85`) are deterministic band encodings used for sorting and UI display.
- They are **not calibrated probabilities** of crop loss or credit default and must never be summed or interpreted statistically across loans as expected loss rates.

## 4. Coarse Spatial Resolution of Weather Data
- Daily precipitation (`PRECTOTCORR`) is retrieved from the **NASA POWER Daily API**, which operates on an approximate **0.5° × 0.5° (~55 km × 55 km)** grid.
- All 21 plots in Anand share the same district-centroid meteorological series, masking localized convective rainfall and micro-climatic variation.

## 5. Synthetic Market Price and District Yield CSVs
- Because no reliable, license-free real-time APMC API exists for historical Anand/Umreth wheat arrivals, `app/data/apmc_prices.csv` (280 records) and `app/data/district_yield.csv` (5 aggregate records) are **synthetic sample datasets** committed for out-of-the-box reproducibility.
- District yield records are strictly aggregate context and are never treated as plot-level ground truth.

## 6. Temporal Cut-Off and Early-Season Observability
- In-season features are strictly capped at **January 31** to prevent temporal leakage from post-harvest observations. Consequently, late-season heat stress or hail events in February–April are outside the scoring cut-off.
- Persistent cloud cover during Dec–Jan can create observation gaps (`data_gap`), which Raksha surfaces transparently instead of fabricating interpolated alerts.

## 7. Non-Causal What-If Scenarios & Prototype Controls
- The What-If simulator re-evaluates deterministic rules under officer-supplied assumptions; differences from the observed baseline are **not causal estimates** of treatment effects.
- Gujarati and Hindi farmer summaries are hard-coded deterministic templates that have **not undergone field comprehension or user review**.
- Security controls (Argon2id, HS256 JWT, lockout, SQLite `audit_ledger` triggers, and `ALLOW_REAL_DATA=false`) are **prototype-level safeguards** and have not undergone an independent penetration test or legal/RBI compliance certification.
