import React, { useEffect, useState, useMemo } from "react";
import axios from "axios";
import API_BASE from "../api";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import { Bar } from "react-chartjs-2";
import "leaflet/dist/leaflet.css";

const TIER_C = {
  Critical: "#EF4444",
  High: "#F59E0B",
  Medium: "#10B981",
  Low: "rgba(255,255,255,0.2)",
};
const tierBadge = (t) => {
  const isCritical = t === 'Critical';
  const isHigh = t === 'High';
  const isMedium = t === 'Medium';
  const colors = isCritical ? 'bg-red-600/10 text-red-600 border-red-600/20' :
                 isHigh ? 'bg-amber-600/10 text-amber-600 border-amber-600/20' :
                 isMedium ? 'bg-emerald-600/10 text-emerald-600 border-emerald-600/20' :
                 'bg-black/5 text-slate-600 border-black/10';
  
  return <span className={`inline-flex items-center justify-center text-[10px] font-bold tracking-[0.08em] uppercase px-2 py-1 rounded border ${colors}`}>{t}</span>;
};
const fmtNum = (n) => {
  if (n >= 1e6) return (n / 1e6).toFixed(1) + "M";
  if (n >= 1e3) return Number(n).toLocaleString();
  return String(n);
};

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

/**
 * Generates a styled map pin (Leaflet divIcon) for a junction.
 * The size of the pin scales dynamically with the PDI score, and the color matches the tier.
 * @param {string} tier - The PDI tier (Critical, High, Medium, Low).
 * @param {number} rank - The overall city rank of the junction.
 * @param {number} score - The raw PDI score (used to calculate radius).
 */
const createIcon = (tier, rank, score) => {
  const col = TIER_C[tier] || "rgba(255,255,255,0.2)";
  const r = Math.max(8, Math.min(20, score / 6));
  return L.divIcon({
    className: "",
    html: `<div style="
      width:${r * 2}px;height:${r * 2}px;border-radius:50%;
      background:${col};opacity:0.88;
      border:2px solid rgba(255,255,255,0.1);
      box-shadow:0 2px 6px rgba(0,0,0,0.20);
      display:flex;align-items:center;justify-content:center;
      font-size:9px;font-weight:700;color:#fff;
      cursor:pointer;font-family:'Inter',sans-serif;
    ">${rank}</div>`,
    iconSize: [r * 2, r * 2],
    iconAnchor: [r, r],
  });
};

/**
 * A helper component to automatically pan and zoom the map when a junction is selected.
 * Uses the `useMap` hook from react-leaflet to access the underlying Leaflet map instance.
 */
const MapController = ({ selectedJxn }) => {
  const map = useMap();
  useEffect(() => {
    if (selectedJxn) {
      map.setView(
        [
          selectedJxn.geometry.coordinates[1],
          selectedJxn.geometry.coordinates[0],
        ],
        15,
        { animate: true },
      );
    }
  }, [selectedJxn, map]);
  return null;
};

/**
 * Main MapView Component
 * Renders an interactive map of hotspots, colored by PDI tier, with an inspector panel.
 */
