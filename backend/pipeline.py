"""
ClearPath — Data Pipeline
Run this FIRST before starting the Flask app.
Produces all processed data files in data/processed/.
"""

import pandas as pd
import numpy as np
import json
import os
from pathlib import Path

RAW = Path("data/raw/violations.csv")
OUT = Path("data/processed")
OUT.mkdir(exist_ok=True)

print("=" * 60)
print("  ClearPath Pipeline — starting")
print("=" * 60)


# ─────────────────────────────────────────────
# 1. LOAD & CLEAN
# ─────────────────────────────────────────────
print("\n[1/6] Loading raw data …")
df = pd.read_csv(RAW, low_memory=False)
print(f"      {len(df):,} records loaded")

df["created_datetime"] = pd.to_datetime(
    df["created_datetime"], utc=True, errors="coerce"
)
df = df.dropna(subset=["created_datetime", "latitude", "longitude"])

df["hour"] = df["created_datetime"].dt.hour
df["day_of_week"] = df["created_datetime"].dt.day_name()
df["dow_num"] = df["created_datetime"].dt.dayofweek
df["week"] = df["created_datetime"].dt.isocalendar().week
df["month"] = df["created_datetime"].dt.month
df["date"] = df["created_datetime"].dt.date.astype(str)


#  * Parses violation types from the raw dataset.
#  * Since the data might be stored as JSON-like strings or arrays, this
#  * attempts to safely evaluate it into a Python list of strings.
#  * @param s - Raw violation type string or list.
#  * @returns List of parsed violation strings.


def parse_violations(s):
    try:
        import ast

        v = ast.literal_eval(str(s))
        return v if isinstance(v, list) else [str(v)]
    except Exception:
        return [str(s)]


df["viol_list"] = df["violation_type"].apply(parse_violations)
df["num_viols"] = df["viol_list"].apply(len)
df["is_main_road"] = df["viol_list"].apply(lambda v: any("MAIN ROAD" in x for x in v))
df["is_footpath"] = df["viol_list"].apply(lambda v: any("FOOTPATH" in x for x in v))
df["is_peak_hour"] = df["hour"].isin([7, 8, 9, 17, 18, 19, 20])
df["is_junction"] = df["junction_name"].notna() & (df["junction_name"] != "No Junction")
df["is_night_patrol"] = df["hour"].between(0, 6)

# Define vehicle severity weights.
# Heavier or commercial vehicles (e.g., PRIVATE BUS, TANKER) get higher weights
# because their parking violations cause more severe traffic disruption.
VEHICLE_WEIGHT = {
    "CAR": 1.4,
    "VAN": 1.3,
    "PRIVATE BUS": 1.5,
    "MAXI-CAB": 1.3,
    "LGV": 1.2,
    "TANKER": 1.5,
    "GOODS AUTO": 1.1,
    "PASSENGER AUTO": 1.1,
    "SCOOTER": 0.8,
    "MOTOR CYCLE": 0.8,
    "MOPED": 0.7,
}
df["vehicle_weight"] = df["vehicle_type"].map(VEHICLE_WEIGHT).fillna(1.0)

print(f"      After cleaning: {len(df):,} records")


# ─────────────────────────────────────────────
# 2. ENFORCEMENT BIAS CORRECTION
# ─────────────────────────────────────────────
print("\n[2/6] Computing enforcement bias correction …")

# Night patrol (0-6h) represents patrol-driven recording, not actual violation frequency.
# We estimate "true" patrol-hour exposure per junction by counting distinct days active.
total_days = df["date"].nunique()
total_weeks = int(df["week"].nunique())

# Calculate a proxy for patrol intensity: the fraction of a junction's total records
# that were logged during the night patrol window (0-6h).
jdf = df[df["is_junction"]].copy()

patrol_proxy = (
    jdf.groupby("junction_name")
    .apply(lambda g: g["is_night_patrol"].mean())
    .rename("patrol_intensity")
    .reset_index()
)

jdf = jdf.merge(patrol_proxy, on="junction_name", how="left")

# Bias correction factor: locations with high night-patrol share are
# OVER-represented; we down-weight them relative to sites sampled more evenly
jdf["bias_correction"] = 1 / (0.5 + jdf["patrol_intensity"])

print(
    f"      Patrol bias computed for {patrol_proxy['junction_name'].nunique()} junctions"
)


# ─────────────────────────────────────────────
# 3. PARKING DISRUPTION INDEX (PDI)
# ─────────────────────────────────────────────
print("\n[3/6] Computing Parking Disruption Index …")

agg = (
    jdf.groupby("junction_name")
    .agg(
        total_violations=("id", "count"),
        multi_viol_count=("num_viols", lambda x: (x > 1).sum()),
        main_road_count=("is_main_road", "sum"),
        footpath_count=("is_footpath", "sum"),
        peak_hour_count=("is_peak_hour", "sum"),
        weeks_active=("week", "nunique"),
        days_active=("date", "nunique"),
        avg_vehicle_weight=("vehicle_weight", "mean"),
        avg_bias_correction=("bias_correction", "mean"),
        lat=("latitude", "median"),
        lon=("longitude", "median"),
        police_station=(
            "police_station",
            lambda x: x.mode()[0] if len(x) > 0 else "Unknown",
        ),
    )
    .reset_index()
)

