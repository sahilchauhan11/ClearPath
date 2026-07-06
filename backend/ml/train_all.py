"""
ClearPath — Unified ML Pipeline
Trains Logistic Regression, XGBoost, CatBoost, and Ensemble.
Selects the production model automatically and saves comprehensive metrics.
"""

import pandas as pd
import numpy as np
import json
import pickle
import ast
from datetime import datetime
import time
from pathlib import Path

from sklearn.linear_model import LogisticRegression
from xgboost import XGBClassifier
from catboost import CatBoostClassifier

from sklearn.preprocessing import StandardScaler
from sklearn.pipeline import Pipeline
from sklearn.ensemble import VotingClassifier
from sklearn.model_selection import train_test_split, cross_validate
from sklearn.metrics import (
    roc_auc_score,
    precision_score,
    recall_score,
    f1_score,
    accuracy_score,
    confusion_matrix,
)

# Paths
ML_DIR = Path("ml")
OUT_DIR = Path("data/processed")
RAW = Path("data/raw/violations.csv")
ML_DIR.mkdir(exist_ok=True)

print("=" * 60)
print("  ClearPath ML — Unified Model Training Pipeline")
print("=" * 60)

start_time = time.time()

# ─────────────────────────────────────────────
# 1. FEATURE ENGINEERING
# ─────────────────────────────────────────────
print("\n[1/4] Loading & engineering features …")
df = pd.read_csv(RAW, low_memory=False)
df["created_datetime"] = pd.to_datetime(
    df["created_datetime"], utc=True, errors="coerce"
)
df = df.dropna(subset=["created_datetime"])

df["hour"] = df["created_datetime"].dt.hour
df["dow"] = df["created_datetime"].dt.dayofweek
df["week"] = df["created_datetime"].dt.isocalendar().week
df["month"] = df["created_datetime"].dt.month

def parse_viols(s):
    try:
        v = ast.literal_eval(str(s))
        return v if isinstance(v, list) else [str(v)]
    except Exception:
        return [str(s)]

df["viol_list"] = df["violation_type"].apply(parse_viols)
df["num_viols"] = df["viol_list"].apply(len)
df["is_main_road"] = df["viol_list"].apply(lambda v: any("MAIN ROAD" in x for x in v))
df["is_footpath"] = df["viol_list"].apply(lambda v: any("FOOTPATH" in x for x in v))
df["is_peak"] = df["hour"].isin([7, 8, 9, 17, 18, 19, 20])
df["is_night"] = df["hour"].between(0, 6)
df["is_junction"] = df["junction_name"].notna() & (df["junction_name"] != "No Junction")

VEHICLE_WEIGHT = {
    "CAR": 1.4, "VAN": 1.3, "PRIVATE BUS": 1.5, "MAXI-CAB": 1.3,
    "LGV": 1.2, "TANKER": 1.5, "GOODS AUTO": 1.1,
    "PASSENGER AUTO": 1.1, "SCOOTER": 0.8, "MOTOR CYCLE": 0.8, "MOPED": 0.7,
}
df["vehicle_weight"] = df["vehicle_type"].map(VEHICLE_WEIGHT).fillna(1.0)

jdf = df[df["is_junction"]].copy()
total_weeks = int(df["week"].nunique())

jxn_feats = (
    jdf.groupby("junction_name")
    .agg(
        total_violations=("id", "count"),
        unique_days=("created_datetime", lambda x: x.dt.date.nunique()),
        unique_months=("month", "nunique"),
        avg_hour=("hour", "mean"),
        std_hour=("hour", "std"),
        main_road_rate=("is_main_road", "mean"),
        footpath_rate=("is_footpath", "mean"),
        peak_rate=("is_peak", "mean"),
        night_rate=("is_night", "mean"),
        multi_viol_rate=("num_viols", lambda x: (x > 1).mean()),
        avg_vehicle_weight=("vehicle_weight", "mean"),
        car_rate=("vehicle_type", lambda x: (x == "CAR").mean()),
        scooter_rate=("vehicle_type", lambda x: (x == "SCOOTER").mean()),
        unique_vehicle_types=("vehicle_type", "nunique"),
        lat=("latitude", "median"),
        lon=("longitude", "median"),
        weekend_rate=("dow", lambda x: (x >= 5).mean()),
        morning_peak_rate=("hour", lambda x: x.isin([7, 8, 9]).mean()),
        evening_peak_rate=("hour", lambda x: x.isin([17, 18, 19, 20]).mean()),
    )
    .reset_index()
)

jxn_feats["norm_violations"] = jxn_feats["total_violations"] / jxn_feats["total_violations"].max()
jxn_feats["violations_per_day"] = jxn_feats["total_violations"] / jxn_feats["unique_days"]
jxn_feats["patrol_bias"] = jxn_feats["night_rate"]
jxn_feats["corrected_freq"] = jxn_feats["norm_violations"] / (0.5 + jxn_feats["patrol_bias"])
jxn_feats["std_hour"] = jxn_feats["std_hour"].fillna(jxn_feats["std_hour"].mean())

