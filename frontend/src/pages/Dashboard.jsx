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
import { CalendarDays } from "lucide-react";
import { Link } from "react-router-dom";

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

ChartJS.defaults.font.family = "'Inter', sans-serif";
ChartJS.defaults.font.size = 11;
ChartJS.defaults.color = "#94A3B8";
ChartJS.defaults.borderColor = "rgba(255, 255, 255, 0.05)";
ChartJS.defaults.plugins.legend.display = false;
ChartJS.defaults.plugins.tooltip.backgroundColor = "rgba(15, 23, 42, 0.95)";
ChartJS.defaults.plugins.tooltip.titleColor = "#F8FAFC";
ChartJS.defaults.plugins.tooltip.bodyColor = "rgba(255,255,255,0.8)";
ChartJS.defaults.plugins.tooltip.padding = 10;
ChartJS.defaults.plugins.tooltip.cornerRadius = 6;
ChartJS.defaults.plugins.tooltip.displayColors = false;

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

const TIER_COLOR = {
  Critical: "#EF4444",
  High: "#F59E0B",
  Medium: "#10B981",
  Low: "rgba(255,255,255,0.2)",
};

const tierColor = (t) => TIER_COLOR[t] || "rgba(255,255,255,0.2)";
const fmtNum = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Number(n).toLocaleString();
  return String(n);
};

/**
 * Main Dashboard Component
 * Serves as the landing page, providing a high-level overview of parking enforcement intelligence.
 * Displays key metrics, a top hotspots leaderboard, and various analytical charts (hourly, daily, monthly trends).
 */
