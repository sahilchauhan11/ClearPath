import React, { useEffect, useState } from "react";
import axios from "axios";
import API_BASE from "../api";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  Filler,
} from "chart.js";
import { Bar, Line, Doughnut } from "react-chartjs-2";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  Filler,
);

const SCALE_X = {
  ticks: { color: "#94A3B8", font: { size: 10 } },
  grid: { color: "rgba(255, 255, 255, 0.05)" },
};
const SCALE_Y = {
  ticks: {
    color: "#94A3B8",
    font: { size: 10 },
    callback: (v) => (v >= 1000 ? (v / 1000).toFixed(0) + "k" : v),
  },
  grid: { color: "rgba(255, 255, 255, 0.05)" },
};

const fmtNum = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Number(n).toLocaleString();
  return String(n);
};

const Analytics = () => {
  const [hourly, setHourly] = useState([]);
  const [dow, setDow] = useState([]);
  const [monthly, setMonthly] = useState([]);
  const [stations, setStations] = useState([]);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [hr, d, mon, stat] = await Promise.all([
          axios.get(`${API_BASE}/api/hourly`),
          axios.get(`${API_BASE}/api/dow`),
          axios.get(`${API_BASE}/api/monthly`),
          axios.get(`${API_BASE}/api/stations`),
        ]);
        setHourly(hr.data);
        setDow(d.data);
        setMonthly(mon.data);
        setStations(stat.data);
      } catch (err) {
        console.error("Error fetching analytics data", err);
      }
    };
    fetchData();
  }, []);

  const hourlyData = {
    labels: hourly.map((d) => `${d.hour}h`),
    datasets: [
      {
        data: hourly.map((d) => d.count),
        backgroundColor: hourly.map((d) =>
          d.hour <= 6
            ? "rgba(184,50,50,0.7)"
            : d.hour >= 17 && d.hour <= 20
              ? "rgba(200,135,42,0.6)"
              : "rgba(107,123,110,0.3)",
        ),
        borderRadius: 2,
      },
    ],
  };

  const violTypes = [
    { type: "Wrong Parking", count: 138764 },
    { type: "No Parking", count: 119576 },
    { type: "Main Road + Wrong", count: 9472 },
    { type: "Main Road + No Park", count: 4818 },
    { type: "Wrong + Defective Plate", count: 3317 },
    { type: "No Park + Main Road", count: 2449 },
  ];

  const violTypeData = {
    labels: violTypes.map((d) => d.type),
    datasets: [
      {
        data: violTypes.map((d) => d.count),
        borderRadius: 3,
        backgroundColor: violTypes.map((_, i) =>
          i < 2 ? "rgba(27,42,59,0.75)" : "rgba(200,135,42,0.6)",
        ),
      },
    ],
  };

  const veh = [
    { type: "Scooter", count: 94856, weight: 0.8 },
    { type: "Car", count: 88870, weight: 1.4 },
    { type: "Motorcycle", count: 40811, weight: 0.8 },
    { type: "Auto", count: 37813, weight: 1.1 },
    { type: "Maxi-cab", count: 11372, weight: 1.3 },
    { type: "LGV", count: 8255, weight: 1.2 },
  ];

  const vehicleSevData = {
    labels: veh.map((v) => v.type),
    datasets: [
      {
        label: "Volume",
        data: veh.map((v) => v.count),
        backgroundColor: "rgba(42,85,155,0.5)",
        borderRadius: 3,
        yAxisID: "y",
      },
      {
        label: "Severity",
        type: "line",
        data: veh.map((v) => v.weight * 50000),
        borderColor: "#F59E0B",
        backgroundColor: "transparent",
        pointBackgroundColor: "#F59E0B",
        pointRadius: 5,
        tension: 0.3,
        yAxisID: "y",
      },
    ],
  };

  const dowData = {
    labels: dow.map((d) => d.day_of_week),
    datasets: [
      {
        data: dow.map((d) => d.count),
        backgroundColor: "rgba(200,135,42,0.55)",
        borderRadius: 3,
      },
    ],
  };

  const monthlyData = {
    labels: monthly.map((d) => d.month_name),
    datasets: [
      {
        data: monthly.map((d) => d.count),
        borderColor: "#06B6D4",
        backgroundColor: "rgba(6, 182, 212, 0.1)",
        fill: true,
        tension: 0.4,
        pointBackgroundColor: "#06B6D4",
        pointRadius: 4,
      },
    ],
  };

  const pdiWeightData = {
    labels: [
      "Bias-corrected frequency",
      "Main road rate",
      "Repeat consistency",
      "Multi-violation rate",
      "Peak-hour rate",
    ],
    datasets: [
      {
        data: [35, 20, 20, 15, 10],
        backgroundColor: [
          "#0EA5E9",
          "#EF4444",
          "#10B981",
          "#F59E0B",
          "#06B6D4",
        ],
        borderWidth: 2,
        borderColor: "#0B1120",
      },
    ],
  };

  const totalStations = stations.reduce((s, d) => s + d.total, 0);
  const maxStation = stations.length > 0 ? stations[0].total : 1;

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { x: SCALE_X, y: SCALE_Y },
  };

  return (
    <div className="p-4 md:p-7">
      <div className="px-4 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 border-b border-black/10 flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-5 bg-white/40 backdrop-blur-md mb-6">
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase text-emerald-600 mb-2">Data Analysis</div>
          <h1 className="text-[22px] md:text-[26px] font-bold text-slate-800 tracking-tight leading-tight">Analytics</h1>
          <p className="text-[13px] md:text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
            Enforcement bias · temporal patterns · violation breakdown · station
            coverage
          </p>
        </div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0 mb-8">
        <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
          <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">
            Enforcement bias — the finding that changes how you read this data
          </span>
        </div>
        <div className="p-4 md:p-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 md:gap-6 mb-8">
            <div className="bg-red-600/5 border border-red-600/20 rounded-xl p-5 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest text-red-600 mb-2">
                Night patrol (0–6h)
              </div>
              <div className="text-[30px] md:text-[34px] font-bold text-red-600 tabular-nums">
                60.1%
              </div>
              <div className="text-[12px] text-slate-500 mt-1">
                179,469 records
              </div>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest text-emerald-600 mb-2">
                Day window (7–17h)
              </div>
              <div className="text-[30px] md:text-[34px] font-bold text-emerald-600 tabular-nums">
                9.7%
              </div>
              <div className="text-[12px] text-slate-500 mt-1">
                28,995 records
              </div>
            </div>
            <div className="bg-amber-600/5 border border-amber-600/20 rounded-xl p-5 text-center">
              <div className="text-[11px] font-bold uppercase tracking-widest text-amber-600 mb-2">
                Evening (18–23h)
              </div>
              <div className="text-[30px] md:text-[34px] font-bold text-amber-600 tabular-nums">
                30.1%
              </div>
              <div className="text-[12px] text-slate-500 mt-1">
                89,981 records
              </div>
            </div>
          </div>
          <div className="h-[180px] md:h-[200px] mb-8">
            {hourly.length > 0 && (
              <Bar data={hourlyData} options={commonOptions} />
            )}
          </div>
          <div className="bg-red-50 border-l-4 border-red-500 p-4 text-red-900 text-[13px] leading-relaxed rounded-r-xl shadow-sm">
            <strong>What this means:</strong> The spike at 2–5 AM is a patrol
            artifact — violations are recorded when teams go out, not when
            violations are worst. A raw heatmap shows where police already
            patrol. ClearPath – AI-Powered Smart Traffic Violation Analytics &
            Enforcement Planning System corrects for this by dividing violation
            density by patrol-window exposure, surfacing locations that are
            genuinely underenforced.
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Violation type frequency</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="h-[240px]">
              <Bar
                data={violTypeData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  indexAxis: "y",
                  plugins: { legend: { display: false } },
                  scales: { y: SCALE_X, x: SCALE_Y },
                }}
              />
            </div>
            <p className="text-[12px] text-slate-500 mt-6 leading-relaxed">
              13.4% of records carry 2+ offence types simultaneously — these
              compound violations score 1.5× in the PDI formula
            </p>
          </div>
        </div>
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">
              Vehicle type &amp; carriageway severity
            </span>
          </div>
          <div className="p-4 md:p-6">
            <div className="h-[220px]">
              <Bar
                data={vehicleSevData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: {
                    legend: {
                      display: true,
                      position: "top",
                      labels: { font: { size: 10 }, boxWidth: 10, padding: 8 },
                    },
                  },
                  scales: { y: SCALE_Y, x: SCALE_X },
                }}
              />
            </div>
            <p className="text-[12px] text-slate-500 mt-6 leading-relaxed">
              Severity weight reflects carriageway width blocked: Private Bus
              1.5×, Car 1.4×, Scooter 0.8×
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Day-of-week distribution</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="h-[200px]">
              {dow.length > 0 && <Bar data={dowData} options={commonOptions} />}
            </div>
          </div>
        </div>
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">
              Monthly trend — Nov 2023 to Apr 2024
            </span>
          </div>
          <div className="p-4 md:p-6">
            <div className="h-[200px]">
              {monthly.length > 0 && (
                <Line data={monthlyData} options={commonOptions} />
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">PDI formula — component weights</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="h-[220px]">
              <Doughnut
                data={pdiWeightData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  cutout: "58%",
                  plugins: {
                    legend: {
                      display: true,
                      position: "right",
                      labels: { font: { size: 10 }, boxWidth: 10, padding: 6 },
                    },
                  },
                }}
              />
            </div>
            <div className="mt-4">
              {[
                [
                  "Bias-corrected frequency",
                  "35%",
                  "Violations divided by patrol-hour exposure",
                ],
                [
                  "Main road blockage rate",
                  "20%",
                  "Share involving carriageway violations",
                ],
                [
                  "Repeat consistency",
                  "20%",
                  "Fraction of weeks junction was active",
                ],
                [
                  "Multi-violation rate",
                  "15%",
                  "Share with 2+ simultaneous offences",
                ],
                ["Peak-hour share", "10%", "Share during 7–10h and 17–20h"],
              ].map(([l, w, d]) => (
                <div
                  key={l}
                  className="flex justify-between py-1.5 border-b border-black/5 last:border-0 gap-3"
                >
                  <div>
                    <div className="text-[11.5px] font-semibold text-slate-800">
                      {l}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {d}
                    </div>
                  </div>
                  <div className="font-bold text-slate-800 text-[12px] flex items-center shrink-0">
                    {w}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Multi-violation analysis</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-emerald-600/5 border border-emerald-600/20 rounded-xl p-4 text-center">
                <div className="text-[24px] md:text-[26px] font-bold text-emerald-600">
                  86.6%
                </div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 mt-1">
                  Single offence
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  258,340 records
                </div>
              </div>
              <div className="bg-red-600/5 border border-red-600/20 rounded-xl p-4 text-center">
                <div className="text-[24px] md:text-[26px] font-bold text-red-600">
                  13.4%
                </div>
                <div className="text-[10px] font-bold uppercase tracking-widest text-red-600 mt-1">
                  Multiple offences
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  40,110 records
                </div>
              </div>
            </div>
            <div className="bg-amber-50 border-l-4 border-amber-500 p-4 text-amber-900 text-[13px] leading-relaxed rounded-r-xl shadow-sm">
              <strong>BTP092 (Builders Junction)</strong> has only 96 total
              violations but a PDI of 64.6 — because 47% are multi-offence
              main-road blockages. Raw counts miss this entirely.
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
        <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
          <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">
            Police station enforcement coverage
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px] min-w-[640px]">
            <thead>
              <tr>
                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Station</th>
                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Violations recorded</th>
                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Named junctions</th>
                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">City share</th>
                <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02] w-[160px]">Coverage</th>
              </tr>
            </thead>
            <tbody>
              {stations.length === 0 ? (
                <tr>
                  <td colSpan="5">
                    <div className="h-40 bg-black/[0.03] animate-pulse rounded-xl m-2"></div>
                  </td>
                </tr>
              ) : (
                stations.slice(0, 14).map((s) => (
                  <tr key={s.police_station} className="border-b border-black/5 hover:bg-black/[0.015] transition-colors">
                    <td className="px-4 py-3 align-middle font-semibold text-slate-800">{s.police_station}</td>
                    <td className="px-4 py-3 align-middle text-slate-800 font-mono tabular-nums">{fmtNum(s.total)}</td>
                    <td className="px-4 py-3 align-middle text-slate-800 font-mono tabular-nums">{s.jxn_count}</td>
                    <td className="px-4 py-3 align-middle text-slate-500 font-mono tabular-nums">
                      {((s.total / totalStations) * 100).toFixed(1)}%
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="h-1.5 bg-black/5 rounded-full overflow-hidden w-[140px]">
                        <div
                          className="h-full bg-amber-500 rounded-full"
                          style={{ width: `${((s.total / maxStation) * 100).toFixed(0)}%` }}
                        ></div>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Analytics;