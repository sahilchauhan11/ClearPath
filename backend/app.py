"""
ClearPath — FastAPI REST Backend
Serves JSON data to the React frontend (frontend/).

Run with:  uvicorn app:app --reload --port 5001
Requires:  pipeline.py and ml/train_all.py to have been run first.
"""

from fastapi import FastAPI, UploadFile, File, Request, HTTPException
from fastapi.responses import FileResponse, JSONResponse
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import json
import pickle
import os
import sys
import subprocess
import threading
import uuid
from pathlib import Path
from datetime import datetime
from typing import Optional

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_DIR = Path(__file__).resolve().parent
PROCESSED = BASE_DIR / "data" / "processed"
ML_DIR = BASE_DIR / "ml"
RAW_DIR = BASE_DIR / "data" / "raw"

JOBS = {}
JOBS_LOCK = threading.Lock()


# ─────────────────────────────────────────────
# HELPERS
# ─────────────────────────────────────────────

def load_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def load_csv(name):
    return pd.read_csv(PROCESSED / name)


def safe_unlink(path, retries=3, delay=0.15):
    import time
    for attempt in range(retries):
        try:
            path.unlink(missing_ok=True)
            return
        except PermissionError:
            if attempt == retries - 1:
                return
            time.sleep(delay)
        except Exception:
            return


def is_job_running():
    with JOBS_LOCK:
        return any(j["status"] == "running" for j in JOBS.values())


def _run_script_job(job_id, script_name, timeout):
    with JOBS_LOCK:
        JOBS[job_id] = {
            "status": "running",
            "script": script_name,
            "stdout": "",
            "stderr": "",
            "result": None,
        }
    try:
        child_env = os.environ.copy()
        child_env["PYTHONIOENCODING"] = "utf-8"

        proc = subprocess.run(
            [sys.executable, script_name],
            capture_output=True,
            text=True,
            timeout=timeout,
            encoding="utf-8",
            errors="replace",
            cwd=str(BASE_DIR),
            env=child_env,
        )
        ok = proc.returncode == 0
        result = {}
        if ok and script_name == "pipeline.py" and (PROCESSED / "summary.json").exists():
            result["summary"] = load_json(PROCESSED / "summary.json")
        if ok and script_name == "ml/train_all.py":
            if (ML_DIR / "all_model_metrics.json").exists():
                result["metrics"] = load_json(ML_DIR / "all_model_metrics.json")
            if (ML_DIR / "production_model.json").exists():
                result["production"] = load_json(ML_DIR / "production_model.json")
        with JOBS_LOCK:
            JOBS[job_id] = {
                "status": "done" if ok else "failed",
                "script": script_name,
                "stdout": (proc.stdout or "")[-3000:],
                "stderr": (proc.stderr or "")[-1500:],
                "result": result,
            }
    except subprocess.TimeoutExpired:
        with JOBS_LOCK:
            JOBS[job_id] = {
                "status": "failed",
                "script": script_name,
                "stdout": "",
                "stderr": f"{script_name} timed out after {timeout}s",
                "result": None,
            }
    except Exception as e:
        with JOBS_LOCK:
            JOBS[job_id] = {
                "status": "failed",
                "script": script_name,
                "stdout": "",
                "stderr": str(e),
                "result": None,
            }


# ─────────────────────────────────────────────
# API — CORE DATA
# ─────────────────────────────────────────────

@app.get("/api/summary")
def api_summary():
    return load_json(PROCESSED / "summary.json")


@app.get("/api/junctions")
def api_junctions(tier: str = "all"):
    geojson = load_json(PROCESSED / "junctions.geojson")
    if tier != "all":
        geojson["features"] = [
            f for f in geojson["features"] if f["properties"].get("pdi_tier") == tier
        ]
    return geojson


@app.get("/api/pdi-leaderboard")
def api_pdi_leaderboard(n: int = 20):
    pdi = load_csv("junction_pdi.csv")
    cols = [
        "rank", "junction_short", "btp_code", "pdi_score", "pdi_tier",
        "total_violations", "police_station", "main_road_rate",
        "peak_hour_rate", "repeat_consistency", "multi_viol_rate",
        "hotspot_prob", "lat", "lon"
    ]
    cols_exist = [c for c in cols if c in pdi.columns]
    top = pdi.head(n)[cols_exist].fillna(0)
    return top.to_dict(orient="records")


