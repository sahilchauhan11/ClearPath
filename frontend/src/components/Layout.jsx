import React, { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import axios from "axios";
import API_BASE from "../api";
import {
  LayoutDashboard,
  Map as MapIcon,
  CalendarDays,
  Activity,
  Network,
  Menu,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Overview", Icon: LayoutDashboard },
  { to: "/map", label: "Hotspot Map", Icon: MapIcon },
  { to: "/schedule", label: "Deployment Schedule", Icon: CalendarDays },
  { to: "/analytics", label: "Analytics", Icon: Activity },
  { to: "/model", label: "ML Model", Icon: Network },
];

const Layout = () => {
  const [summary, setSummary] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    // Fetch summary data for the top rail
    axios
      .get(`${API_BASE}/api/summary`)
      .then((res) => setSummary(res.data))
      .catch((err) => console.error("Error fetching summary:", err));
  }, []);

  // Close mobile menu on route change (NavLink click)
  const closeMenu = () => setMenuOpen(false);

  const navLinkClass = ({ isActive }) =>
    `group flex items-center gap-2 px-4 py-2.5 md:py-0 text-[13px] font-medium text-slate-600 no-underline border-b-2 md:border-b-2 border-transparent transition-all tracking-[0.01em] hover:text-slate-800 hover:bg-black/5 whitespace-nowrap ${
      isActive ? "text-emerald-600 border-emerald-600" : ""
    }`;

  const iconClass = ({ isActive }) =>
    `transition-all shrink-0 ${
      isActive
        ? "opacity-100 text-emerald-600"
        : "opacity-70 group-hover:opacity-100 group-hover:text-emerald-600"
    }`;

  return (
    <>
      <nav
        className="bg-white/85 backdrop-blur-md border-b border-black/10 shadow-[0_1px_10px_rgba(0,0,0,0.02)] relative z-50"
        role="navigation"
        aria-label="Main navigation"
      >
        <div className="flex items-center py-3 md:py-4 px-3 md:px-2 gap-1">
          <NavLink
            to="/"
            className="flex flex-col items-start gap-0 no-underline mr-2 md:mr-8 min-w-0"
            aria-label="ClearPath – AI-Powered Smart Traffic Violation Analytics & Enforcement Planning System — home"
            onClick={closeMenu}
          >
            <span className="flex items-baseline gap-2 min-w-0">
              {/* Full title on large screens, short wordmark below lg */}
              <span className="hidden lg:inline font-serif text-[20px] font-semibold text-slate-800 tracking-[0.02em] truncate">
                ClearPath – AI-Powered Smart Traffic Violation Analytics &
                Enforcement Planning System
              </span>
              <span className="lg:hidden font-serif text-[18px] sm:text-[20px] font-semibold text-slate-800 tracking-[0.02em]">
                ClearPath
              </span>
              <span
                className="w-1.5 h-1.5 rounded-full bg-emerald-600 shadow-[0_0_10px_#059669] mb-[2px] shrink-0"
                aria-hidden="true"
              ></span>
            </span>
            <span className="hidden sm:block text-[9px] text-slate-600 tracking-[0.04em] -mt-[2px] uppercase">
              Before the city jams
            </span>
          </NavLink>

          {/* Desktop / tablet nav links */}
          <div className="hidden md:flex items-stretch h-full flex-1 gap-1 overflow-x-auto scrollbar-none">
            {NAV_ITEMS.map(({ to, label, Icon }) => (
              <NavLink key={to} to={to} className={navLinkClass}>
                {({ isActive }) => (
                  <>
                    <Icon size={14} className={iconClass({ isActive })} />
                    {label}
                  </>
                )}
              </NavLink>
            ))}
          </div>

          {/* Desktop badges */}
          {summary && (
            <div className="hidden md:flex ml-auto items-center gap-2 lg:gap-3 shrink-0">
              <span className="text-[11px] font-semibold text-emerald-600 px-2.5 lg:px-3 py-1 border border-emerald-600/20 bg-emerald-600/5 rounded-full tabular-nums whitespace-nowrap">
                {summary.total_violations.toLocaleString()} violations
              </span>
              <span className="text-[11px] font-semibold text-emerald-600 px-2.5 lg:px-3 py-1 border border-emerald-600/20 bg-emerald-600/5 rounded-full tabular-nums whitespace-nowrap">
                Nov 2023 – Apr 2024
              </span>
            </div>
          )}

          {/* Mobile hamburger toggle */}
          <button
            type="button"
            className="md:hidden ml-auto p-2 -mr-1 rounded-lg text-slate-600 hover:bg-black/5 transition-colors"
            aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {/* Mobile dropdown menu */}
        {menuOpen && (
          <div className="md:hidden border-t border-black/10 bg-white/95 backdrop-blur-md px-2 pb-3 pt-1">
            <div className="flex flex-col">
              {NAV_ITEMS.map(({ to, label, Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={navLinkClass}
                  onClick={closeMenu}
                >
                  {({ isActive }) => (
                    <>
                      <Icon size={14} className={iconClass({ isActive })} />
                      {label}
                    </>
                  )}
                </NavLink>
              ))}
            </div>

            {summary && (
              <div className="flex flex-wrap gap-2 mt-3 px-4">
                <span className="text-[11px] font-semibold text-emerald-600 px-3 py-1 border border-emerald-600/20 bg-emerald-600/5 rounded-full tabular-nums">
                  {summary.total_violations.toLocaleString()} violations
                </span>
                <span className="text-[11px] font-semibold text-emerald-600 px-3 py-1 border border-emerald-600/20 bg-emerald-600/5 rounded-full tabular-nums">
                  Nov 2023 – Apr 2024
                </span>
              </div>
            )}
          </div>
        )}
      </nav>

      <div className="">
        <Outlet />
      </div>
    </>
  );
};

export default Layout;