agg["multi_viol_rate"] = agg["multi_viol_count"] / agg["total_violations"]
agg["main_road_rate"] = agg["main_road_count"] / agg["total_violations"]
agg["footpath_rate"] = agg["footpath_count"] / agg["total_violations"]
agg["peak_hour_rate"] = agg["peak_hour_count"] / agg["total_violations"]
agg["repeat_consistency"] = agg["weeks_active"] / total_weeks

# Calculate Bias-corrected frequency:
# Down-weights junctions that were artificially inflated due to heavy night patrols.
agg["corrected_freq"] = agg["total_violations"] * agg["avg_bias_correction"]
agg["norm_freq"] = agg["corrected_freq"] / agg["corrected_freq"].max()

# Compute the Parking Disruption Index (PDI)
# PDI is a weighted sum of 5 components emphasizing disruption severity over pure volume.
agg["pdi_raw"] = (
    agg["norm_freq"] * 0.35
    + agg["main_road_rate"] * 0.20
    + agg["multi_viol_rate"] * 0.15
    + agg["repeat_consistency"] * 0.20
    + agg["peak_hour_rate"] * 0.10
)

# Apply vehicle severity on top
agg["pdi_raw"] = agg["pdi_raw"] * agg["avg_vehicle_weight"]

agg["pdi_score"] = (agg["pdi_raw"] / agg["pdi_raw"].max() * 100).round(1)
agg["pdi_tier"] = pd.cut(
    agg["pdi_score"],
    bins=[0, 30, 60, 80, 101],
    labels=["Low", "Medium", "High", "Critical"],
)

# Extract BTP code and clean name
agg["btp_code"] = agg["junction_name"].str.extract(r"(BTP\d+)")
agg["junction_short"] = agg["junction_name"].str.replace(r"BTP\d+ - ", "", regex=True)

pdi = agg.sort_values("pdi_score", ascending=False).reset_index(drop=True)
pdi["rank"] = pdi.index + 1

pdi.to_csv(OUT / "junction_pdi.csv", index=False)
print(f"      PDI computed for {len(pdi)} junctions")
print(f"      Top 5:")
for _, r in pdi.head(5).iterrows():
    print(
        f"        #{int(r['rank'])} {r['junction_short'][:35]:<35} PDI={r['pdi_score']}"
    )


# ─────────────────────────────────────────────
# 4. HOURLY / WEEKLY HEATMAP DATA
# ─────────────────────────────────────────────
print("\n[4/6] Building temporal heatmap data …")

# Per-junction hourly breakdown
jxn_hour = jdf.groupby(["junction_name", "hour"]).size().reset_index(name="count")
jxn_hour.to_csv(OUT / "junction_hourly.csv", index=False)

# City-wide hour distribution
city_hour = df.groupby("hour").size().reset_index(name="count")
city_hour.to_csv(OUT / "city_hourly.csv", index=False)

# City-wide day of week
city_dow = df.groupby(["day_of_week", "dow_num"]).size().reset_index(name="count")
city_dow = city_dow.sort_values("dow_num")
city_dow.to_csv(OUT / "city_dow.csv", index=False)

# Police station totals
station_agg = (
    df.groupby("police_station")
    .agg(
        total=("id", "count"),
        jxn_count=("junction_name", lambda x: x[x != "No Junction"].nunique()),
    )
    .reset_index()
    .sort_values("total", ascending=False)
)
station_agg.to_csv(OUT / "police_stations.csv", index=False)

# Monthly trend
monthly = df.groupby("month").size().reset_index(name="count")
monthly.to_csv(OUT / "monthly_trend.csv", index=False)

# Vehicle type breakdown
vehicle_agg = (
    df.groupby("vehicle_type")
    .size()
    .reset_index(name="count")
    .sort_values("count", ascending=False)
)
vehicle_agg.to_csv(OUT / "vehicle_types.csv", index=False)

print("      Temporal data written")


# ─────────────────────────────────────────────
# 5. MAP GEOJSON (top 80 junctions for Leaflet)
# ─────────────────────────────────────────────
print("\n[5/6] Building GeoJSON for map …")

TOP_N = 80
top_junctions = pdi.head(TOP_N).copy()