const Dashboard = () => {
  // State for all dashboard data sections
  const [summary, setSummary] = useState(null);
  const [leaderboard, setLeaderboard] = useState([]);
  const [stations, setStations] = useState([]);
  const [hourly, setHourly] = useState([]);
  const [dow, setDow] = useState([]);
  const [monthly, setMonthly] = useState([]);
  const [vehicles, setVehicles] = useState([]);

  /**
   * Fetch all dashboard data concurrently on component mount.
   * This includes summary stats, leaderboard, station counts, and temporal chart data.
   */
  useEffect(() => {
    const fetchData = async () => {
      try {
        const [sum, lead, stat, hr, d, mon, veh] = await Promise.all([
          axios.get(`${API_BASE}/api/summary`),
          axios.get(`${API_BASE}/api/pdi-leaderboard?n=15`),
          axios.get(`${API_BASE}/api/stations`),
          axios.get(`${API_BASE}/api/hourly`),
          axios.get(`${API_BASE}/api/dow`),
          axios.get(`${API_BASE}/api/monthly`),
          axios.get(`${API_BASE}/api/vehicle-types`),
        ]);
        setSummary(sum.data);
        setLeaderboard(lead.data);
        setStations(stat.data.slice(0, 8));
        setHourly(hr.data);
        setDow(d.data);
        setMonthly(mon.data);
        setVehicles(veh.data.slice(0, 6));
      } catch (err) {
        console.error("Error fetching dashboard data", err);
      }
    };
    fetchData();
  }, []);

  if (!summary)
    return <div style={{ padding: "2rem" }}>Loading Dashboard...</div>;

  // Determine the maximum station count for relative bar chart scaling
  const maxStation = stations.length > 0 ? stations[0].total : 1;

  // --- Chart Configurations ---

  /**
   * Configuration for the Hourly Violations bar chart.
   * Highlights the 0-6h and 17-20h windows specifically.
   */
  const hourlyData = {
    labels: hourly.map((d) => `${d.hour}h`),
    datasets: [
      {
        data: hourly.map((d) => d.count),
        backgroundColor: hourly.map((d) =>
          d.hour <= 6
            ? "rgba(184,50,50,0.65)"
            : d.hour >= 17 && d.hour <= 20
              ? "rgba(200,135,42,0.6)"
              : "rgba(107,123,110,0.35)",
        ),
        borderRadius: 2,
      },
    ],
  };

  /**
   * Configuration for the Day of Week bar chart.
   */
  const dowData = {
    labels: dow.map((d) => d.day_of_week.slice(0, 3)),
    datasets: [
      {
        data: dow.map((d) => d.count),
        backgroundColor: "rgba(200,135,42,0.55)",
        borderRadius: 3,
      },
    ],
  };

  /**
   * Configuration for the Monthly Trend line chart.
   */
  const monthlyData = {
    labels: monthly.map((d) => d.month_name),
    datasets: [
      {
        label: "Violations",
        data: monthly.map((d) => d.count),
        borderColor: "#06B6D4",
        backgroundColor: "rgba(6, 182, 212, 0.1)",
        fill: true,
        pointBackgroundColor: "#06B6D4",
        pointRadius: 4,
      },
    ],
  };

  /**
   * Configuration for the Vehicle Type Distribution doughnut chart.
   */
  const vehicleData = {
    labels: vehicles.map((d) => d.vehicle_type),
    datasets: [
      {
        data: vehicles.map((d) => d.count),
        backgroundColor: [
          "#0EA5E9",
          "#F59E0B",
          "#10B981",
          "#EF4444",
          "#06B6D4",
          "rgba(255,255,255,0.2)",
        ],
        borderWidth: 2,
        borderColor: "#0B1120",
      },
    ],
  };

  const vehicleOptions = {
    responsive: true,
    maintainAspectRatio: false,
    cutout: "62%",
    plugins: {
      legend: {
        display: true,
        position: "right",
        labels: { font: { size: 10 }, boxWidth: 10, padding: 8 },
      },
    },
  };

  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: { x: SCALE_X, y: SCALE_Y },
  };

  return (
    <div className="p-4 md:p-7">
      <div className="px-4 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 border-b border-black/10 flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-5 bg-white/40 backdrop-blur-md">
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase text-emerald-600 mb-2">Command Overview</div>
          <h1 className="text-[21px] md:text-[26px] font-bold text-slate-800 tracking-tight leading-tight">
            Bengaluru Parking Enforcement Intelligence
          </h1>
          <p className="text-[13px] md:text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
            Bias-corrected violation analysis across {summary.total_junctions}{" "}
            BTP-coded junctions · {summary.total_stations} police stations
          </p>
        </div>
        <div className="flex gap-3 items-center shrink-0 flex-wrap">
          <Link to="/schedule" className="inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold rounded-lg bg-amber-600 text-white shadow-[0_4px_10px_rgba(217,119,6,0.2)] hover:bg-amber-500 hover:shadow-[0_6px_20px_rgba(217,119,6,0.4)] transition-all">
            <CalendarDays size={13} />
            View deployment schedule
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6 mt-6">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl p-6 relative shadow-[0_8px_30px_rgba(0,0,0,0.04)] hover:-translate-y-0.5 hover:border-black/15 transition-all">
          <div className="absolute top-0 left-0 bottom-0 w-1 rounded-l-2xl bg-amber-600 shadow-[2px_0_10px_rgba(217,119,6,0.3)]"></div>
          <div className="text-[11px] font-semibold tracking-widest uppercase text-slate-600 mb-2">Total violations</div>
          <div className="text-[28px] md:text-[32px] font-bold text-slate-800 tabular-nums tracking-tight leading-none">
            {summary.total_violations.toLocaleString()}
          </div>
          <div className="text-[12px] text-slate-500 mt-1.5">Nov 2023 – Apr 2024</div>
        </div>
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl p-6 relative shadow-[0_8px_30px_rgba(0,0,0,0.04)] hover:-translate-y-0.5 hover:border-black/15 transition-all">
          <div className="absolute top-0 left-0 bottom-0 w-1 rounded-l-2xl bg-red-600 shadow-[2px_0_10px_rgba(220,38,38,0.3)]"></div>
          <div className="text-[11px] font-semibold tracking-widest uppercase text-slate-600 mb-2">Critical junctions</div>
          <div className="text-[28px] md:text-[32px] font-bold text-slate-800 tabular-nums tracking-tight leading-none">{summary.critical_junctions}</div>
          <div className="text-[12px] text-slate-500 mt-1.5">PDI score above 80</div>
        </div>
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl p-6 relative shadow-[0_8px_30px_rgba(0,0,0,0.04)] hover:-translate-y-0.5 hover:border-black/15 transition-all">
          <div className="absolute top-0 left-0 bottom-0 w-1 rounded-l-2xl bg-red-600 shadow-[2px_0_10px_rgba(220,38,38,0.3)]"></div>
          <div className="text-[11px] font-semibold tracking-widest uppercase text-slate-600 mb-2">Patrol-window bias</div>
          <div className="text-[28px] md:text-[32px] font-bold text-slate-800 tabular-nums tracking-tight leading-none">{summary.night_patrol_pct}%</div>
          <div className="text-[12px] text-slate-500 mt-1.5">Records in 0–6h window</div>
        </div>
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl p-6 relative shadow-[0_8px_30px_rgba(0,0,0,0.04)] hover:-translate-y-0.5 hover:border-black/15 transition-all">
          <div className="absolute top-0 left-0 bottom-0 w-1 rounded-l-2xl bg-emerald-600 shadow-[2px_0_10px_rgba(5,150,105,0.3)]"></div>
          <div className="text-[11px] font-semibold tracking-widest uppercase text-slate-600 mb-2">Named junctions</div>
          <div className="text-[28px] md:text-[32px] font-bold text-slate-800 tabular-nums tracking-tight leading-none">{summary.total_junctions}</div>
          <div className="text-[12px] text-slate-500 mt-1.5">BTP-coded intersections</div>
        </div>
      </div>

      <div className="border-l-[3px] border-amber-500 bg-amber-500/10 px-[18px] py-[14px] rounded-r-lg text-[13px] md:text-[13.5px] leading-relaxed backdrop-blur-md shadow-[0_2px_8px_rgba(0,0,0,0.04)] mb-10">
        <strong className="font-semibold text-slate-800">Enforcement bias detected:</strong> {summary.night_patrol_pct}%
        of all records fall in the 0–6h patrol window — a recording artifact,
        not actual peak violation time. Every PDI score in this system corrects
        for this by dividing violation density by estimated patrol-window
        exposure. Without this correction, enforcement resources follow existing
        patrol habits rather than actual demand.
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[65fr_35fr] gap-5 mb-10">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex flex-wrap items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">
              Parking disruption index — top junctions
            </span>
            <Link to="/map" className="inline-flex items-center justify-center gap-2 px-3 py-1.5 text-[12px] font-semibold rounded-lg bg-transparent text-slate-600 hover:bg-black/5 hover:text-slate-800 transition-all">
              View on map
            </Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px] min-w-[720px]">
              <thead>
                <tr>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02] w-8">#</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Junction</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Station</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02] w-[140px]">PDI score</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Tier</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Violations</th>
                  <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]"></th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.length === 0 && (
                  <tr>
                    <td colSpan="7">
                      <div className="animate-pulse bg-black/5 rounded w-full" style={{ height: "240px" }}></div>
                    </td>
                  </tr>
                )}
                {leaderboard.map((d) => (
                  <tr key={d.btp_code} className="hover:bg-black/[0.015] transition-colors">
                    <td className="px-4 py-3.5 border-b border-black/10 text-slate-500 text-[12px] align-middle tabular-nums">{d.rank}</td>
                    <td className="px-4 py-3.5 border-b border-black/10 text-slate-800 font-semibold align-middle tabular-nums">{d.junction_short || "—"}</td>
                    <td className="px-4 py-3.5 border-b border-black/10 text-[12px] text-slate-500 align-middle tabular-nums">{d.police_station}</td>
                    <td className="px-4 py-3.5 border-b border-black/10 align-middle">
                      <div className="flex items-center gap-3">
                        <div className="flex-1 h-1.5 bg-black/5 rounded-full overflow-hidden shadow-[inset_0_1px_3px_rgba(0,0,0,0.1)]">
                          <div
                            className="h-full rounded-full shadow-[0_0_10px_currentColor]"
                            style={{
                              width: `${d.pdi_score}%`,
                              backgroundColor: tierColor(d.pdi_tier),
                              color: tierColor(d.pdi_tier)
                            }}
                          ></div>
                        </div>
                        <span
                          className="text-[13px] font-semibold min-w-[38px] text-right tabular-nums"
                          style={{ color: tierColor(d.pdi_tier) }}
                        >
                          {d.pdi_score}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 border-b border-black/10 align-middle">
                      <span
                        className={`inline-flex items-center justify-center text-[10px] font-bold tracking-[0.08em] uppercase px-2 py-1 rounded ${
                            d.pdi_tier === 'Critical' ? 'bg-red-600/10 text-red-600 border border-red-600/20' :
                            d.pdi_tier === 'High' ? 'bg-amber-600/10 text-amber-600 border border-amber-600/20' :
                            d.pdi_tier === 'Medium' ? 'bg-emerald-600/10 text-emerald-600 border border-emerald-600/20' :
                            'bg-black/5 text-slate-600 border border-black/10'
                        }`}
                      >
                        {d.pdi_tier}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 border-b border-black/10 text-slate-800 font-mono align-middle tabular-nums">{fmtNum(d.total_violations)}</td>
                    <td className="px-4 py-3.5 border-b border-black/10 align-middle">
                      <a
                        href={`${API_BASE}/api/brief-pdf/${d.btp_code}`}
                        className="text-emerald-600 font-medium no-underline hover:underline hover:text-emerald-500"
                      >
                        Brief
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
            <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
              <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Violations by station</span>
            </div>
            <div className="p-4 md:p-6">
              {stations.length === 0 && (
                <div className="animate-pulse bg-black/5 rounded w-full" style={{ height: "180px" }}></div>
              )}
              {stations.map((s, idx) => (
                <div className={`flex items-center gap-3 py-2 ${idx !== stations.length - 1 ? 'border-b border-black/10' : ''}`} key={s.police_station}>
                  <span className="text-[13px] text-slate-800 w-[110px] sm:w-[148px] shrink-0 overflow-hidden text-ellipsis whitespace-nowrap">{s.police_station}</span>
                  <div className="flex-1 h-1.5 bg-black/5 rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full bg-emerald-600 shadow-[0_0_8px_rgba(5,150,105,0.5)]"
                      style={{
                        width: `${((s.total / maxStation) * 100).toFixed(0)}%`,
                      }}
                    ></div>
                  </div>
                  <span className="text-[12.5px] text-slate-600 min-w-[44px] text-right tabular-nums">{fmtNum(s.total)}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
            <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
              <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Vehicle type distribution</span>
            </div>
            <div className="p-4 md:p-6">
              <div className="w-full" style={{ height: "160px" }}>
                {vehicles.length > 0 && (
                  <Doughnut data={vehicleData} options={vehicleOptions} />
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Violations by hour</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="w-full" style={{ height: "180px" }}>
              {hourly.length > 0 && (
                <Bar data={hourlyData} options={commonOptions} />
              )}
            </div>
            <p className="text-[12px] text-slate-500 mt-4 leading-relaxed">
              Red bars = 0–6h patrol window. This spike is a recording artifact,
              not actual violation demand.
            </p>
          </div>
        </div>

        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Violations by day of week</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="w-full" style={{ height: "180px" }}>
              {dow.length > 0 && <Bar data={dowData} options={commonOptions} />}
            </div>
          </div>
        </div>

        <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden">
          <div className="px-4 md:px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
            <span className="text-[12px] md:text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Monthly trend</span>
          </div>
          <div className="p-4 md:p-6">
            <div className="w-full" style={{ height: "180px" }}>
              {monthly.length > 0 && (
                <Line data={monthlyData} options={commonOptions} />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Dashboard;