const MapView = () => {
  // Application State
  const [geoData, setGeoData] = useState(null);
  const [tierFilter, setTierFilter] = useState("all");
  const [stationFilter, setStationFilter] = useState("all");
  const [selectedJxn, setSelectedJxn] = useState(null);
  const [hourlyData, setHourlyData] = useState([]);
  const [productionModel, setProductionModel] = useState(null);

  /**
   * Fetch the main GeoJSON features on initial load.
   */
  useEffect(() => {
    axios
      .get(`${API_BASE}/api/junctions`)
      .then((res) => setGeoData(res.data))
      .catch((err) => console.error(err));
      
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
   * Derives a unique, sorted list of police stations for the filter dropdown.
   */
  const stations = useMemo(() => {
    if (!geoData) return [];
    return [
      ...new Set(geoData.features.map((f) => f.properties.police_station)),
    ].sort();
  }, [geoData]);

  /**
   * Filters the map markers based on the currently selected tier and station.
   */
  const filteredFeatures = useMemo(() => {
    if (!geoData) return [];
    return geoData.features.filter(
      (f) =>
        (tierFilter === "all" || f.properties.pdi_tier === tierFilter) &&
        (stationFilter === "all" ||
          f.properties.police_station === stationFilter),
    );
  }, [geoData, tierFilter, stationFilter]);

  /**
   * Counts how many junctions are in each tier (for the summary card) from the filtered set.
   */
  const counts = useMemo(() => {
    const c = { Critical: 0, High: 0, Medium: 0, Low: 0 };
    filteredFeatures.forEach(
      (f) => (c[f.properties.pdi_tier] = (c[f.properties.pdi_tier] || 0) + 1),
    );
    return c;
  }, [filteredFeatures]);

  /**
   * Handles user click on a map marker.
   * Loads the specific hourly breakdown for that junction to display in the inspector chart.
   */
  const handleSelect = async (f) => {
    setSelectedJxn(f);
    try {
      const res = await axios.get(
        `${API_BASE}/api/junction-hourly/${f.properties.btp_code}`,
      );
      setHourlyData(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const chartData = {
    labels: hourlyData.map((d) => `${d.hour}h`),
    datasets: [
      {
        data: hourlyData.map((d) => d.count),
        borderRadius: 2,
        backgroundColor: hourlyData.map((d) =>
          d.hour <= 6
            ? "rgba(184,50,50,0.65)"
            : d.hour >= 17 && d.hour <= 20
              ? "rgba(200,135,42,0.6)"
              : "rgba(107,123,110,0.3)",
        ),
      },
    ],
  };

  return (
    <div className="p-4 md:p-7">
      <div className="px-4 md:px-8 pt-6 md:pt-8 pb-5 md:pb-6 border-b border-black/10 flex flex-col lg:flex-row lg:items-end justify-between gap-4 md:gap-5 bg-white/40 backdrop-blur-md">
        <div>
          <div className="text-[11px] font-bold tracking-widest uppercase text-emerald-600 mb-2">Spatial Intelligence</div>
          <h1 className="text-[22px] md:text-[26px] font-bold text-slate-800 tracking-tight leading-tight">Hotspot Map</h1>
          <p className="text-[13px] md:text-[13.5px] text-slate-600 mt-1.5 leading-relaxed">
            PDI-ranked junctions · bias-corrected · select a pin to view the
            enforcement brief
          </p>
          {productionModel && (
              <div className="inline-block bg-black/5 border border-black/10 px-2 py-1 rounded-md text-[11px] mt-2 text-slate-600">
                  <strong className="text-slate-800">Production Model: {productionModel.model}</strong> | Selected Automatically: {productionModel.selection_reason}
              </div>
          )}
        </div>
        <div className="flex gap-3 items-center shrink-0 flex-wrap">
          <div className="flex flex-wrap items-center gap-3 bg-black/[0.03] p-1.5 rounded-xl border border-black/10">
            <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500 pl-2">Tier</span>
            <select
              className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[120px] sm:min-w-[140px]"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
            >
              <option value="all">All tiers</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
            <span className="text-[11px] font-bold tracking-widest uppercase text-slate-500 pl-2">Station</span>
            <select
              className="appearance-none bg-white border border-black/10 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-800 shadow-[0_2px_5px_rgba(0,0,0,0.02)] outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 cursor-pointer min-w-[120px] sm:min-w-[140px]"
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
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_300px] lg:h-[calc(100vh-160px)] lg:min-h-[600px]">
        <div className="p-4 lg:pr-0">
          <div className="h-[380px] sm:h-[460px] lg:h-full rounded-2xl border border-black/10 overflow-hidden shadow-[0_8px_30px_rgba(0,0,0,0.04)] relative z-0">
            <MapContainer
              center={[12.972, 77.595]}
              zoom={12}
              zoomControl={false}
              className="h-full w-full"
            >
              <TileLayer
                attribution="&copy; OpenStreetMap contributors &copy; CARTO"
                url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
                maxZoom={19}
              />
              <MapController selectedJxn={selectedJxn} />
              {filteredFeatures.map((f, i) => {
                const p = f.properties;
                return (
                  <Marker
                    key={i}
                    position={[
                      f.geometry.coordinates[1],
                      f.geometry.coordinates[0],
                    ]}
                    icon={createIcon(p.pdi_tier, p.rank, p.pdi_score)}
                    eventHandlers={{ click: () => handleSelect(f) }}
                  >
                    <Popup className="rounded-xl overflow-hidden shadow-lg border-0">
                      <div className="font-serif text-[18px] text-slate-800 tracking-tight leading-tight mb-3 pr-4">{p.junction_short}</div>
                      <div className="grid grid-cols-2 gap-3 mb-4">
                        <div>
                          <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">PDI</div>
                          <div
                            className="text-[14px] font-semibold tabular-nums"
                            style={{ color: TIER_C[p.pdi_tier] }}
                          >
                            {p.pdi_score}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Tier</div>
                          <div className="text-[13px] text-slate-800 font-medium">{p.pdi_tier}</div>
                        </div>
                        {p.hotspot_prob !== undefined && (
                            <div>
                                <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Prediction</div>
                                <div className="text-[13px] text-emerald-600 font-medium tabular-nums">
                                    {p.hotspot_prob}%
                                </div>
                            </div>
                        )}
                        <div>
                          <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Violations</div>
                          <div className="text-[13px] text-slate-800 font-medium tabular-nums">
                            {fmtNum(p.total_violations)}
                          </div>
                        </div>
                        <div className="col-span-2">
                          <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">Station</div>
                          <div className="text-[13px] text-slate-800 font-medium truncate">
                            {p.police_station}
                          </div>
                        </div>
                      </div>
                      <a
                        className="flex items-center justify-center gap-2 w-full px-3 py-1.5 text-[12px] font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-500 transition-all no-underline"
                        href={`${API_BASE}/api/brief-pdf/${p.btp_code}`}
                      >
                        View enforcement brief
                      </a>
                    </Popup>
                  </Marker>
                );
              })}
            </MapContainer>
          </div>
        </div>

        <div className="p-4 lg:overflow-y-auto flex flex-col gap-4 hide-scrollbar">
          <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
            <div className="px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
              <span className="text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Tier legend</span>
            </div>
            <div className="p-4">
              {[
                {
                  tier: "Critical",
                  col: "#EF4444",
                  desc: "PDI ≥ 80 · immediate action",
                },
                {
                  tier: "High",
                  col: "#F59E0B",
                  desc: "PDI 60–80 · next patrol window",
                },
                {
                  tier: "Medium",
                  col: "#10B981",
                  desc: "PDI 30–60 · scheduled rotation",
                },
                {
                  tier: "Low",
                  col: "rgba(0,0,0,0.2)",
                  desc: "PDI < 30 · monitor only",
                },
              ].map((t) => (
                <div
                  key={t.tier}
                  className="flex items-center gap-3 py-2 border-b border-black/5 last:border-0"
                >
                  <svg width="10" height="10" viewBox="0 0 10 10" className="shrink-0">
                    <circle cx="5" cy="5" r="5" fill={t.col} />
                  </svg>
                  <div>
                    <div className="text-[12px] font-semibold text-slate-800">
                      {t.tier}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {t.desc}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
            <div className="px-6 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
              <span className="text-[13px] font-semibold tracking-[0.06em] uppercase text-slate-600">Showing</span>
            </div>
            <div className="p-5">
              <div className="text-[32px] font-bold text-slate-800 tabular-nums leading-none">
                {filteredFeatures.length || "—"}
              </div>
              <div className="text-[12px] text-slate-500 mt-1 mb-4">junctions on map</div>
              <div className="flex flex-col gap-2">
                {Object.entries(counts).map(([t, n]) => (
                  <div
                    key={t}
                    className="flex justify-between items-center text-[12px]"
                  >
                    <div className="flex items-center gap-2 text-slate-600">
                      <svg width="8" height="8" viewBox="0 0 8 8">
                        <circle cx="4" cy="4" r="4" fill={TIER_C[t] || "rgba(0,0,0,0.2)"} />
                      </svg>
                      {t}
                    </div>
                    <span className="font-semibold tabular-nums text-slate-800">
                      {n}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {selectedJxn && (
            <>
              <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
                <div className="px-5 py-[18px] pb-4 border-b border-black/10 flex items-center justify-between gap-3 bg-black/[0.01]">
                  <span className="text-[13px] font-semibold text-slate-800 pr-4 leading-snug">
                    {selectedJxn.properties.junction_short}
                  </span>
                  <button
                    className="shrink-0 p-1 rounded-md text-slate-400 hover:text-slate-800 hover:bg-black/5 transition-all"
                    onClick={() => setSelectedJxn(null)}
                  >
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <line x1="18" y1="6" x2="6" y2="18" />
                      <line x1="6" y1="6" x2="18" y2="18" />
                    </svg>
                  </button>
                </div>
                <div className="p-5">
                  <div className="grid grid-cols-2 gap-3 mb-4">
                    {[
                      [
                        "PDI Score",
                        <span
                          className="text-[20px] font-bold tabular-nums leading-none"
                          style={{ color: TIER_C[selectedJxn.properties.pdi_tier] }}
                        >
                          {selectedJxn.properties.pdi_score}
                        </span>,
                      ],
                      ["Tier", tierBadge(selectedJxn.properties.pdi_tier)],
                      [
                        "Violations",
                        <span className="text-[13px] font-medium text-slate-800 tabular-nums">{fmtNum(selectedJxn.properties.total_violations)}</span>,
                      ],
                      ["City rank", <span className="text-[13px] font-medium text-slate-800 tabular-nums">#{selectedJxn.properties.rank}</span>],
                      [
                        "Main road",
                        <span className="text-[13px] font-medium text-slate-800 tabular-nums">{selectedJxn.properties.main_road_rate}%</span>,
                      ],
                      [
                        "Peak hour",
                        <span className="text-[13px] font-medium text-slate-800 tabular-nums">{selectedJxn.properties.peak_hour_rate}%</span>,
                      ],
                    ].map(([l, v], i) => (
                      <div key={i}>
                        <div className="text-[10px] font-bold tracking-widest uppercase text-slate-500 mb-0.5">
                          {l}
                        </div>
                        <div>{v}</div>
                      </div>
                    ))}
                  </div>
                  <a
                    href={`${API_BASE}/api/brief-pdf/${selectedJxn.properties.btp_code}`}
                    className="flex items-center justify-center gap-2 w-full px-4 py-2 text-[13px] font-semibold rounded-lg bg-emerald-600 text-white shadow-[0_4px_10px_rgba(5,150,105,0.2)] hover:bg-[#22d3ee] transition-all no-underline"
                  >
                    Open enforcement brief
                  </a>
                </div>
              </div>

              {hourlyData.length > 0 && (
                <div className="bg-white/80 backdrop-blur-md border border-black/10 rounded-2xl shadow-[0_8px_30px_rgba(0,0,0,0.04)] overflow-hidden shrink-0">
                  <div className="px-5 py-4 border-b border-black/10 bg-black/[0.01]">
                    <span className="text-[12px] font-semibold tracking-wide uppercase text-slate-600">Violations by hour</span>
                  </div>
                  <div className="p-4">
                    <div className="w-full" style={{ height: "150px" }}>
                      <Bar
                        data={chartData}
                        options={{
                          responsive: true,
                          maintainAspectRatio: false,
                          plugins: { legend: { display: false } },
                          scales: { x: SCALE_X, y: SCALE_Y },
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default MapView;