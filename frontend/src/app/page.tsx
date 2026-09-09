"use client";

import React, { useEffect, useState, useRef } from "react";
import {
  Activity, Video, Search, Navigation,
  Users, AlertTriangle, Droplets, Route, MapPin, Mic,
} from "lucide-react";
import dynamic from "next/dynamic";
import PersonSearchPage from "../components/PersonSearchPage";
import ReportsPage from "../components/ReportsPage";
import GroupsPanel, { DetectionGroup } from "../components/GroupsPanel";
import VoicePanel from "../components/VoicePanel";

const Map = dynamic(() => import("../components/Map"), {
  ssr: false,
  loading: () => (
    <div className="h-full w-full bg-gray-900 animate-pulse flex items-center justify-center">
      Loading Map...
    </div>
  ),
});

// ── Types ─────────────────────────────────────────────────────────────────────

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
  context_label?: string;
  group_id?: string;
};

type SceneStatus = {
  water_coverage_pct: number;
  road_status: string;
  accessible_routes: number;
  blocked_routes: number;
  high_priority_zones: number;
  flood_zones: any[];
  landing_zones: any[];
  stranded_in_water: number;
  rooftop_persons: number;
};

// ── Small stat metric card ────────────────────────────────────────────────────

function MetricCard({
  label,
  value,
  color,
  pulse,
}: {
  label: string;
  value: number | string;
  color: string;
  pulse?: boolean;
}) {
  return (
    <div className="flex flex-col border-l border-gray-800 pl-4 first:border-l-0 first:pl-0">
      <span style={{ color, fontSize: 10 }} className="tracking-widest uppercase mb-0.5">
        {label}
      </span>
      <span
        style={{ color, fontSize: 22, fontWeight: 300 }}
        className={pulse ? "animate-pulse" : ""}
      >
        {value}
      </span>
    </div>
  );
}

// ── Main Dashboard ────────────────────────────────────────────────────────────