@app.get("/api/schedule")
def api_schedule(day: Optional[str] = None, shift: Optional[str] = None, station: Optional[str] = None):
    if station:
        pdi = load_csv("junction_pdi.csv")
        mine = pdi[pdi["police_station"] == station].copy()
        mine = mine.sort_values("pdi_score", ascending=False)
        shift_label = "Morning (06-12h)" if (shift or "").lower().startswith("m") else "Evening (16-22h)"
        records = []
        for _, row in mine.iterrows():
            slot_v = round(float(row.get("total_violations", 0)) / 14)
            reduction = min(0.45, max(0.15, float(row.get("pdi_score", 50)) / 100 * 0.45))
            records.append({
                "day": day or "Today",
                "shift": shift_label,
                "junction_short": row.get("junction_short", ""),
                "btp_code": row.get("btp_code", ""),
                "police_station": row.get("police_station", ""),
                "pdi_score": round(float(row.get("pdi_score", 0)), 1),
                "pdi_tier": row.get("pdi_tier", "Low"),
                "slot_violations": slot_v,
                "expected_reduction_pct": round(reduction, 3),
                "lat": float(row.get("lat", 0)),
                "lon": float(row.get("lon", 0)),
                "hotspot_prob": row.get("hotspot_prob") if "hotspot_prob" in row and pd.notna(row.get("hotspot_prob")) else None,
            })
        return records

    sched = load_csv("enforcement_schedule.csv")
    if day:
        sched = sched[sched["day"] == day]
    if shift:
        sched = sched[sched["shift"].str.contains(shift, case=False)]
    cols = [
        "day", "shift", "junction_short", "btp_code", "police_station",
        "pdi_score", "pdi_tier", "slot_violations", "expected_reduction_pct",
        "lat", "lon"
    ]
    
    try:
        pdi_for_sched = load_csv("junction_pdi.csv")
        if "hotspot_prob" in pdi_for_sched.columns:
            sched = sched.merge(pdi_for_sched[["btp_code", "hotspot_prob"]], on="btp_code", how="left")
            cols.append("hotspot_prob")
    except Exception:
        pass
        
    cols_exist = [c for c in cols if c in sched.columns]
    return sched[cols_exist].fillna(0).to_dict(orient="records")


@app.get("/api/hourly")
def api_hourly():
    city_hour = load_csv("city_hourly.csv")
    return city_hour.to_dict(orient="records")


@app.get("/api/junction-hourly/{btp_code}")
def api_junction_hourly(btp_code: str):
    pdi = load_csv("junction_pdi.csv")
    row = pdi[pdi["btp_code"] == btp_code]
    if row.empty:
        return []
    jxn_name = row.iloc[0]["junction_name"]
    jh = load_csv("junction_hourly.csv")
    jh = jh[jh["junction_name"] == jxn_name]
    all_hours = pd.DataFrame({"hour": range(24)})
    jh = all_hours.merge(jh[["hour", "count"]], on="hour", how="left").fillna(0)
    return jh.to_dict(orient="records")


@app.get("/api/vehicle-types")
def api_vehicle_types():
    vt = load_csv("vehicle_types.csv")
    return vt.head(10).to_dict(orient="records")


@app.get("/api/stations")
def api_stations():
    st = load_csv("police_stations.csv")
    return st.to_dict(orient="records")


@app.get("/api/monthly")
def api_monthly():
    m = load_csv("monthly_trend.csv")
    month_names = {
        1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr", 5: "May", 6: "Jun",
        7: "Jul", 8: "Aug", 9: "Sep", 10: "Oct", 11: "Nov", 12: "Dec"
    }
    m["month_name"] = m["month"].map(month_names)
    return m.to_dict(orient="records")


@app.get("/api/dow")
def api_dow():
    d = load_csv("city_dow.csv")
    return d.to_dict(orient="records")


# ─────────────────────────────────────────────
# API — ML / MODEL
# ─────────────────────────────────────────────

@app.get("/api/model-metrics")
def api_model_metrics():
    # Legacy fallback; the new UI uses /api/all-model-metrics
    try:
        return load_json(ML_DIR / "metrics.json")
    except Exception:
        return {}


