import React, { useEffect, useState, useMemo } from "react";
import axios from "axios";
import API_BASE from "../api";
import { MapContainer, TileLayer, Marker, Popup } from "react-leaflet";
import L from "leaflet";
import {
  Download,
  Calendar as CalendarIcon,
  Table as TableIcon,
  Map as MapIcon,
} from "lucide-react";
import "leaflet/dist/leaflet.css";

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const SHIFTS = ["Morning (06-12h)", "Evening (16-22h)"];
const TIER_C = {
  Critical: "#EF4444",
  High: "#F59E0B",
  Medium: "#10B981",
  Low: "rgba(255,255,255,0.2)",
};

/**
 * Formats a number for display.
 * - If the number is >= 1,000,000, it formats as 'X.XM' (e.g., 1.5M).
 * - If the number is >= 1,000, it formats with commas (e.g., 1,000).
 * - Otherwise, it returns the number as a string.
 */
const fmtNum = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Number(n).toLocaleString();
  return String(n);
};

/**
 * Creates a custom Leaflet icon for team markers on the map.
 * Generates an amber circular badge with the team number centered inside.
 * @param {number} teamNum - The team number to display (e.g., 'T1').
 */
const createTeamIcon = (teamNum) =>
  L.divIcon({
    className: "",
    html: `<div style="width:28px;height:28px;border-radius:50%;background:var(--amber, #F59E0B);border:2px solid rgba(255,255,255,0.1);box-shadow:0 2px 6px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;color:#000;font-family:'Inter',sans-serif">T${teamNum}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });

/**
 * Main Schedule Component
 * Displays the optimal deployment schedule for traffic enforcement.
 * Includes three primary views: a weekly calendar, a tabular list, and a spatial map view.
 */
const Schedule = () => {
  // State for raw data loaded from backend APIs
  const [scheduleData, setScheduleData] = useState([]);
  const [stations, setStations] = useState([]);
  const [productionModel, setProductionModel] = useState(null);

  // State for UI filters and active view tab
  const [stationFilter, setStationFilter] = useState("all");
  const [dayFilter, setDayFilter] = useState("all");
  const [shiftFilter, setShiftFilter] = useState("all");
  const [activeTab, setActiveTab] = useState("calendar"); // 'calendar', 'table', 'map'

  // State specifically for the map view's day/shift selection
  const [mapDay, setMapDay] = useState("Monday");
  const [mapShift, setMapShift] = useState("Morning");

  /**
   * Fetch initial data on component mount:
   * 1. The generated schedule data (junctions, shifts, teams)
   * 2. The list of unique police stations for the filter dropdown
   */
  useEffect(() => {
    axios
      .get(`${API_BASE}/api/schedule`)
      .then((res) => setScheduleData(res.data));
    axios
      .get(`${API_BASE}/api/stations`)
      .then((res) => setStations(res.data.map((s) => s.police_station)));
    axios
      .get(`${API_BASE}/api/production-model`)
      .then((res) => {
          if (res.data && res.data.model) {
              setProductionModel(res.data);
          }
      })
      .catch((err) => console.error("No production model found:", err));
  }, []);

  /**
   * Memoized filtered schedule data based on currently selected UI filters.
   * Re-evaluates whenever schedule data or any filter changes.
   */
  const filteredSched = useMemo(() => {
    return scheduleData.filter(
      (r) =>
        (stationFilter === "all" || r.police_station === stationFilter) &&
        (dayFilter === "all" || r.day === dayFilter) &&
        (shiftFilter === "all" || r.shift.includes(shiftFilter)),
    );
  }, [scheduleData, stationFilter, dayFilter, shiftFilter]);

  // Compute high-level summary metrics for the currently filtered data
  const uniqueJunctions = useMemo(
    () => [...new Set(filteredSched.map((r) => r.junction_short))],
    [filteredSched],
  );
  const avgPDI = filteredSched.length
    ? (
        filteredSched.reduce((s, r) => s + r.pdi_score, 0) /
        filteredSched.length
      ).toFixed(1)
    : "—";
  const avgRed = filteredSched.length
    ? (
        (filteredSched.reduce((s, r) => s + r.expected_reduction_pct, 0) /
          filteredSched.length) *
        100
      ).toFixed(0) + "%"
    : "—";

  /**
   * Generates and downloads a CSV file of the currently filtered schedule data.
   */
  const exportCSV = () => {
    const cols = [
      "day",
      "shift",
      "junction_short",
      "police_station",
      "pdi_score",
      "slot_violations",
      "expected_reduction_pct",
    ];
    const lines = [
      cols.join(","),
      ...filteredSched.map((r) => cols.map((c) => `"${r[c] || ""}"`).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(blob),
      download: "clearpath_schedule.csv",
    });
    a.click();
  };

  /**
   * Renders the weekly calendar view.
   * Organizes the flat schedule data into a 2D matrix of [Day][Shift].
   */
  const renderCalendar = () => {
    const byDay = {};
    DAYS.forEach((d) => (byDay[d] = { [SHIFTS[0]]: [], [SHIFTS[1]]: [] }));
    filteredSched.forEach((r) => {
      if (byDay[r.day] && byDay[r.day][r.shift] !== undefined) {
        byDay[r.day][r.shift].push(r);
      }
    });

    return (
      <div className="overflow-x-auto p-4">
        <div className="grid grid-cols-[40px_repeat(7,1fr)] gap-px bg-black/5 border border-black/5 rounded-xl overflow-hidden min-w-[1000px]">
          <div className="bg-black/[0.02] py-2.5 text-center text-[11px] font-bold tracking-[0.1em] uppercase text-slate-500"></div>
          {DAYS.map((d) => (
            <div key={d} className="bg-black/[0.02] py-2.5 text-center text-[11px] font-bold tracking-[0.1em] uppercase text-slate-500">
              {d.slice(0, 3).toUpperCase()}
            </div>
          ))}

          {SHIFTS.map((shift, si) => (
            <React.Fragment key={shift}>
              <div className="bg-black/[0.015] flex items-center justify-center">
                <span
                  style={{
                    writingMode: "vertical-rl",
                    transform: "rotate(180deg)",
                    fontSize: "10px",
                  }}
                  className="font-bold tracking-widest uppercase text-slate-400"
                >
                  {shift.split(" ")[0]}
                </span>
              </div>
              {DAYS.map((day) => {
                const rows = byDay[day][shift] || [];
                return (
                  <div
                    key={day}
                    className="bg-white p-2 flex flex-col gap-2 min-h-[120px]"
                  >
                    {rows.length === 0 ? (
                      <div className="p-1 text-[10px] text-slate-300 text-center mt-3">
                        —
                      </div>
                    ) : (
                      rows.map((r, i) => {
                        const col =
                          r.pdi_score >= 80
                            ? "#EF4444"
                            : r.pdi_score >= 60
                              ? "#F59E0B"
                              : r.pdi_score >= 30
                                ? "#10B981"
                                : "#0ea5e9";
                        return (
                          <div key={i} className="bg-black/[0.02] border border-black/5 rounded-lg p-2.5 hover:bg-black/[0.04] transition-colors relative">
                            <div className="text-[12px] font-bold text-slate-800 leading-tight mb-1 truncate">
                              {(r.junction_short || "").replace(
                                " Junction",
                                "",
                              )}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate mb-1.5">
                              {r.police_station.split(" ")[0]}
                            </div>
                            <div
                              className="text-[11px] font-semibold"
                              style={{ color: col }}
                            >
                              PDI {r.pdi_score.toFixed(0)} · ↓
                              {(r.expected_reduction_pct * 100).toFixed(0)}%
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                );
              })}
            </React.Fragment>
          ))}
        </div>
      </div>
    );
  };

  /**
   * Renders the tabular list view.
   * Displays the filtered schedule as a straightforward data table with sortable columns.
   */
  const renderTable = () => (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[13px] min-w-[860px]">
        <thead>
          <tr>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Day</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Shift</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Junction</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Station</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">PDI</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Slot violations</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]">Expected reduction</th>
            <th className="text-left px-4 py-3 text-[11px] font-semibold tracking-[0.06em] uppercase text-slate-600 border-b border-black/10 whitespace-nowrap bg-black/[0.02]"></th>
          </tr>
        </thead>
        <tbody>
          {filteredSched.length === 0 ? (
            <tr>
              <td
                colSpan="8"
                className="text-center py-8 text-slate-500"
              >
                No deployments match the selected filters
              </td>
            </tr>
          ) : (
            filteredSched.map((r, i) => (
              <tr key={i} className="hover:bg-black/[0.015] transition-colors">
                <td className="px-4 py-3 border-b border-black/5 align-middle text-slate-800">{r.day}</td>
                <td className="px-4 py-3 border-b border-black/5 align-middle text-[12px] text-slate-500">{r.shift}</td>
                <td className="px-4 py-3 border-b border-black/5 align-middle text-slate-800 font-semibold">{r.junction_short || "—"}</td>
                <td className="px-4 py-3 border-b border-black/5 align-middle text-[12px] text-slate-500">{r.police_station}</td>
                <td className="px-4 py-3 border-b border-black/5 align-middle">
                  <span
                    className="font-bold text-[14px]"
                    style={{
                      color: TIER_C[r.pdi_tier] || "#1e293b",
                    }}
                  >
                    {r.pdi_score.toFixed(1)}
                  </span>
                </td>
                <td className="px-4 py-3 border-b border-black/5 align-middle text-slate-800 font-mono tabular-nums">{fmtNum(r.slot_violations || 0)}</td>
                <td className="px-4 py-3 border-b border-black/5 align-middle text-emerald-600 font-semibold tabular-nums">
                  {(r.expected_reduction_pct * 100).toFixed(0)}%
                </td>
                <td className="px-4 py-3 border-b border-black/5 align-middle">
                  <a href={`${API_BASE}/api/brief-pdf/${r.btp_code}`} className="text-emerald-600 font-medium no-underline hover:underline hover:text-emerald-500">
                    Brief
                  </a>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );

  /**
   * Renders the spatial map view.
   * Shows Leaflet map with custom team markers based on the selected specific Day and Shift.
   */
  const renderMap = () => {
    const currentMapDay = dayFilter !== "All days" ? dayFilter : mapDay;
    const currentMapShift = shiftFilter !== "Both shifts" ? shiftFilter : mapShift;

    const mapFeatures = filteredSched.filter(
      (r) => r.day === currentMapDay && r.shift.includes(currentMapShift) && r.lat && r.lon,
    );
    return (
      <div className="p-4">
        <div className="flex flex-wrap gap-3 mb-3">
          <select
            className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[140px] disabled:opacity-60 disabled:cursor-not-allowed"
            value={currentMapDay}
            onChange={(e) => setMapDay(e.target.value)}
            disabled={dayFilter !== "All days"}
          >
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[140px] disabled:opacity-60 disabled:cursor-not-allowed"
            value={currentMapShift}
            onChange={(e) => setMapShift(e.target.value)}
            disabled={shiftFilter !== "Both shifts"}
          >
            <option value="Morning">Morning (06–12h)</option>
            <option value="Evening">Evening (16–22h)</option>
          </select>
        </div>
        <div className="h-[380px] sm:h-[460px] rounded-2xl border border-black/10 overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.04)] relative z-0">
          <MapContainer
            center={[12.972, 77.595]}
            zoom={12}
            zoomControl={false}
            className="h-full w-full"
          >
            <TileLayer
              attribution="&copy; CARTO"
              url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
              maxZoom={19}
            />
            {mapFeatures.map((r, i) => (
              <Marker
                key={i}
                position={[r.lat, r.lon]}
                icon={createTeamIcon(i + 1)}
              >
                <Popup className="rounded-xl overflow-hidden shadow-lg border-0">
                  <div className="font-serif text-[18px] text-slate-800 tracking-tight leading-tight mb-3 pr-4">{r.junction_short}</div>
                  <div className="grid grid-cols-2 gap-3 mb-2">
                    <div>
                      <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Team</div>
                      <div className="text-[13px] text-slate-800 font-medium">T{i + 1}</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">PDI</div>
                      <div className="text-[13px] text-slate-800 font-medium tabular-nums">
                        {r.pdi_score.toFixed(1)}
                      </div>
                    </div>
                    {r.hotspot_prob !== undefined && (
                        <div>
                            <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Prediction</div>
                            <div className="text-[13px] text-emerald-600 font-medium tabular-nums">
                                {r.hotspot_prob}%
                            </div>
                        </div>
                    )}
                    <div>
                      <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Reduction</div>
                      <div className="text-[13px] text-emerald-600 font-medium tabular-nums">
                        {(r.expected_reduction_pct * 100).toFixed(0)}%
                      </div>
                    </div>
                    <div className="col-span-2">
                      <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Station</div>
                      <div className="text-[13px] text-slate-800 font-medium truncate">{r.police_station}</div>
                    </div>
                  </div>
                </Popup>
              </Marker>
            ))}
          </MapContainer>
        </div>
      </div>
    );
  };

  return (
    <div className="p-4 md:p-7">
      <div className="px-4 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 border-b border-black/10 flex flex-col md:flex-row md:items-end justify-between gap-4 md:gap-5 bg-white/40 backdrop-blur-md">
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase text-emerald-600 mb-2">Resource Allocation</div>
          <h1 className="text-[21px] md:text-[26px] font-bold text-slate-800 tracking-tight leading-tight">Deployment Schedule</h1>
          <p className="text-[13px] md:text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
            Greedy optimizer · maximum PDI reduction per available team · filter
            by police station
          </p>
          {productionModel && (
              <div className="inline-block bg-black/5 border border-black/10 px-2 py-1 rounded-md text-[11px] mt-2 text-slate-600">
                  <strong className="text-slate-800">Production Model: {productionModel.model}</strong> | Selected Automatically: {productionModel.selection_reason}
              </div>
          )}
        </div>
        <div className="flex gap-3 items-center shrink-0 flex-wrap">
          <button className="inline-flex items-center justify-center gap-2 px-4 py-2 text-[13px] font-semibold rounded-lg bg-transparent border border-black/10 text-slate-600 hover:bg-black/5 hover:text-slate-800 transition-all cursor-pointer" onClick={exportCSV}>
            <Download size={13} />
            Export
          </button>
        </div>
      </div>

      <div className="bg-white/60 backdrop-blur-md border-b border-black/10 px-4 md:px-6 py-4 flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-5">
        <div className="flex flex-wrap items-center gap-3 bg-black/[0.03] p-1.5 rounded-xl border border-black/10">
          <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500 pl-2">Police station</span>
          <select
            className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[140px]"
            value={stationFilter}
            onChange={(e) => setStationFilter(e.target.value)}
          >
            <option value="all">All stations</option>
            {stations.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500 pl-2 sm:border-l border-black/5 sm:ml-1 sm:pl-3">Day</span>
          <select
            className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[140px]"
            value={dayFilter}
            onChange={(e) => setDayFilter(e.target.value)}
          >
            <option value="all">All days</option>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500 pl-2 sm:border-l border-black/5 sm:ml-1 sm:pl-3">Shift</span>
          <select
            className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[140px]"
            value={shiftFilter}
            onChange={(e) => setShiftFilter(e.target.value)}
          >
            <option value="all">Both shifts</option>
            <option value="Morning">Morning (06–12h)</option>
            <option value="Evening">Evening (16–22h)</option>
          </select>
        </div>

        <div className="lg:ml-auto flex gap-4 sm:gap-6 flex-wrap">
          <div className="text-center">
            <div className="text-[20px] font-bold text-slate-800 tabular-nums leading-tight">
              {filteredSched.length}
            </div>
            <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
              Slots
            </div>
          </div>
          <div className="text-center">
            <div className="text-[20px] font-bold text-slate-800 tabular-nums leading-tight">
              {uniqueJunctions.length}
            </div>
            <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
              Junctions
            </div>
          </div>
          <div className="text-center">
            <div className="text-[20px] font-bold text-amber-600 tabular-nums leading-tight">
              {avgPDI}
            </div>
            <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
              Avg PDI
            </div>
          </div>
          <div className="text-center">
            <div className="text-[20px] font-bold text-emerald-600 tabular-nums leading-tight">
              {avgRed}
            </div>
            <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500">
              Avg reduction
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden mb-10 mt-6">
        <div className="px-4 md:px-6 py-4 border-b border-black/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-black/[0.01]">
          <div className="flex gap-1.5 p-1.5 bg-black/[0.03] rounded-xl border border-black/5 overflow-x-auto">
            <button
              className={`px-3 py-1.5 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${activeTab === "calendar" ? "bg-white text-emerald-600 shadow-[0_2px_8px_rgba(0,0,0,0.04)]" : "text-slate-500 hover:text-slate-800 hover:bg-black/5"}`}
              onClick={() => setActiveTab("calendar")}
            >
              Weekly calendar
            </button>
            <button
              className={`px-3 py-1.5 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${activeTab === "table" ? "bg-white text-emerald-600 shadow-[0_2px_8px_rgba(0,0,0,0.04)]" : "text-slate-500 hover:text-slate-800 hover:bg-black/5"}`}
              onClick={() => setActiveTab("table")}
            >
              Table view
            </button>
            <button
              className={`px-3 py-1.5 text-[13px] font-semibold rounded-lg transition-all cursor-pointer whitespace-nowrap ${activeTab === "map" ? "bg-white text-emerald-600 shadow-[0_2px_8px_rgba(0,0,0,0.04)]" : "text-slate-500 hover:text-slate-800 hover:bg-black/5"}`}
              onClick={() => setActiveTab("map")}
            >
              Map view
            </button>
          </div>
          <div className="text-[12px] text-slate-500">
            {stationFilter !== "all" ? stationFilter : "All stations"} ·{" "}
            {dayFilter !== "all" ? dayFilter : "all days"} ·{" "}
            {shiftFilter !== "all" ? shiftFilter : "both shifts"}
          </div>
        </div>
        {activeTab === "calendar" && renderCalendar()}
        {activeTab === "table" && renderTable()}
        {activeTab === "map" && renderMap()}
      </div>
    </div>
  );
};

export default Schedule;