"use client";

import React, { useState, useRef, useCallback } from "react";
import {
  FileDown,
  Search,
  Upload,
  X,
  ImageIcon,
  AlertCircle,
  Loader2,
  MapPin,
  Clock,
  BarChart2,
  Eye,
  Activity,
  Users,
  Radio,
} from "lucide-react";

type PersonRecord = {
  tracking_id: number;
  status: string;
  latitude: number;
  longitude: number;
  altitude: number;
  confidence: number;
  best_image_url: string;
  thumbnail_url: string;
  last_seen_at: string;
  first_seen_at?: string;
  drone_id: string;
  detection_count: number;
  image_quality?: number;
};

type SearchMatch = {
  tracking_id: number;
  match_score: number;
  match_confidence: string;
  method: string;
  status: string;
  best_image_url: string | null;
  thumbnail_url: string | null;
  last_seen_at: string;
  latitude: number | null;
  longitude: number | null;
};

type Props = {
  persons: PersonRecord[];
};

function StatCard({
  label,
  value,
  color,
  icon: Icon,
}: {
  label: string;
  value: number | string;
  color: string;
  icon: React.ElementType;
}) {
  return (
    <div
      style={{
        background: "rgba(17,24,39,0.9)",
        border: "1px solid #1f2937",
        borderRadius: 14,
        padding: "18px 22px",
        display: "flex",
        alignItems: "center",
        gap: 16,
      }}
    >
      <div
        style={{
          width: 44,
          height: 44,
          borderRadius: 12,
          background: `${color}20`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        <Icon size={20} color={color} />
      </div>
      <div>
        <div
          style={{
            fontSize: 24,
            fontWeight: 800,
            color: color,
            lineHeight: 1,
          }}
        >
          {value}
        </div>
        <div
          style={{
            fontSize: 10,
            color: "#6b7280",
            letterSpacing: "0.08em",
            marginTop: 4,
          }}
        >
          {label}
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage({ persons }: Props) {
  const [sortBy, setSortBy] = useState<"last_seen_at" | "confidence" | "detection_count">("last_seen_at");
  const [sortDir, setSortDir] = useState<"desc" | "asc">("desc");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [searchText, setSearchText] = useState("");
  const [exporting, setExporting] = useState(false);

  // Image search state
  const [dragOver, setDragOver] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchMatch[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Stats ────────────────────────────────────────────────────────────────
  const total = persons.length;
  const active = persons.filter((p) => p.status === "ACTIVE").length;
  const lastSeen = persons.filter((p) => p.status === "LAST_SEEN").length;
  const avgConf =
    persons.length > 0
      ? Math.round(
          (persons.reduce((s, p) => s + (p.confidence || 0), 0) / persons.length) * 100
        )
      : 0;

  // ── Sorted / filtered table data ─────────────────────────────────────────
  const tableData = [...persons]
    .filter((p) => {
      const matchStatus = statusFilter === "ALL" || p.status === statusFilter;
      const matchText =
        searchText === "" ||
        String(p.tracking_id).includes(searchText) ||
        p.drone_id?.toLowerCase().includes(searchText.toLowerCase());
      return matchStatus && matchText;
    })
    .sort((a, b) => {
      let av: any = a[sortBy];
      let bv: any = b[sortBy];
      if (sortBy === "last_seen_at") {
        av = new Date(av).getTime();
        bv = new Date(bv).getTime();
      }
      return sortDir === "desc" ? bv - av : av - bv;
    });

  const toggleSort = (col: typeof sortBy) => {
    if (sortBy === col) setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    else { setSortBy(col); setSortDir("desc"); }
  };

  // ── CSV Export ───────────────────────────────────────────────────────────
  const exportCSV = async () => {
    setExporting(true);
    try {
      const res = await fetch("http://localhost:8000/api/report/export");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `jeeva_report_${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  };

  // ── Image Search ─────────────────────────────────────────────────────────
  const handleFile = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) {
      setSearchError("Please upload a valid image file.");
      return;
    }
    setSelectedFile(file);
    setSearchError(null);
    setResults(null);
    setPreviewUrl(URL.createObjectURL(file));
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    },
    [handleFile]
  );

  const clearImage = () => {
    setPreviewUrl(null);
    setSelectedFile(null);
    setResults(null);
    setSearchError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const runSearch = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setSearchError(null);
    setResults(null);
    try {
      const fd = new FormData();
      fd.append("image", selectedFile);
      const res = await fetch("http://localhost:8000/api/search-by-image", {
        method: "POST",
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail);
      }
      const data = await res.json();
      setResults(data.matches || []);
    } catch (e: any) {
      setSearchError(e.message || "Search failed.");
    } finally {
      setLoading(false);
    }
  };

  const scoreColor = (s: number) =>
    s >= 0.7 ? "#22c55e" : s >= 0.4 ? "#f59e0b" : "#ef4444";

  return (
    <div
      style={{
        flex: 1,
        padding: 24,
        overflowY: "auto",
        display: "flex",
        flexDirection: "column",
        gap: 24,
      }}
    >
      {/* ── Stats Row ────────────────────────────────────────────────────── */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 16 }}>
        <StatCard label="TOTAL DETECTED" value={total} color="#60a5fa" icon={Users} />
        <StatCard label="CURRENTLY ACTIVE" value={active} color="#22c55e" icon={Activity} />
        <StatCard label="LAST SEEN" value={lastSeen} color="#f97316" icon={Radio} />
        <StatCard label="AVG CONFIDENCE" value={`${avgConf}%`} color="#a78bfa" icon={BarChart2} />
      </div>

      {/* ── Image Search Panel ───────────────────────────────────────────── */}
      <div
        style={{
          background: "rgba(17,24,39,0.9)",
          border: "1px solid #1f2937",
          borderRadius: 16,
          padding: 24,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginBottom: 16,
          }}
        >
          <Search size={16} color="#60a5fa" />
          <h3
            style={{
              fontSize: 13,
              fontWeight: 700,
              letterSpacing: "0.1em",
              color: "#9ca3af",
            }}
          >
            IMAGE-BASED PERSON SEARCH
          </h3>
        </div>

        <div style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
          {/* Upload zone */}
          <div
            style={{
              width: 220,
              flexShrink: 0,
              border: `2px dashed ${dragOver ? "#3b82f6" : "#374151"}`,
              borderRadius: 12,
              padding: 16,
              textAlign: "center",
              cursor: "pointer",
              transition: "all 0.2s",
              background: dragOver ? "rgba(59,130,246,0.05)" : "transparent",
            }}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onClick={() => !previewUrl && fileInputRef.current?.click()}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => e.target.files?.[0] && handleFile(e.target.files[0])}
              id="reports-image-upload-input"
            />
            {previewUrl ? (
              <div style={{ position: "relative", display: "inline-block" }}>
                <img
                  src={previewUrl}
                  alt="Query"
                  style={{ maxHeight: 150, maxWidth: 180, borderRadius: 8, objectFit: "contain" }}
                />
                <button
                  onClick={(e) => { e.stopPropagation(); clearImage(); }}
                  id="reports-clear-image-btn"
                  style={{
                    position: "absolute", top: -8, right: -8,
                    background: "#ef4444", border: "none", borderRadius: "50%",
                    width: 24, height: 24, cursor: "pointer", color: "white",
                    display: "flex", alignItems: "center", justifyContent: "center",
                  }}
                >
                  <X size={12} />
                </button>
              </div>
            ) : (
              <>
                <ImageIcon size={28} color="#4b5563" style={{ margin: "0 auto 8px" }} />
                <p style={{ fontSize: 11, color: "#6b7280" }}>Drop photo or click to browse</p>
              </>
            )}
          </div>

          {/* Actions + Results */}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", gap: 10, marginBottom: 12 }}>
              {!previewUrl ? (
                <button
                  onClick={() => fileInputRef.current?.click()}
                  id="reports-browse-btn"
                  style={{
                    padding: "9px 16px",
                    background: "rgba(59,130,246,0.1)",
                    border: "1px solid #3b82f6",
                    borderRadius: 8,
                    color: "#93c5fd",
                    fontWeight: 600,
                    fontSize: 12,
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                  }}
                >
                  <Upload size={13} /> BROWSE IMAGE
                </button>
              ) : (
                <button
                  onClick={runSearch}
                  disabled={loading}
                  id="reports-run-search-btn"
                  style={{
                    padding: "9px 16px",
                    background: loading
                      ? "rgba(59,130,246,0.2)"
                      : "linear-gradient(135deg,#2563eb,#7c3aed)",
                    border: "none",
                    borderRadius: 8,
                    color: "white",
                    fontWeight: 700,
                    fontSize: 12,
                    cursor: loading ? "not-allowed" : "pointer",
                    display: "flex",
                    alignItems: "center",
                    gap: 6,
                    boxShadow: loading ? "none" : "0 4px 16px rgba(37,99,235,0.35)",
                  }}
                >
                  {loading ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  {loading ? "SEARCHING…" : "FIND PERSON"}
                </button>
              )}
            </div>

            {searchError && (
              <div style={{ fontSize: 12, color: "#fca5a5", display: "flex", alignItems: "center", gap: 6, marginBottom: 8 }}>
                <AlertCircle size={13} /> {searchError}
              </div>
            )}

            {results !== null && (
              results.length === 0 ? (
                <p style={{ fontSize: 13, color: "#6b7280" }}>No matches found in the database.</p>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: 200, overflowY: "auto" }}>
                  {results.slice(0, 10).map((m) => (
                    <div
                      key={m.tracking_id}
                      style={{
                        display: "flex", alignItems: "center", gap: 12,
                        padding: "10px 14px",
                        background: "rgba(0,0,0,0.4)",
                        border: `1px solid ${scoreColor(m.match_score)}40`,
                        borderRadius: 10,
                      }}
                    >
                      {m.thumbnail_url ? (
                        <img
                          src={`http://localhost:8000/images/${m.thumbnail_url}`}
                          style={{ width: 36, height: 36, objectFit: "cover", borderRadius: 6, flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{ width: 36, height: 36, background: "#1f2937", borderRadius: 6, flexShrink: 0 }} />
                      )}
                      <div style={{ flex: 1 }}>
                        <span style={{ fontSize: 13, fontWeight: 700, color: "#f9fafb" }}>PERSON #{m.tracking_id}</span>
                        <span style={{
                          marginLeft: 8, fontSize: 10, fontWeight: 600,
                          padding: "1px 6px", borderRadius: 10,
                          background: m.status === "ACTIVE" ? "rgba(34,197,94,0.15)" : "rgba(249,115,22,0.15)",
                          color: m.status === "ACTIVE" ? "#22c55e" : "#f97316",
                        }}>
                          {m.status?.replace("_", " ")}
                        </span>
                        {m.latitude && (
                          <div style={{ fontSize: 11, color: "#6b7280", marginTop: 2 }}>
                            <MapPin size={9} style={{ display: "inline", marginRight: 3 }} />
                            {m.latitude.toFixed(4)}, {m.longitude?.toFixed(4)}
                          </div>
                        )}
                      </div>
                      <div style={{ fontSize: 18, fontWeight: 800, color: scoreColor(m.match_score) }}>
                        {Math.round(m.match_score * 100)}%
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* ── Detection Timeline Table ─────────────────────────────────────── */}
      <div
        style={{
          background: "rgba(17,24,39,0.9)",
          border: "1px solid #1f2937",
          borderRadius: 16,
          overflow: "hidden",
        }}
      >
        {/* Table header */}
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #1f2937",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            flexWrap: "wrap",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <BarChart2 size={16} color="#60a5fa" />
            <h3 style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.1em", color: "#9ca3af" }}>
              DETECTION TIMELINE
            </h3>
            <span style={{ fontSize: 12, color: "#4b5563" }}>({tableData.length} records)</span>
          </div>

          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {/* Text search */}
            <div style={{ position: "relative" }}>
              <Search size={12} style={{ position: "absolute", left: 8, top: "50%", transform: "translateY(-50%)", color: "#4b5563" }} />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Filter…"
                id="reports-table-search"
                style={{
                  padding: "7px 10px 7px 26px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid #374151",
                  borderRadius: 8,
                  color: "#e5e7eb",
                  fontSize: 12,
                  outline: "none",
                  width: 160,
                }}
              />
            </div>

            {/* Status filter */}
            {["ALL", "ACTIVE", "LAST_SEEN"].map((s) => (
              <button
                key={s}
                onClick={() => setStatusFilter(s)}
                id={`reports-filter-${s.toLowerCase()}-btn`}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid",
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  cursor: "pointer",
                  transition: "all 0.15s",
                  borderColor: statusFilter === s ? (s === "ACTIVE" ? "#22c55e" : s === "LAST_SEEN" ? "#f97316" : "#3b82f6") : "#374151",
                  background: statusFilter === s ? (s === "ACTIVE" ? "rgba(34,197,94,0.15)" : s === "LAST_SEEN" ? "rgba(249,115,22,0.15)" : "rgba(59,130,246,0.15)") : "transparent",
                  color: statusFilter === s ? (s === "ACTIVE" ? "#22c55e" : s === "LAST_SEEN" ? "#f97316" : "#60a5fa") : "#6b7280",
                }}
              >
                {s.replace("_", " ")}
              </button>
            ))}

            {/* Export */}
            <button
              onClick={exportCSV}
              disabled={exporting}
              id="export-csv-btn"
              style={{
                padding: "7px 14px",
                background: "linear-gradient(135deg,#065f46,#064e3b)",
                border: "1px solid #059669",
                borderRadius: 8,
                color: "#6ee7b7",
                fontWeight: 700,
                fontSize: 11,
                cursor: exporting ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                gap: 6,
                letterSpacing: "0.06em",
              }}
            >
              {exporting ? <Loader2 size={12} className="animate-spin" /> : <FileDown size={12} />}
              EXPORT CSV
            </button>
          </div>
        </div>

        {/* Table */}
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr style={{ background: "rgba(0,0,0,0.4)", borderBottom: "1px solid #1f2937" }}>
                {[
                  { label: "PERSON", key: null },
                  { label: "STATUS", key: null },
                  { label: "LAST SEEN ↕", key: "last_seen_at" as const },
                  { label: "COORDINATES", key: null },
                  { label: "CONFIDENCE ↕", key: "confidence" as const },
                  { label: "OBSERVATIONS ↕", key: "detection_count" as const },
                  { label: "DRONE", key: null },
                ].map(({ label, key }) => (
                  <th
                    key={label}
                    onClick={() => key && toggleSort(key)}
                    style={{
                      padding: "12px 16px",
                      textAlign: "left",
                      color: key && sortBy === key ? "#60a5fa" : "#6b7280",
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      fontSize: 10,
                      cursor: key ? "pointer" : "default",
                      userSelect: "none",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {label} {key && sortBy === key && (sortDir === "desc" ? "▼" : "▲")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableData.map((p, i) => (
                <tr
                  key={p.tracking_id}
                  style={{
                    borderBottom: "1px solid #111827",
                    background: i % 2 === 0 ? "transparent" : "rgba(0,0,0,0.2)",
                    transition: "background 0.1s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.background = "rgba(59,130,246,0.05)")}
                  onMouseLeave={(e) => (e.currentTarget.style.background = i % 2 === 0 ? "transparent" : "rgba(0,0,0,0.2)")}
                >
                  {/* Person */}
                  <td style={{ padding: "12px 16px" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      {p.thumbnail_url ? (
                        <img
                          src={`http://localhost:8000/images/${p.thumbnail_url}`}
                          style={{ width: 32, height: 32, objectFit: "cover", borderRadius: 6, flexShrink: 0 }}
                        />
                      ) : (
                        <div style={{ width: 32, height: 32, background: "#1f2937", borderRadius: 6, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          <Eye size={12} color="#4b5563" />
                        </div>
                      )}
                      <span style={{ fontWeight: 700, color: "#f9fafb" }}>#{p.tracking_id}</span>
                    </div>
                  </td>

                  {/* Status */}
                  <td style={{ padding: "12px 16px" }}>
                    <span style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.06em",
                      padding: "3px 8px",
                      borderRadius: 20,
                      background: p.status === "ACTIVE" ? "rgba(34,197,94,0.15)" : "rgba(249,115,22,0.15)",
                      color: p.status === "ACTIVE" ? "#22c55e" : "#f97316",
                    }}>
                      {p.status.replace("_", " ")}
                    </span>
                  </td>

                  {/* Last seen */}
                  <td style={{ padding: "12px 16px", color: "#9ca3af", whiteSpace: "nowrap" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                      <Clock size={11} color="#4b5563" />
                      {new Date(p.last_seen_at).toLocaleString()}
                    </div>
                  </td>

                  {/* Coordinates */}
                  <td style={{ padding: "12px 16px", color: "#9ca3af" }}>
                    {p.latitude != null ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 4, fontFamily: "monospace", fontSize: 11 }}>
                        <MapPin size={11} color="#4b5563" />
                        {p.latitude.toFixed(4)}, {p.longitude.toFixed(4)}
                      </div>
                    ) : "—"}
                  </td>

                  {/* Confidence */}
                  <td style={{ padding: "12px 16px" }}>
                    {p.confidence != null ? (
                      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <div style={{
                          width: 60, height: 4, background: "#1f2937", borderRadius: 2, overflow: "hidden",
                        }}>
                          <div style={{
                            height: "100%",
                            width: `${p.confidence * 100}%`,
                            background: p.confidence >= 0.8 ? "#22c55e" : p.confidence >= 0.6 ? "#f59e0b" : "#ef4444",
                            borderRadius: 2,
                          }} />
                        </div>
                        <span style={{ color: "#9ca3af", fontFamily: "monospace" }}>
                          {Math.round(p.confidence * 100)}%
                        </span>
                      </div>
                    ) : "—"}
                  </td>

                  {/* Observations */}
                  <td style={{ padding: "12px 16px", color: "#9ca3af", textAlign: "center" }}>
                    {p.detection_count}
                  </td>

                  {/* Drone */}
                  <td style={{ padding: "12px 16px", color: "#6b7280", fontSize: 11, fontFamily: "monospace" }}>
                    {p.drone_id}
                  </td>
                </tr>
              ))}

              {tableData.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ padding: 40, textAlign: "center", color: "#4b5563", fontSize: 13 }}>
                    No records match your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