@app.get("/api/all-model-metrics")
def api_all_model_metrics():
    return load_json(ML_DIR / "all_model_metrics.json")


# IMPORTANT: parameterized route MUST be defined before the plain route
# so FastAPI doesn't shadow /api/feature-importance/{model_id}
@app.get("/api/feature-importance/{model_id}")
def api_feature_importance_by_id(model_id: str):
    mapping = {
        "Logistic Regression": "feature_importance_logistic.json",
        "XGBoost": "feature_importance_xgboost.json",
        "CatBoost": "feature_importance_catboost.json",
    }
    filename = mapping.get(model_id)
    if not filename or not (ML_DIR / filename).exists():
        return []
    return load_json(ML_DIR / filename)


@app.get("/api/feature-importance")
def api_feature_importance():
    try:
        return load_json(ML_DIR / "feature_importance.json")
    except Exception:
        return []


@app.get("/api/production-model")
def api_production_model():
    return load_json(ML_DIR / "production_model.json")



@app.post("/api/predict")
async def api_predict(request: Request):
    data = await request.json() or {}
    try:
        with open(ML_DIR / "model.pkl", "rb") as f:
            model = pickle.load(f)
        features = load_json(ML_DIR / "feature_names.json")
        prod_meta = load_json(ML_DIR / "production_model.json")
        prod_name = prod_meta.get("model", "Unknown") if prod_meta else "Unknown"
        prod_reason = prod_meta.get("selection_reason", "") if prod_meta else ""

        unknown_keys = [k for k in data if k not in features]
        missing_keys = [k for k in features if k not in data]

        X = [[float(data.get(k, 0)) for k in features]]
        prob = model.predict_proba(X)[0][1]
        
        pred_class = 1 if prob >= 0.5 else 0

        return {
            "hotspot_pred": pred_class,
            "probability": round(prob * 100, 1),
            "production_model": prod_name,
            "selection_reason": prod_reason,
            "features": features,
            "unknown_keys": unknown_keys,
            "missing_keys": missing_keys,
        }
    except FileNotFoundError:
        raise HTTPException(status_code=500, detail="Model not found. Run ml/train.py first.")
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.get("/api/brief-pdf/{btp_code}")
def api_brief_pdf(btp_code: str):
    try:
        from utils.pdf_generator import generate_brief_pdf
        pdi = load_csv("junction_pdi.csv")
        row = pdi[pdi["btp_code"] == btp_code]
        if row.empty:
            raise HTTPException(status_code=404, detail="Junction not found")
        jxn = row.iloc[0].to_dict()
        path = generate_brief_pdf(jxn)
        return FileResponse(path, media_type="application/pdf", filename=f"brief_{btp_code}.pdf")
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# ─────────────────────────────────────────────
# API — DATASET MANAGEMENT
# ─────────────────────────────────────────────

@app.post("/api/upload-dataset")
async def api_upload_dataset(file: UploadFile = File(...)):
    if is_job_running():
        return JSONResponse(
            status_code=409,
            content={"ok": False, "error": "A pipeline or training run is already in progress."}
        )

    if not file.filename.lower().endswith(".csv"):
        return JSONResponse(status_code=400, content={"ok": False, "error": "File must be a .csv"})

    RAW_DIR.mkdir(parents=True, exist_ok=True)
    tmp_path = RAW_DIR / f"_uploaded_tmp_{uuid.uuid4().hex[:8]}.csv"

    try:
        content = await file.read()
        with open(tmp_path, "wb") as f:
            f.write(content)
    except Exception as e:
        safe_unlink(tmp_path)
        return JSONResponse(status_code=500, content={"ok": False, "error": f"Could not save upload: {e}"})

    required_cols = {
        "id", "latitude", "longitude", "location", "violation_type",
        "vehicle_type", "created_datetime", "junction_name", "police_station",
    }
    try:
        sample = pd.read_csv(tmp_path, nrows=5)
        missing = required_cols - set(sample.columns)
        if missing:
            safe_unlink(tmp_path)
            return JSONResponse(status_code=400, content={"ok": False, "error": f"Missing required columns: {', '.join(sorted(missing))}"})
        if len(sample) == 0:
            safe_unlink(tmp_path)
            return JSONResponse(status_code=400, content={"ok": False, "error": "CSV has no data rows"})

        row_count = 0
        for chunk in pd.read_csv(tmp_path, usecols=[sample.columns[0]], chunksize=50_000):
            row_count += len(chunk)
    except pd.errors.EmptyDataError:
        safe_unlink(tmp_path)
        return JSONResponse(status_code=400, content={"ok": False, "error": "CSV file is empty"})
    except UnicodeDecodeError as e:
        safe_unlink(tmp_path)
        return JSONResponse(status_code=400, content={"ok": False, "error": f"CSV encoding not recognised ({e})"})
    except Exception as e:
        safe_unlink(tmp_path)
        return JSONResponse(status_code=400, content={"ok": False, "error": f"Could not parse CSV: {e}"})

    final_path = RAW_DIR / "violations.csv"
    try:
        tmp_path.replace(final_path)
    except Exception as e:
        safe_unlink(tmp_path)
        return JSONResponse(status_code=500, content={"ok": False, "error": f"Could not save dataset: {e}"})

    return {
        "ok": True,
        "filename": file.filename,
        "rows": row_count,
        "columns": list(sample.columns),
        "message": f"Dataset uploaded — {row_count:,} rows. Run the pipeline to process it.",
    }