export default function Dashboard() {
  const [isConnected, setIsConnected] = useState(false);
  const [persons, setPersons] = useState<PersonRecord[]>([]);
  const [groups, setGroups] = useState<DetectionGroup[]>([]);
  const [scene, setScene] = useState<SceneStatus>({
    water_coverage_pct: 0,
    road_status: "UNKNOWN",
    accessible_routes: 0,
    blocked_routes: 0,
    high_priority_zones: 0,
    flood_zones: [],
    landing_zones: [],
    stranded_in_water: 0,
    rooftop_persons: 0,
  });
  const [selectedPerson, setSelectedPerson] = useState<PersonRecord | null>(null);
  const [activeTab, setActiveTab] = useState<"DASHBOARD" | "PERSON_SEARCH" | "REPORTS">("DASHBOARD");

  // Voice panel state
  const [voiceTarget, setVoiceTarget] = useState<{ id: string; type: "person" | "group" } | null>(null);

  // Live groups/scene from WebSocket events (override poll)
  const [liveGroups, setLiveGroups] = useState<DetectionGroup[]>([]);

  const canvasRef = useRef<HTMLCanvasElement>(null);

  // ── Polling ─────────────────────────────────────────────────────────────────

  const fetchAll = async () => {
    try {
      const [personsRes, groupsRes, sceneRes] = await Promise.all([
        fetch("http://localhost:8000/api/persons"),
        fetch("http://localhost:8000/api/groups"),
        fetch("http://localhost:8000/api/scene/status"),
      ]);
      if (personsRes.ok) setPersons(await personsRes.json());
      if (groupsRes.ok) setGroups(await groupsRes.json());
      if (sceneRes.ok) setScene(await sceneRes.json());
    } catch (e) {
      console.error(e);
    }
  };

  useEffect(() => {
    fetchAll();
    const interval = setInterval(fetchAll, 2000);
    return () => clearInterval(interval);
  }, []);

  // ── WebSocket live events ───────────────────────────────────────────────────

  useEffect(() => {
    const ws = new WebSocket("ws://localhost:8000/ws/events");
    ws.onopen = () => setIsConnected(true);
    ws.onclose = () => setIsConnected(false);

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type !== "detection_update") return;

      // Draw live frame
      if (data.frame && canvasRef.current) {
        const ctx = canvasRef.current.getContext("2d");
        const img = new Image();
        img.onload = () => {
          if (!ctx) return;
          ctx.drawImage(img, 0, 0, 640, 360);

          // Draw person boxes
          (data.people ?? []).forEach((p: any) => {
            const [x1, y1, x2, y2] = p.bbox;
            const isAnimal = p.class !== "person";
            const isStranded = p.context_label === "SURROUNDED_BY_WATER";
            const isRooftop = p.context_label === "ROOFTOP_STRANDED";

            ctx.strokeStyle = isAnimal
              ? "#ffff00"
              : isStranded
              ? "#ef4444"
              : isRooftop
              ? "#f97316"
              : "#00ff00";
            ctx.lineWidth = 2;
            ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

            const label =
              isStranded
                ? `STRANDED #${p.track_id}`
                : isRooftop
                ? `ROOFTOP #${p.track_id}`
                : `${p.class.toUpperCase()} #${p.track_id !== -1 ? p.track_id : "?"}`;

            ctx.fillStyle = ctx.strokeStyle;
            ctx.fillRect(x1, y1 - 20, Math.max(label.length * 7, 90), 20);
            ctx.fillStyle = "#000000";
            ctx.font = "11px monospace";
            ctx.fillText(label, x1 + 4, y1 - 5);
          });

          // Draw group boxes
          (data.groups ?? []).forEach((g: any) => {
            // Draw subtle group indicator (members share a common colour ring)
            // We approximate by iterating all persons in the group
            // and drawing a cyan group label near the centroid
          });
        };
        img.src = `data:image/jpeg;base64,${data.frame}`;
      }

      // Update live groups from WebSocket (faster than REST polling)
      if (data.groups) setLiveGroups(data.groups);
      if (data.scene) setScene(data.scene);
    };

    return () => ws.close();
  }, []);

  // Merge REST groups with live WebSocket groups (live wins if available)
  const displayGroups = liveGroups.length > 0 ? liveGroups : groups;

  // ── Derived metrics ─────────────────────────────────────────────────────────

  const totalPersons = persons.length;
  const activePersons = persons.filter((p) => p.status === "ACTIVE").length;
  const lastSeenCount = persons.filter((p) => p.status === "LAST_SEEN").length;
  const strandedGroups = displayGroups.filter(
    (g) => g.status === "ACTIVE" && ["STRANDED_GROUP", "ROOFTOP_GROUP"].includes(g.context_label)
  ).length;
  const highPriorityZones = scene.high_priority_zones;
  const blockedRoutes = scene.blocked_routes;

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleVoiceClick = (id: string, type: "person" | "group") => {
    setVoiceTarget({ id, type });
  };

  const handleDispatch = async (targetId: string) => {
    try {
      await fetch(
        `http://localhost:8000/api/rescue/dispatch?target_id=${targetId}&target_type=group`,
        { method: "POST" }
      );
    } catch {}
  };

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-gray-950 text-white font-sans flex flex-col">

      {/* HEADER */}
      <header className="bg-gray-900 border-b border-gray-800 p-4 flex items-center justify-between">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-3 pr-6 border-r border-gray-700">
            <Activity className="text-blue-500 animate-pulse" />
            <h1 className="text-xl font-bold tracking-widest text-gray-100">
              JEEVA <span className="text-gray-400 font-normal">SEARCH &amp; RESCUE</span>
            </h1>
          </div>
          <nav className="flex gap-6 text-sm tracking-wider font-semibold text-gray-400">
            {(
              [
                { key: "DASHBOARD", label: "DASHBOARD" },
                { key: "PERSON_SEARCH", label: "PERSON SEARCH" },
                { key: "REPORTS", label: "REPORTS" },
              ] as const
            ).map(({ key, label }) => (
              <span
                key={key}
                id={`nav-${key.toLowerCase().replace("_", "-")}`}
                onClick={() => setActiveTab(key)}
                style={{
                  cursor: "pointer",
                  color: activeTab === key ? "#60a5fa" : undefined,
                  borderBottom: activeTab === key ? "2px solid #60a5fa" : "2px solid transparent",
                  paddingBottom: 2,
                  transition: "all 0.15s",
                }}
                className={activeTab !== key ? "hover:text-gray-200" : ""}
              >
                {label}
              </span>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-6 text-sm">
          {/* Voice indicator */}
          {voiceTarget && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 12px",
                background: "rgba(99,102,241,0.15)",
                border: "1px solid rgba(99,102,241,0.4)",
                borderRadius: 20,
                fontSize: 11,
                color: "#a5b4fc",
                fontWeight: 600,
                cursor: "pointer",
                animation: "pulse 1.5s infinite",
              }}
              onClick={() => setVoiceTarget(null)}
            >
              <Mic size={12} /> VOICE ACTIVE — {voiceTarget.id}
            </div>
          )}
          <div className="flex items-center gap-2">
            <div
              className={`w-3 h-3 rounded-full ${isConnected ? "bg-green-500" : "bg-red-500"}`}
            />
            <span className="text-gray-400">
              {isConnected ? "LIVE FEED ACTIVE" : "CONNECTING..."}
            </span>
          </div>
        </div>
      </header>

      {/* ENHANCED 7-COLUMN METRICS ROW */}
      <div className="px-6 py-3 grid grid-cols-7 gap-0 border-b border-gray-800 bg-gray-900/50 divide-x divide-gray-800">
        <MetricCard label="Persons Detected" value={totalPersons} color="#e5e7eb" />
        <MetricCard label="Active Persons" value={activePersons} color="#22c55e" pulse={activePersons > 0} />
        <MetricCard label="Stranded Groups" value={strandedGroups} color="#ef4444" pulse={strandedGroups > 0} />
        <MetricCard label="High Priority Zones" value={highPriorityZones} color="#f97316" />
        <MetricCard label="Blocked Routes" value={blockedRoutes} color="#f59e0b" />
        <MetricCard label="Last-Seen" value={lastSeenCount} color="#94a3b8" />
        <MetricCard
          label="Water Coverage"
          value={`${scene.water_coverage_pct.toFixed(0)}%`}
          color={scene.water_coverage_pct > 40 ? "#ef4444" : scene.water_coverage_pct > 15 ? "#f59e0b" : "#60a5fa"}
        />
      </div>

      {/* TAB CONTENT */}
      {activeTab === "PERSON_SEARCH" && (
        <div className="flex-1 flex overflow-hidden">
          <PersonSearchPage persons={persons} />
        </div>
      )}

      {activeTab === "REPORTS" && (
        <div className="flex-1 flex overflow-hidden">
          <ReportsPage persons={persons} />
        </div>
      )}

      {activeTab === "DASHBOARD" && (
        <>
          <div className="flex-1 flex gap-5 p-5 overflow-hidden">

            {/* ── LEFT COLUMN ─────────────────────────────────────────────── */}
            <div className="flex flex-col gap-4" style={{ width: 300, flexShrink: 0 }}>

              {/* Live AI canvas */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden shadow-2xl relative flex-shrink-0">
                <div className="absolute top-3 left-3 z-10 bg-black/60 px-2 py-1 rounded text-xs tracking-wider text-green-400 flex items-center gap-2 backdrop-blur-sm border border-gray-700">
                  <Video size={12} /> LIVE AI FEED
                </div>
                {/* Scene status badge */}
                {scene.road_status !== "UNKNOWN" && (
                  <div
                    className="absolute top-3 right-3 z-10 px-2 py-1 rounded text-xs tracking-wider backdrop-blur-sm border"
                    style={{
                      background: "rgba(0,0,0,0.6)",
                      borderColor:
                        scene.road_status === "CLEAR"
                          ? "rgba(34,197,94,0.4)"
                          : scene.road_status === "BLOCKED"
                          ? "rgba(239,68,68,0.4)"
                          : "rgba(245,158,11,0.4)",
                      color:
                        scene.road_status === "CLEAR"
                          ? "#22c55e"
                          : scene.road_status === "BLOCKED"
                          ? "#ef4444"
                          : "#f59e0b",
                    }}
                  >
                    {scene.road_status.replace(/_/g, " ")}
                  </div>
                )}
                <canvas
                  ref={canvasRef}
                  width={640}
                  height={360}
                  className="w-full h-auto aspect-video bg-black object-contain"
                />
              </div>

              {/* Groups panel */}
              <div style={{ flex: 1, overflow: "hidden", display: "flex", flexDirection: "column" }}>
                <GroupsPanel
                  groups={displayGroups}
                  onVoiceClick={handleVoiceClick}
                  onDispatch={handleDispatch}
                />
              </div>

              {/* Live detections list */}
              <div
                className="bg-gray-900 border border-gray-800 rounded-xl flex flex-col overflow-hidden"
                style={{ maxHeight: 200 }}
              >
                <div className="p-3 border-b border-gray-800 flex justify-between items-center">
                  <h3 className="text-gray-400 text-xs font-bold tracking-wider">ACTIVE PERSONS</h3>
                  <Search size={12} className="text-gray-500" />
                </div>
                <div className="overflow-y-auto p-2 space-y-1.5">
                  {persons
                    .filter((p) => p.status === "ACTIVE")
                    .map((p) => (
                      <div
                        key={p.tracking_id}
                        onClick={() => setSelectedPerson(p)}
                        className={`p-2.5 rounded border cursor-pointer transition-colors flex items-center gap-3 ${
                          selectedPerson?.tracking_id === p.tracking_id
                            ? "bg-blue-900/30 border-blue-500"
                            : "bg-gray-950 border-gray-800 hover:border-gray-600"
                        }`}
                      >
                        {p.thumbnail_url ? (
                          <img
                            src={`http://localhost:8000/images/${p.thumbnail_url}`}
                            className="w-10 h-10 object-cover rounded bg-gray-800"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded bg-gray-800 flex items-center justify-center text-xs text-gray-500">
                            No Img
                          </div>
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="font-bold text-xs">PERSON #{p.tracking_id}</div>
                          {p.context_label && p.context_label !== "OPEN_GROUND" && (
                            <div
                              style={{ fontSize: 9, fontWeight: 700 }}
                              className={
                                p.context_label === "ROOFTOP_STRANDED"
                                  ? "text-orange-400"
                                  : "text-red-400"
                              }
                            >
                              ⚠ {p.context_label?.replace(/_/g, " ")}
                            </div>
                          )}
                        </div>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleVoiceClick(String(p.tracking_id), "person");
                          }}
                          style={{
                            background: "rgba(99,102,241,0.15)",
                            border: "1px solid rgba(99,102,241,0.3)",
                            borderRadius: 6,
                            padding: "3px 6px",
                            cursor: "pointer",
                            color: "#a5b4fc",
                          }}
                        >
                          <Mic size={10} />
                        </button>
                      </div>
                    ))}
                  {persons.filter((p) => p.status === "ACTIVE").length === 0 && (
                    <div className="text-center text-gray-600 text-xs py-4">
                      No active detections
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* ── RIGHT COLUMN ────────────────────────────────────────────── */}
            <div className="flex-1 flex flex-col gap-4 relative overflow-hidden">

              {/* Map */}
              <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden flex-1 relative z-0">
                <Map
                  persons={persons}
                  setSelectedPerson={setSelectedPerson}
                  groups={displayGroups}
                  scene={scene}
                />
              </div>

              {/* Person detail overlay */}
              {selectedPerson && (
                <div className="absolute bottom-4 right-4 z-[1000] bg-gray-900 border border-gray-700 shadow-2xl rounded-xl w-72 p-4">
                  <div className="flex justify-between items-start mb-3 border-b border-gray-800 pb-2">
                    <div>
                      <h2 className="text-base font-bold">PERSON #{selectedPerson.tracking_id}</h2>
                      <div
                        className={`text-xs mt-0.5 font-bold tracking-widest ${
                          selectedPerson.status === "ACTIVE" ? "text-green-500" : "text-orange-500"
                        }`}
                      >
                        {selectedPerson.status.replace("_", " ")}
                      </div>
                      {selectedPerson.context_label && selectedPerson.context_label !== "OPEN_GROUND" && (
                        <div className="text-xs text-red-400 mt-0.5 font-bold">
                          ⚠ {selectedPerson.context_label?.replace(/_/g, " ")}
                        </div>
                      )}
                    </div>
                    <button
                      onClick={() => setSelectedPerson(null)}
                      className="text-gray-500 hover:text-white text-lg"
                    >
                      &times;
                    </button>
                  </div>

                  {selectedPerson.best_image_url && (
                    <div className="mb-3 aspect-square bg-black rounded-lg overflow-hidden border border-gray-800">
                      <img
                        src={`http://localhost:8000/images/${selectedPerson.best_image_url}`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5 text-xs mb-4">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Last Seen:</span>
                      <span>{new Date(selectedPerson.last_seen_at).toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Coordinates:</span>
                      <span>
                        {selectedPerson.latitude?.toFixed(5)}, {selectedPerson.longitude?.toFixed(5)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Confidence:</span>
                      <span>{Math.round(selectedPerson.confidence * 100)}%</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Observations:</span>
                      <span>{selectedPerson.detection_count}</span>
                    </div>
                    {selectedPerson.group_id && (
                      <div className="flex justify-between">
                        <span className="text-gray-500">Group:</span>
                        <span className="text-indigo-400">{selectedPerson.group_id}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex gap-2">
                    <button className="flex-1 bg-blue-600 hover:bg-blue-500 py-2 rounded font-bold text-xs flex justify-center items-center gap-1.5">
                      <Navigation size={12} /> LOCATE
                    </button>
                    <button
                      onClick={() => handleVoiceClick(String(selectedPerson.tracking_id), "person")}
                      className="flex-1 py-2 rounded font-bold text-xs flex justify-center items-center gap-1.5"
                      style={{
                        background: "rgba(99,102,241,0.2)",
                        border: "1px solid rgba(99,102,241,0.5)",
                        color: "#a5b4fc",
                      }}
                    >
                      <Mic size={12} /> TALK
                    </button>
                  </div>
                </div>
              )}

              {/* Voice panel overlay */}
              {voiceTarget && (
                <div
                  className="absolute bottom-4 left-4 z-[1000]"
                  style={{ width: 300 }}
                >
                  <VoicePanel
                    targetId={voiceTarget.id}
                    targetType={voiceTarget.type}
                    onClose={() => setVoiceTarget(null)}
                  />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