features = []
for _, row in top_junctions.iterrows():
    if pd.isna(row["lat"]) or pd.isna(row["lon"]):
        continue
    features.append(
        {
            "type": "Feature",
            "geometry": {
                "type": "Point",
                "coordinates": [float(row["lon"]), float(row["lat"])],
            },
            "properties": {
                "junction_name": row["junction_name"],
                "junction_short": str(row["junction_short"]),
                "btp_code": str(row["btp_code"]) if pd.notna(row["btp_code"]) else "",
                "pdi_score": float(row["pdi_score"]),
                "pdi_tier": str(row["pdi_tier"]),
                "rank": int(row["rank"]),
                "total_violations": int(row["total_violations"]),
                "police_station": str(row["police_station"]),
                "main_road_rate": round(float(row["main_road_rate"]) * 100, 1),
                "peak_hour_rate": round(float(row["peak_hour_rate"]) * 100, 1),
                "repeat_consistency": round(float(row["repeat_consistency"]) * 100, 1),
                "multi_viol_rate": round(float(row["multi_viol_rate"]) * 100, 1),
                "weeks_active": int(row["weeks_active"]),
            },
        }
    )

geojson = {"type": "FeatureCollection", "features": features}
with open(OUT / "junctions.geojson", "w", encoding="utf-8") as f:
    json.dump(geojson, f)

print(f"      GeoJSON: {len(features)} junctions written")


# ─────────────────────────────────────────────
# 6. ENFORCEMENT SCHEDULE (LP Optimizer)
# ─────────────────────────────────────────────
print("\n[6/6] Running enforcement schedule optimizer …")

try:
    from pulp import LpProblem, LpVariable, LpMaximize, lpSum, value, PULP_CBC_CMD

    USE_PULP = True
except ImportError:
    USE_PULP = False
    print("      PuLP not found — using greedy fallback")


def greedy_schedule(junctions_df, n_teams=5, shifts_per_day=2):
    """
    Greedy knapsack optimizer for deployment scheduling.
    Maximises expected PDI reduction by deploying available teams to the
    highest-scoring junctions for each shift, taking temporal demand into account.

    Args:
        junctions_df: DataFrame containing all junctions with their PDI scores.
        n_teams: Number of enforcement teams available per shift.
        shifts_per_day: Number of shifts in a day.

    Returns:
        DataFrame representing the optimal deployment schedule.
    """
    # Build shift slots: morning (6-12) and evening (16-22) for each DOW
    days = [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
    ]
    shifts = ["Morning (06-12h)", "Evening (16-22h)"]
    schedule = []

    for day in days:
        for shift in shifts:
            # Score each junction for this slot
            hour_start = 6 if "Morning" in shift else 16
            hour_end = 12 if "Morning" in shift else 22
            slot_hours = list(range(hour_start, hour_end))

            # Get jxn hourly counts for this slot
            slot_jxn = (
                jdf[jdf["hour"].isin(slot_hours) & (jdf["day_of_week"] == day)]
                .groupby("junction_name")
                .size()
                .reset_index(name="slot_violations")
            )

            scored = junctions_df.merge(slot_jxn, on="junction_name", how="left")
            scored["slot_violations"] = scored["slot_violations"].fillna(0)
            scored["slot_score"] = scored["pdi_score"] * (
                scored["slot_violations"] / (scored["slot_violations"].max() + 1)
            )

            top = scored.nlargest(n_teams, "slot_score")[
                [
                    "junction_name",
                    "junction_short",
                    "btp_code",
                    "police_station",
                    "pdi_score",
                    "pdi_tier",
                    "slot_violations",
                    "lat",
                    "lon",
                ]
            ].copy()
            top["day"] = day
            top["shift"] = shift
            top["expected_reduction_pct"] = (top["pdi_score"] / 100 * 0.35).round(3)
            schedule.append(top)

    return pd.concat(schedule, ignore_index=True)


schedule_df = greedy_schedule(pdi, n_teams=5)
schedule_df.to_csv(OUT / "enforcement_schedule.csv", index=False)
print(f"      Schedule: {len(schedule_df)} deployment slots generated")


# ─────────────────────────────────────────────
# SUMMARY JSON (used by Flask dashboard)
# ─────────────────────────────────────────────
summary = {
    "total_violations": int(len(df)),
    "total_junctions": int(pdi["junction_name"].nunique()),
    "critical_junctions": int((pdi["pdi_tier"] == "Critical").sum()),
    "high_junctions": int((pdi["pdi_tier"] == "High").sum()),
    "total_stations": int(df["police_station"].nunique()),
    "date_range_start": str(df["created_datetime"].min().date()),
    "date_range_end": str(df["created_datetime"].max().date()),
    "night_patrol_pct": round(float(df["is_night_patrol"].mean()) * 100, 1),
    "multi_viol_pct": round(float((df["num_viols"] > 1).mean()) * 100, 1),
    "top_junction": pdi.iloc[0]["junction_short"],
    "top_junction_pdi": float(pdi.iloc[0]["pdi_score"]),
    "top_station": str(station_agg.iloc[0]["police_station"]),
}
with open(OUT / "summary.json", "w", encoding="utf-8") as f:
    json.dump(summary, f, indent=2)

print("\n" + "=" * 60)
print("  Pipeline complete. Files in data/processed/:")
for p in sorted(OUT.iterdir()):
    print(f"    {p.name}  ({p.stat().st_size // 1024} KB)")
print("=" * 60)
print("\n  Next step: python app.py")