@app.get("/api/dataset-status")
def api_dataset_status():
    raw_path = RAW_DIR / "violations.csv"
    status = {
        "dataset_exists": raw_path.exists(),
        "dataset_rows": None,
        "pipeline_done": (PROCESSED / "junction_pdi.csv").exists(),
        "model_trained": (ML_DIR / "metrics.json").exists() or (ML_DIR / "all_model_metrics.json").exists(),
        "all_model_trained": (ML_DIR / "all_model_metrics.json").exists(),
        "job_running": is_job_running(),
    }
    if raw_path.exists():
        try:
            status["dataset_modified"] = datetime.fromtimestamp(raw_path.stat().st_mtime).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            pass
        try:
            first_col = pd.read_csv(raw_path, nrows=0).columns[0]
            row_count = 0
            for chunk in pd.read_csv(raw_path, usecols=[first_col], chunksize=50_000):
                row_count += len(chunk)
            status["dataset_rows"] = row_count
        except Exception as e:
            status["dataset_rows_error"] = str(e)
    return status


# ─────────────────────────────────────────────
# API — PIPELINE & TRAINING (ASYNC)
# ─────────────────────────────────────────────

@app.post("/api/run-pipeline")
def api_run_pipeline():
    if not (RAW_DIR / "violations.csv").exists():
        return JSONResponse(status_code=400, content={"ok": False, "error": "No dataset found. Upload one first."})
    if is_job_running():
        return JSONResponse(status_code=409, content={"ok": False, "error": "Another job is already running. Wait for it to finish."})

    job_id = uuid.uuid4().hex
    thread = threading.Thread(target=_run_script_job, args=(job_id, "pipeline.py", 180), daemon=True)
    thread.start()
    return {"ok": True, "job_id": job_id}


@app.post("/api/run-all-training")
def api_run_all_training():
    if not (PROCESSED / "junction_pdi.csv").exists():
        return JSONResponse(status_code=400, content={"ok": False, "error": "Run the pipeline first."})
    if is_job_running():
        return JSONResponse(status_code=409, content={"ok": False, "error": "Another job is already running."})

    job_id = uuid.uuid4().hex
    thread = threading.Thread(target=_run_script_job, args=(job_id, "ml/train_all.py", 600), daemon=True)
    thread.start()
    return {"ok": True, "job_id": job_id}


@app.get("/api/job-status/{job_id}")
def api_job_status(job_id: str):
    with JOBS_LOCK:
        job = JOBS.get(job_id)
    if job is None:
        raise HTTPException(status_code=404, detail="Job not found")
    return job

# Entry Point for dev
if __name__ == "__main__":
    import uvicorn
    if not (PROCESSED / "junction_pdi.csv").exists():
        print("WARNING: pipeline.py has not been run yet — data endpoints will error.")
    if not (ML_DIR / "all_model_metrics.json").exists():
        print("WARNING: ML models not trained yet.")
    print("\n  ClearPath starting on http://localhost:5001\n")
    uvicorn.run("app:app", host="0.0.0.0", port=5001, reload=True)