pdi_df = pd.read_csv(OUT_DIR / "junction_pdi.csv")[["junction_name", "pdi_score", "weeks_active"]]
jxn_feats = jxn_feats.merge(pdi_df, on="junction_name", how="left")

pdi_threshold = jxn_feats["pdi_score"].quantile(0.60)
jxn_feats["high_impact"] = (jxn_feats["pdi_score"] >= pdi_threshold).astype(int)

# ─────────────────────────────────────────────
# 2. TRAIN / TEST SPLIT
# ─────────────────────────────────────────────
print("\n[2/4] Splitting train/test …")

FEATURES = [
    "total_violations", "unique_days", "unique_months", "avg_hour", "std_hour",
    "main_road_rate", "footpath_rate", "peak_rate", "night_rate",
    "morning_peak_rate", "evening_peak_rate", "multi_viol_rate",
    "avg_vehicle_weight", "car_rate", "scooter_rate", "unique_vehicle_types",
    "weekend_rate", "norm_violations", "violations_per_day", "corrected_freq",
    "lat", "lon",
]

X = jxn_feats[FEATURES].fillna(0).values
y = jxn_feats["high_impact"].values

X_train, X_test, y_train, y_test = train_test_split(
    X, y, test_size=0.25, random_state=42, stratify=y
)

# ─────────────────────────────────────────────
# 3. DEFINE MODELS
# ─────────────────────────────────────────────
print("\n[3/4] Training models & collecting metrics …")

scale_pos = float(np.sum(y_train == 0) / np.sum(y_train == 1))

models = {
    "Logistic Regression": LogisticRegression(max_iter=500, class_weight="balanced", C=0.5, random_state=42),
    "XGBoost": XGBClassifier(n_estimators=100, max_depth=5, learning_rate=0.1, scale_pos_weight=scale_pos, random_state=42, use_label_encoder=False, eval_metric="logloss"),
    "CatBoost": CatBoostClassifier(iterations=100, depth=5, learning_rate=0.1, auto_class_weights="Balanced", random_seed=42, verbose=0)
}

# Ensemble
ensemble = VotingClassifier(
    estimators=[(name, clf) for name, clf in models.items()],
    voting="soft"
)
models["Ensemble"] = ensemble

all_metrics = {}
all_pipelines = {}

def evaluate_model(pipe, X_tr, y_tr, X_te, y_te, X_full, y_full):
    pipe.fit(X_tr, y_tr)
    y_pred = pipe.predict(X_te)
    y_prob = pipe.predict_proba(X_te)[:, 1]
    
    cv_res = cross_validate(pipe, X_full, y_full, cv=5, scoring=["accuracy", "precision", "recall", "f1", "roc_auc"])
    
    cm = confusion_matrix(y_te, y_pred).tolist()
    
    return {
        "accuracy": float(accuracy_score(y_te, y_pred)),
        "precision": float(precision_score(y_te, y_pred, zero_division=0)),
        "recall": float(recall_score(y_te, y_pred, zero_division=0)),
        "f1": float(f1_score(y_te, y_pred, zero_division=0)),
        "auc": float(roc_auc_score(y_te, y_prob)),
        "cv_accuracy": float(cv_res["test_accuracy"].mean()),
        "cv_precision": float(cv_res["test_precision"].mean()),
        "cv_recall": float(cv_res["test_recall"].mean()),
        "cv_f1": float(cv_res["test_f1"].mean()),
        "cv_auc": float(cv_res["test_roc_auc"].mean()),
        "confusion_matrix": cm,
    }

for name, clf in models.items():
    pipe = Pipeline([("scaler", StandardScaler()), ("clf", clf)])
    all_pipelines[name] = pipe
    all_metrics[name] = evaluate_model(pipe, X_train, y_train, X_test, y_test, X, y)
    print(f"      {name} -> F1: {all_metrics[name]['f1']:.3f} | AUC: {all_metrics[name]['auc']:.3f}")

# ─────────────────────────────────────────────
# 4. AUTOMATIC SELECTION & SAVE
# ─────────────────────────────────────────────
print("\n[4/4] Automatic Model Selection & Saving …")

# Ranking logic
def model_score_key(model_name):
    m = all_metrics[model_name]
    # To use tie-breakers with absolute tolerances, we can construct a tuple.
    # Since we want to check differences strictly within thresholds (0.005, 0.01)
    # python sorting directly with a custom comparison is better.
    return m
    
def compare_models(name1, name2):
    m1 = all_metrics[name1]
    m2 = all_metrics[name2]
    
    # 1. F1
    if abs(m1["f1"] - m2["f1"]) > 0.005:
        return 1 if m1["f1"] > m2["f1"] else -1
        
    # 2. Recall
    if abs(m1["recall"] - m2["recall"]) > 0.01:
        return 1 if m1["recall"] > m2["recall"] else -1
        
    # 3. AUC
    if abs(m1["auc"] - m2["auc"]) > 1e-5:
        return 1 if m1["auc"] > m2["auc"] else -1
        
    # 4. Precision
    if m1["precision"] != m2["precision"]:
        return 1 if m1["precision"] > m2["precision"] else -1
    return 0

