"use client";

import React, { useState, useRef, useCallback } from "react";
import {
  Search,
  Upload,
  X,
  MapPin,
  Clock,
  Activity,
  CheckCircle,
  AlertCircle,
  Loader2,
  ImageIcon,
  Eye,
  Navigation,
} from "lucide-react";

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
  altitude: number | null;
  drone_id: string;
  detection_count: number;
  confidence: number | null;
};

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
  drone_id: string;
  detection_count: number;
};

type Props = {
  persons: PersonRecord[];
};

export default function PersonSearchPage({ persons }: Props) {
  const [dragOver, setDragOver] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchMatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("ALL");
  const [textQuery, setTextQuery] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── File handling ───────────────────────────────────────────────────────────
  const handleFile = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) {
      setError("Please upload a valid image file (JPG, PNG, WEBP …).");
      return;
    }
    setSelectedFile(file);
    setError(null);
    setResults(null);
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
  }, []);

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
    },
    [handleFile]
  );

  const onInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) handleFile(e.target.files[0]);
  };

  const clearImage = () => {
    setPreviewUrl(null);
    setSelectedFile(null);
    setResults(null);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // ── Search ──────────────────────────────────────────────────────────────────
  const runSearch = async () => {
    if (!selectedFile) return;
    setLoading(true);
    setError(null);
    setResults(null);

    try {
      const formData = new FormData();
      formData.append("image", selectedFile);

      const res = await fetch("http://localhost:8000/api/search-by-image", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(err.detail || "Search failed.");
      }

      const data = await res.json();
      setResults(data.matches || []);
    } catch (e: any) {
      setError(e.message || "An error occurred during search.");
    } finally {
      setLoading(false);
    }
  };

  // ── Filtered person list ────────────────────────────────────────────────────
  const filteredPersons = persons.filter((p) => {
    const matchesFilter = filter === "ALL" || p.status === filter;
    const matchesText =
      textQuery === "" ||
      String(p.tracking_id).includes(textQuery) ||
      p.drone_id?.toLowerCase().includes(textQuery.toLowerCase()) ||
      p.status?.toLowerCase().includes(textQuery.toLowerCase());
    return matchesFilter && matchesText;
  });

  const getScoreColor = (score: number) => {
    if (score >= 0.7) return "#22c55e"; // green
    if (score >= 0.4) return "#f59e0b"; // amber
    return "#ef4444"; // red
  };

  const getScoreLabel = (score: number) => {
    if (score >= 0.7) return "High Match";
    if (score >= 0.4) return "Possible Match";
    return "Low Match";
  };

  return (
    <div className="flex-1 p-6 flex gap-6 overflow-hidden" style={{ minHeight: 0 }}>
      {/* ── LEFT: Upload + Results ─────────────────────────────────────────── */}
      <div className="w-1/2 flex flex-col gap-5 overflow-y-auto">
        {/* Upload zone */}
        <div
          style={{
            background: "rgba(17,24,39,0.9)",
            border: `2px dashed ${dragOver ? "#3b82f6" : "#374151"}`,
            borderRadius: 16,
            padding: 32,
            textAlign: "center",
            cursor: "pointer",
            transition: "all 0.2s",
            position: "relative",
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
            onChange={onInputChange}
            id="image-upload-input"
          />

          {previewUrl ? (
            <div style={{ position: "relative", display: "inline-block" }}>
              <img
                src={previewUrl}
                alt="Query"
                style={{
                  maxHeight: 220,
                  maxWidth: "100%",
                  borderRadius: 12,
                  objectFit: "contain",
                  border: "1px solid #374151",
                }}
              />
              <button
                onClick={(e) => { e.stopPropagation(); clearImage(); }}
                style={{
                  position: "absolute",
                  top: -10,
                  right: -10,
                  background: "#ef4444",
                  border: "none",
                  borderRadius: "50%",
                  width: 28,
                  height: 28,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  color: "white",
                }}
                id="clear-image-btn"
              >
                <X size={14} />
              </button>
            </div>
          ) : (
            <div style={{ color: "#6b7280" }}>
              <div style={{
                width: 72, height: 72,
                margin: "0 auto 16px",
                background: "rgba(59,130,246,0.1)",
                borderRadius: "50%",
                display: "flex", alignItems: "center", justifyContent: "center",
              }}>
                <ImageIcon size={32} color="#3b82f6" />
              </div>
              <p style={{ color: "#e5e7eb", fontWeight: 600, fontSize: 15, marginBottom: 6 }}>
                Drop a photo here to search
              </p>
              <p style={{ fontSize: 12, color: "#6b7280" }}>
                JPG, PNG, WEBP supported · Drag & drop or click to browse
              </p>
            </div>
          )}
        </div>

        {/* Action row */}
        <div style={{ display: "flex", gap: 12 }}>
          {!previewUrl ? (
            <button
              onClick={() => fileInputRef.current?.click()}
              id="browse-image-btn"
              style={{
                flex: 1,
                padding: "12px 20px",
                background: "rgba(59,130,246,0.15)",
                border: "1px solid #3b82f6",
                borderRadius: 10,
                color: "#93c5fd",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                letterSpacing: "0.05em",
              }}
            >
              <Upload size={15} /> BROWSE IMAGE
            </button>
          ) : (
            <button
              onClick={runSearch}
              disabled={loading}
              id="run-search-btn"
              style={{
                flex: 1,
                padding: "12px 20px",
                background: loading ? "rgba(59,130,246,0.3)" : "linear-gradient(135deg,#2563eb,#7c3aed)",
                border: "none",
                borderRadius: 10,
                color: "white",
                fontWeight: 700,
                fontSize: 13,
                cursor: loading ? "not-allowed" : "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 8,
                letterSpacing: "0.05em",
                boxShadow: loading ? "none" : "0 4px 24px rgba(37,99,235,0.4)",
                transition: "all 0.2s",
              }}
            >
              {loading ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />}
              {loading ? "SCANNING DATABASE…" : "FIND THIS PERSON"}
            </button>
          )}
        </div>

        {/* Error */}
        {error && (
          <div style={{
            padding: "12px 16px",
            background: "rgba(239,68,68,0.1)",
            border: "1px solid rgba(239,68,68,0.3)",
            borderRadius: 10,
            color: "#fca5a5",
            fontSize: 13,
            display: "flex",
            alignItems: "center",
            gap: 8,
          }}>
            <AlertCircle size={15} /> {error}
          </div>
        )}

        {/* Search Results */}
        {results !== null && (
          <div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
              <h3 style={{ color: "#e5e7eb", fontWeight: 700, fontSize: 13, letterSpacing: "0.1em" }}>
                SEARCH RESULTS
              </h3>
              <span style={{ fontSize: 12, color: "#6b7280" }}>
                {results.length} match{results.length !== 1 ? "es" : ""} found
              </span>
            </div>

            {results.length === 0 ? (
              <div style={{
                padding: 32,
                textAlign: "center",
                color: "#6b7280",
                background: "rgba(17,24,39,0.8)",
                borderRadius: 12,
                border: "1px solid #1f2937",
              }}>
                <Search size={32} style={{ margin: "0 auto 12px", opacity: 0.3 }} />
                <p style={{ fontSize: 14 }}>No matching persons found in the database.</p>
                <p style={{ fontSize: 12, marginTop: 4 }}>Try a clearer or closer photo.</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {results.map((match) => (
                  <div
                    key={match.tracking_id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 14,
                      padding: "14px 16px",
                      background: "rgba(17,24,39,0.95)",
                      border: `1px solid ${match.match_score >= 0.7 ? "rgba(34,197,94,0.4)" : match.match_score >= 0.4 ? "rgba(245,158,11,0.4)" : "#1f2937"}`,
                      borderRadius: 12,
                      position: "relative",
                      overflow: "hidden",
                    }}
                  >
                    {/* Score bar */}
                    <div style={{
                      position: "absolute", left: 0, top: 0, bottom: 0,
                      width: `${match.match_score * 100}%`,
                      background: `linear-gradient(90deg,${getScoreColor(match.match_score)}15,transparent)`,
                      pointerEvents: "none",
                    }} />

                    {/* Thumbnail */}
                    {match.thumbnail_url ? (
                      <img
                        src={`http://localhost:8000/images/${match.thumbnail_url}`}
                        style={{ width: 52, height: 52, objectFit: "cover", borderRadius: 8, flexShrink: 0, border: "1px solid #374151" }}
                      />
                    ) : (
                      <div style={{ width: 52, height: 52, background: "#1f2937", borderRadius: 8, flexShrink: 0 }} />
                    )}

                    {/* Info */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 4 }}>
                        <span style={{ fontWeight: 700, fontSize: 14, color: "#f9fafb" }}>
                          PERSON #{match.tracking_id}
                        </span>
                        <span style={{
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: "0.08em",
                          padding: "2px 7px",
                          borderRadius: 20,
                          background: match.status === "ACTIVE" ? "rgba(34,197,94,0.15)" : "rgba(249,115,22,0.15)",
                          color: match.status === "ACTIVE" ? "#22c55e" : "#f97316",
                        }}>
                          {match.status?.replace("_", " ")}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: "#9ca3af", display: "flex", gap: 12, flexWrap: "wrap" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
                          <Clock size={10} /> {match.last_seen_at ? new Date(match.last_seen_at).toLocaleString() : "—"}
                        </span>
                        {match.latitude && (
                          <span style={{ display: "flex", alignItems: "center", gap: 3 }}>
                            <MapPin size={10} /> {match.latitude.toFixed(4)}, {match.longitude?.toFixed(4)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Score badge */}
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      <div style={{
                        fontSize: 20,
                        fontWeight: 800,
                        color: getScoreColor(match.match_score),
                        lineHeight: 1,
                      }}>
                        {Math.round(match.match_score * 100)}%
                      </div>
                      <div style={{ fontSize: 10, color: "#6b7280", marginTop: 2 }}>
                        {getScoreLabel(match.match_score)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── RIGHT: Full Person Directory ───────────────────────────────────── */}
      <div className="w-1/2 flex flex-col gap-4" style={{ minHeight: 0 }}>
        <div style={{
          background: "rgba(17,24,39,0.9)",
          border: "1px solid #1f2937",
          borderRadius: 16,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          height: "100%",
        }}>
          {/* Header */}
          <div style={{
            padding: "16px 20px",
            borderBottom: "1px solid #1f2937",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}>
            <h3 style={{ fontWeight: 700, fontSize: 13, letterSpacing: "0.1em", color: "#9ca3af" }}>
              DETECTION DATABASE
            </h3>
            <span style={{ fontSize: 12, color: "#4b5563" }}>{persons.length} persons</span>
          </div>

          {/* Filters */}
          <div style={{ padding: "12px 16px", borderBottom: "1px solid #1f2937", display: "flex", gap: 8 }}>
            <div style={{ flex: 1, position: "relative" }}>
              <Search size={13} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "#4b5563" }} />
              <input
                value={textQuery}
                onChange={(e) => setTextQuery(e.target.value)}
                placeholder="Search by ID, drone, status…"
                id="person-search-text-input"
                style={{
                  width: "100%",
                  padding: "8px 10px 8px 30px",
                  background: "rgba(0,0,0,0.3)",
                  border: "1px solid #374151",
                  borderRadius: 8,
                  color: "#e5e7eb",
                  fontSize: 12,
                  outline: "none",
                  boxSizing: "border-box",
                }}
              />
            </div>
            {["ALL", "ACTIVE", "LAST_SEEN"].map((s) => (
              <button
                key={s}
                onClick={() => setFilter(s)}
                id={`filter-${s.toLowerCase()}-btn`}
                style={{
                  padding: "6px 12px",
                  borderRadius: 8,
                  border: "1px solid",
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: "pointer",
                  letterSpacing: "0.05em",
                  transition: "all 0.15s",
                  borderColor: filter === s ? (s === "ACTIVE" ? "#22c55e" : s === "LAST_SEEN" ? "#f97316" : "#3b82f6") : "#374151",
                  background: filter === s ? (s === "ACTIVE" ? "rgba(34,197,94,0.15)" : s === "LAST_SEEN" ? "rgba(249,115,22,0.15)" : "rgba(59,130,246,0.15)") : "transparent",
                  color: filter === s ? (s === "ACTIVE" ? "#22c55e" : s === "LAST_SEEN" ? "#f97316" : "#60a5fa") : "#6b7280",
                }}
              >
                {s.replace("_", " ")}
              </button>
            ))}
          </div>

          {/* Person list */}
          <div style={{ flex: 1, overflowY: "auto", padding: 12, display: "flex", flexDirection: "column", gap: 8 }}>
            {filteredPersons.length === 0 ? (
              <div style={{ textAlign: "center", color: "#4b5563", padding: 40, fontSize: 13 }}>
                No persons match your filter.
              </div>
            ) : (
              filteredPersons.map((p) => (
                <div
                  key={p.tracking_id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "12px 14px",
                    background: "rgba(0,0,0,0.3)",
                    border: "1px solid #1f2937",
                    borderRadius: 10,
                    cursor: "pointer",
                    transition: "border-color 0.15s",
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = "#374151")}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = "#1f2937")}
                >
                  {p.thumbnail_url ? (
                    <img
                      src={`http://localhost:8000/images/${p.thumbnail_url}`}
                      style={{ width: 44, height: 44, objectFit: "cover", borderRadius: 8, flexShrink: 0 }}
                    />
                  ) : (
                    <div style={{ width: 44, height: 44, background: "#1f2937", borderRadius: 8, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Eye size={16} color="#4b5563" />
                    </div>
                  )}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13, color: "#f9fafb", marginBottom: 3 }}>
                      PERSON #{p.tracking_id}
                    </div>
                    <div style={{ fontSize: 11, color: "#6b7280", display: "flex", gap: 10, flexWrap: "wrap" }}>
                      <span>{p.drone_id}</span>
                      <span>· {p.detection_count} obs.</span>
                      <span>· {new Date(p.last_seen_at).toLocaleTimeString()}</span>
                    </div>
                  </div>
                  <div style={{ flexShrink: 0, textAlign: "right" }}>
                    <div style={{
                      fontSize: 10,
                      fontWeight: 700,
                      letterSpacing: "0.08em",
                      padding: "3px 8px",
                      borderRadius: 20,
                      background: p.status === "ACTIVE" ? "rgba(34,197,94,0.15)" : "rgba(249,115,22,0.15)",
                      color: p.status === "ACTIVE" ? "#22c55e" : "#f97316",
                    }}>
                      {p.status.replace("_", " ")}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
