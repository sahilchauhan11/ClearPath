import pandas as pd

df = pd.read_csv("data/processed/enforcement_schedule.csv")

for station in ["Shivajinagar", "Upparpet"]:
    print(f"\n=== {station} ===")
    print(
        df[df["police_station"] == station][
            ["day", "shift", "junction_short"]
        ].to_string(index=False)
    )