from functools import cmp_to_key
sorted_model_names = sorted(all_metrics.keys(), key=cmp_to_key(compare_models), reverse=True)

production_model_name = sorted_model_names[0]
best_metrics = all_metrics[production_model_name]
production_pipe = all_pipelines[production_model_name]

print(f"      Winning Model: {production_model_name}")

# Justification
def get_justification(ranks):
    winner = ranks[0]
    runner_up = ranks[1]
    w_m = all_metrics[winner]
    r_m = all_metrics[runner_up]
    
    if abs(w_m["f1"] - r_m["f1"]) > 0.005:
        return f"Selected automatically for highest F1-score ({w_m['f1']:.3f})."
    elif abs(w_m["recall"] - r_m["recall"]) > 0.01:
        return f"Selected automatically: F1-score tied with runner-up, but achieved higher Recall ({w_m['recall']:.3f})."
    elif abs(w_m["auc"] - r_m["auc"]) > 1e-5:
        return f"Selected automatically: F1 and Recall tied, but achieved higher AUC ({w_m['auc']:.3f})."
    else:
        return f"Selected automatically via precision tie-breaker ({w_m['precision']:.3f})."

reason = get_justification(sorted_model_names)
print(f"      Reason: {reason}")

# Rankings JSON
ranking = []
for i, name in enumerate(sorted_model_names):
    ranking.append({"rank": i + 1, "model": name})

metadata = {
    "model": production_model_name,
    "trained_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    "dataset_rows": int(len(df)),
    "dataset_features": len(FEATURES),
    "training_time_sec": int(time.time() - start_time),
    "selection_reason": reason,
    "ranking": ranking
}

# Save Model
with open(ML_DIR / "model.pkl", "wb") as f:
    pickle.dump(production_pipe, f)

with open(ML_DIR / "feature_names.json", "w", encoding="utf-8") as f:
    json.dump(FEATURES, f)

# Save Metrics
with open(ML_DIR / "all_model_metrics.json", "w", encoding="utf-8") as f:
    json.dump(all_metrics, f, indent=2)

# Save Metadata
with open(ML_DIR / "production_model.json", "w", encoding="utf-8") as f:
    json.dump(metadata, f, indent=2)

# Save Feature Importances
def save_fi(filename, importances):
    fi = sorted(zip(FEATURES, importances), key=lambda x: x[1], reverse=True)
    with open(ML_DIR / filename, "w", encoding="utf-8") as f:
        json.dump([{"feature": k, "importance": round(v, 4)} for k, v in fi], f, indent=2)

# Logistic
lr_clf = all_pipelines["Logistic Regression"].named_steps["clf"]
save_fi("feature_importance_logistic.json", np.abs(lr_clf.coef_[0]).tolist())

# XGBoost
xgb_clf = all_pipelines["XGBoost"].named_steps["clf"]
save_fi("feature_importance_xgboost.json", xgb_clf.feature_importances_.tolist())

# CatBoost
cat_clf = all_pipelines["CatBoost"].named_steps["clf"]
save_fi("feature_importance_catboost.json", cat_clf.get_feature_importance().tolist())

# Note: Ensemble gets no feature importance.

# Score all junctions with Production Model
X_all = jxn_feats[FEATURES].fillna(0).values
probs = production_pipe.predict_proba(X_all)[:, 1]

jxn_feats["hotspot_prob"] = (probs * 100).round(1)
jxn_feats["hotspot_pred"] = production_pipe.predict(X_all)
jxn_feats["label"] = jxn_feats["high_impact"]

# Update junction_pdi.csv
pdi_full = pd.read_csv(OUT_DIR / "junction_pdi.csv")
for col in ["hotspot_prob", "hotspot_pred", "label"]:
    if col in pdi_full.columns:
        pdi_full = pdi_full.drop(columns=[col])

merged = pdi_full.merge(
    jxn_feats[["junction_name", "hotspot_prob", "hotspot_pred", "label"]],
    on="junction_name",
    how="left",
)
merged.to_csv(OUT_DIR / "junction_pdi.csv", index=False)

# Update junctions.geojson
import json
if (OUT_DIR / "junctions.geojson").exists():
    with open(OUT_DIR / "junctions.geojson", "r") as f:
        geojson = json.load(f)
    
    # lookup map
    prob_map = dict(zip(jxn_feats["junction_name"], jxn_feats["hotspot_prob"]))
    
    for feat in geojson["features"]:
        jname = feat["properties"].get("junction_name")
        if jname in prob_map:
            feat["properties"]["hotspot_prob"] = prob_map[jname]
            
    with open(OUT_DIR / "junctions.geojson", "w") as f:
        json.dump(geojson, f)

print("\n" + "=" * 60)
print(f"  Unified ML training complete.")
print(f"  Production: {production_model_name}  |  AUC: {best_metrics['auc']:.3f}  |  F1: {best_metrics['f1']:.3f}")
print("=" * 60)
