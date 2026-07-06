/**
 * Central API base URL.
 * In production, set the VITE_API_BASE_URL env var to your backend URL.
 * e.g. https://clearpath-api.onrender.com
 *
 * In local development, falls back to http://localhost:5001
 */
const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:5001";

export default API_BASE;
