# ClearPath Project - In-Depth Codebase Revision Guide

This document provides a fully descriptive, step-by-step breakdown of the three core Python components of the ClearPath project. Reading this will give you a complete understanding of the data flow, algorithmic logic, and architecture.

---

## Part 1: `pipeline.py` (Data Pipeline & PDI Engine)
**Purpose:** This script acts as the ETL (Extract, Transform, Load) and analytics engine. It processes raw violation records, applies corrections, calculates the Parking Disruption Index (PDI), and generates all the CSV/JSON data files consumed by the frontend and the ML model.

### Detailed Steps:
1. **Load & Clean (`[1/6]`)**
   - **Ingestion:** Reads `data/raw/violations.csv` into a Pandas DataFrame.
   - **Datetime Parsing:** Converts `created_datetime` to a proper UTC datetime object, extracting `hour`, `day_of_week`, `week`, and `month`.
   - **Violation Parsing:** Safely converts the stringified list of violation types in the CSV into a Python list using `ast.literal_eval`. 
   - **Feature Tagging:** Creates boolean flags indicating if the violation occurred on a `MAIN ROAD` or `FOOTPATH`, if it occurred during peak traffic (`is_peak_hour`: 7-9 AM, 5-8 PM), or during night patrols (`is_night_patrol`: 0-6 AM).
   - **Vehicle Weighting:** Maps vehicle types to a severity coefficient (`VEHICLE_WEIGHT`). Heavier commercial vehicles (e.g., TANKER = 1.5, CAR = 1.4) get higher weights because they cause more disruption than a scooter (0.8).

2. **Enforcement Bias Correction (`[2/6]`)**
   - **The Problem:** 60% of tickets are issued between 0-6 AM purely because night patrols are active, skewing the data to make quiet areas look like severe congestion zones.
   - **The Solution:** The script calculates `patrol_intensity` for each junction (the percentage of its total tickets logged between 0-6 AM).
   - **Bias Factor:** It generates a `bias_correction` factor using the formula: `1 / (0.5 + patrol_intensity)`. Junctions overwhelmingly sampled at night receive a lower multiplier, down-weighting their raw ticket counts to reflect reality.

3. **Parking Disruption Index (PDI) Calculation (`[3/6]`)**
   - **Aggregation:** Groups data by `junction_name` to calculate total counts and rates (e.g., `main_road_rate`, `multi_viol_rate`).
   - **Metrics Computed:**
     - `repeat_consistency`: (Weeks active / Total weeks in dataset). Rewards persistent hotspots.
     - `corrected_freq`: (Raw violations × `avg_bias_correction`).
     - `norm_freq`: The corrected frequency scaled relative to the worst junction.
   - **The PDI Formula:** Calculates a weighted sum favoring disruptive traits over pure volume:
     `raw_PDI = (0.35 × norm_freq + 0.20 × main_road_rate + 0.15 × multi_viol_rate + 0.20 × repeat_consistency + 0.10 × peak_hour_rate)`
   - **Final Polish:** Multiplies by the junction's `avg_vehicle_weight`, normalizes the score to 0-100, assigns a severity Tier (Low/Medium/High/Critical), and saves it to `data/processed/junction_pdi.csv`.

4. **Temporal Heatmap Data (`[4/6]`)**
   - Runs grouped aggregations to generate standalone CSVs for frontend charts: `junction_hourly.csv`, `city_hourly.csv`, `city_dow.csv`, `police_stations.csv`, `monthly_trend.csv`, `vehicle_types.csv`.

5. **Map GeoJSON (`[5/6]`)**
   - Iterates through the top 80 junctions by PDI and formats them into a standard GeoJSON FeatureCollection. This `junctions.geojson` file powers the Leaflet.js map on the frontend.

6. **Enforcement Schedule (LP Optimizer) (`[6/6]`)**
   - **Logic:** Uses a custom `greedy_schedule` function (falling back from PuLP if uninstalled).
   - **Slots:** Divides the week into 14 deployment slots (7 Days × 2 Shifts: Morning 06-12h, Evening 16-22h).
   - **Scoring:** For each slot, it filters historical violations happening during those specific hours. It scores junctions dynamically for that slot using: `PDI_Score × (Slot Violations / Max Slot Violations)`.
   - **Output:** Selects the top 5 teams/junctions per slot, exporting the roster to `enforcement_schedule.csv`.

---

## Part 2: `ml/train_all.py` (Unified ML Pipeline)
**Purpose:** Trains multiple predictive models (Logistic Regression, XGBoost, CatBoost, Ensemble) to identify which physical attributes make a junction a "High-Impact Hotspot", independent of the arbitrary PDI math, and auto-selects the best one. Run *after* `pipeline.py`.

### Detailed Steps:
1. **Feature Engineering & Label Generation (`[1/4]`)**
   - **Inputs:** Extracts 22 purely observational features for each junction (e.g., `avg_hour`, `weekend_rate`, `car_rate`, `multi_viol_rate`).
   - **Target Label:** Merges with `junction_pdi.csv` to read the calculated PDI score. 
   - **Thresholding:** Creates a binary target `high_impact` which equals `1` if a junction's PDI score is in the top 40% (>= 60th percentile), and `0` otherwise.
   - *CRITICAL:* The `pdi_score` and `weeks_active` (used in the PDI formula) are intentionally dropped from the ML features to prevent target leakage. The model must learn to predict the top 40% using *only* raw violation statistics.

2. **Train / Test Split (`[2/4]`)**
   - Extracts the feature array `X` and label array `y`.
   - Splits the data: 75% for training, 25% for validation testing. Uses `stratify=y` to ensure the 40/60 class balance is maintained in both splits.

3. **Model Training & Selection (`[3/4]`)**
   - Constructs Pipelines (each containing a `StandardScaler`) for multiple models:
     1. **Logistic Regression:** A linear classifier with `class_weight="balanced"`.
     2. **XGBoost:** Gradient boosting framework (`scale_pos_weight` adjusted).
     3. **CatBoost:** Advanced gradient boosting with `auto_class_weights="Balanced"`.
     4. **Ensemble:** A soft voting classifier combining the above models.
   - **Evaluation:** Fits all models on the training set and cross-validates.
   - **Selection:** Automatically selects the production model via a strict tie-breaking sequence prioritizing F1-Score, then Recall, then AUC, then Precision.
   - **Metrics:** Calculates rigorous evaluation metrics (Precision, Recall, F1, 5-Fold Cross-Validation AUC, Confusion Matrix) and dumps them to `ml/all_model_metrics.json`. Saves metadata to `ml/production_model.json`.

4. **Saving & Inference (`[4/4]`)**
   - Serializes the winning production pipeline to `ml/model.pkl` using Pickle.
   - Extracts and sorts feature importances for supported models to individual `feature_importance_*.json` files.
   - Re-predicts probabilities (`hotspot_prob`) for all 168 junctions and overwrites `junction_pdi.csv` and `junctions.geojson` to include these ML predictions for the frontend to display.

---

## Part 3: `app.py` (FastAPI Server)
**Purpose:** Serves as the bridge between the Python data/ML engine and the React user interface. It is a pure REST API (no HTML rendering) that serves processed JSON data and manages long-running background tasks.

### Architecture & Key Features:
- **Stateless API:** Returns JSON representations of the CSVs generated by `pipeline.py`. Uses FastAPI's `CORSMiddleware` to allow frontend cross-origin requests.
- **Background Job Tracker (`_run_script_job`):**
  - Processing 300k rows or training Random Forests takes time. If the frontend waited on a standard HTTP request, it would timeout.
  - `app.py` uses a thread-safe dictionary (`JOBS`) and `threading.Lock()` to track tasks.
  - When the user triggers the pipeline, `app.py` spawns a background `subprocess` and immediately returns a `job_id`. The frontend then polls `/api/job-status/<job_id>` to stream standard output (console logs) directly into the UI without holding an open connection.
  - *Edge Case Handling:* Sets `PYTHONIOENCODING="utf-8"` in the subprocess environment to prevent pipeline crashes on Windows machines where the default terminal encoding cannot print UTF-8 em-dashes.

### Crucial API Endpoints:
- **GET Data Endpoints:**
  - `/api/summary`: Returns dashboard KPIs.
  - `/api/junctions`: Serves `junctions.geojson` for Leaflet.js mapping.
  - `/api/schedule`: If passed a `?station=` query parameter, dynamically filters the PDI leaderboard to give a police station its own localized deployment schedule. Otherwise, serves the global optimizer CSV.
  - `/api/hourly`, `/api/vehicle-types`, etc.: Passthrough endpoints serving rows from processed CSVs.
- **Machine Learning Endpoints:**
  - `/api/model-metrics` & `/api/feature-importance`: Serves the JSON training reports.
  - `/api/predict` (POST): Accepts JSON payload of junction characteristics, loads `model.pkl` into memory, and returns a live probability prediction of the junction being a hotspot.
  - `/api/brief-pdf/<btp_code>`: Uses ReportLab (via `utils.pdf_generator.py`) to dynamically generate and serve a downloadable PDF summary of a specific junction.
- **Dataset Upload (Async Pipeline):**
  - `/api/upload-dataset` (POST): Accepts a raw CSV upload. To prevent RAM blowouts on massive files, it uses `pandas.read_csv` with a `chunksize=50_000` to stream-validate required columns and count rows before saving to `data/raw/violations.csv`.
  - `/api/run-pipeline` / `/api/run-all-training` (POST): Kickstarts the `pipeline.py` or `ml/train_all.py` scripts asynchronously.
