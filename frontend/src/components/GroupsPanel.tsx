"use client";

import React, { useState } from "react";
import {
  Users,
  AlertTriangle,
  MapPin,
  Clock,
  Mic,
  Radio,
  ChevronDown,
  ChevronUp,
  Flame,
  Anchor,
  Navigation,
} from "lucide-react";

export type DetectionGroup = {
  group_id: string;
  member_ids: number[];
  count: number;
  latitude: number | null;
  longitude: number | null;
  context_label: string;
  priority: string;
  status: string;
  last_seen_at?: string;
};

type Props = {
  groups: DetectionGroup[];
  onVoiceClick: (groupId: string, type: "group") => void;
  onDispatch: (groupId: string) => void;
};

const PRIORITY_STYLES: Record<string, { border: string; badge: string; dot: string; label: string }> = {
  HIGH: {
    border: "rgba(239,68,68,0.5)",
    badge: "rgba(239,68,68,0.15)",
    dot: "#ef4444",
    label: "#fca5a5",
  },
  MEDIUM: {
    border: "rgba(245,158,11,0.4)",
    badge: "rgba(245,158,11,0.12)",
    dot: "#f59e0b",
    label: "#fcd34d",
  },
  LOW: {
    border: "rgba(107,114,128,0.4)",
    badge: "rgba(107,114,128,0.1)",
    dot: "#6b7280",
    label: "#9ca3af",
  },
};

const CONTEXT_ICONS: Record<string, { icon: React.ElementType; color: string; label: string }> = {
  STRANDED_GROUP: { icon: Anchor, color: "#ef4444", label: "STRANDED IN WATER" },
  ROOFTOP_GROUP:  { icon: Flame,  color: "#f97316", label: "ON ROOFTOP" },
  CROWD:          { icon: Users,  color: "#f59e0b", label: "CROWD DETECTED" },
  GROUP:          { icon: Users,  color: "#60a5fa", label: "GROUP" },
};

export default function GroupsPanel({ groups, onVoiceClick, onDispatch }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const activeGroups = groups.filter((g) => g.status === "ACTIVE");
  const highCount    = activeGroups.filter((g) => g.priority === "HIGH").length;

  return (
    <div
      style={{
        background: "rgba(17,24,39,0.95)",
        border: "1px solid #1f2937",
        borderRadius: 14,
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: "12px 16px",
          borderBottom: "1px solid #1f2937",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Users size={14} color="#60a5fa" />
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.1em",
              color: "#9ca3af",
            }}
          >
            RESCUE GROUPS
          </span>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {highCount > 0 && (
            <span
              style={{
                fontSize: 10,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 20,
                background: "rgba(239,68,68,0.15)",
                color: "#fca5a5",
                border: "1px solid rgba(239,68,68,0.3)",
                letterSpacing: "0.06em",
                animation: "pulse 2s infinite",
              }}
            >
              {highCount} HIGH PRIORITY
            </span>
          )}
          <span
            style={{
              fontSize: 10,
              color: "#4b5563",
              background: "rgba(0,0,0,0.3)",
              padding: "2px 8px",
              borderRadius: 20,
            }}
          >
            {activeGroups.length} ACTIVE
          </span>
        </div>
      </div>

      {/* Group list */}
      <div style={{ overflowY: "auto", maxHeight: 360, padding: 8, display: "flex", flexDirection: "column", gap: 6 }}>
        {groups.length === 0 ? (
          <div
            style={{ padding: 24, textAlign: "center", color: "#4b5563", fontSize: 12 }}
          >
            <Users size={24} style={{ margin: "0 auto 8px", opacity: 0.3 }} />
            No groups detected
          </div>
        ) : (
          [...groups]
            .sort((a, b) => {
              const order: Record<string, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
              return (order[a.priority] ?? 2) - (order[b.priority] ?? 2);
            })
            .map((group) => {
              const pStyle = PRIORITY_STYLES[group.priority] ?? PRIORITY_STYLES.LOW;
              const ctx = CONTEXT_ICONS[group.context_label] ?? CONTEXT_ICONS.GROUP;
              const CtxIcon = ctx.icon;
              const isExpanded = expanded.has(group.group_id);

              return (
                <div
                  key={group.group_id}
                  style={{
                    border: `1px solid ${group.status === "ACTIVE" ? pStyle.border : "#1f2937"}`,
                    borderRadius: 10,
                    overflow: "hidden",
                    background: group.status === "ACTIVE" ? pStyle.badge : "rgba(0,0,0,0.2)",
                    opacity: group.status === "ACTIVE" ? 1 : 0.55,
                  }}
                >
                  {/* Card header row */}
                  <div
                    style={{
                      padding: "10px 12px",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      cursor: "pointer",
                    }}
                    onClick={() => toggleExpand(group.group_id)}
                  >
                    {/* Priority dot */}
                    <div
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: "50%",
                        background: pStyle.dot,
                        flexShrink: 0,
                        boxShadow: group.priority === "HIGH" ? `0 0 6px ${pStyle.dot}` : "none",
                      }}
                    />

                    {/* Context icon */}
                    <CtxIcon size={14} color={ctx.color} style={{ flexShrink: 0 }} />

                    {/* ID + label */}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontWeight: 700, fontSize: 13, color: "#f9fafb" }}>
                          {group.group_id}
                        </span>
                        <span style={{ fontSize: 10, color: ctx.color, fontWeight: 600 }}>
                          {ctx.label}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 1 }}>
                        {group.count} people detected
                      </div>
                    </div>

                    {/* Priority badge */}
                    <span
                      style={{
                        fontSize: 9,
                        fontWeight: 700,
                        letterSpacing: "0.08em",
                        padding: "2px 7px",
                        borderRadius: 20,
                        color: pStyle.label,
                        border: `1px solid ${pStyle.border}`,
                        flexShrink: 0,
                      }}
                    >
                      {group.priority}
                    </span>

                    {/* Expand toggle */}
                    {isExpanded ? (
                      <ChevronUp size={12} color="#4b5563" />
                    ) : (
                      <ChevronDown size={12} color="#4b5563" />
                    )}
                  </div>

                  {/* Expanded details */}
                  {isExpanded && (
                    <div
                      style={{
                        padding: "0 12px 12px",
                        borderTop: "1px solid rgba(255,255,255,0.05)",
                      }}
                    >
                      {/* GPS */}
                      {group.latitude && (
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            fontSize: 11,
                            color: "#9ca3af",
                            margin: "8px 0 4px",
                            fontFamily: "monospace",
                          }}
                        >
                          <MapPin size={11} color="#4b5563" />
                          {group.latitude.toFixed(5)}, {group.longitude?.toFixed(5)}
                        </div>
                      )}

                      {/* Member IDs */}
                      <div
                        style={{
                          fontSize: 11,
                          color: "#6b7280",
                          marginBottom: 10,
                          display: "flex",
                          gap: 4,
                          flexWrap: "wrap",
                        }}
                      >
                        {group.member_ids.map((id) => (
                          <span
                            key={id}
                            style={{
                              padding: "1px 6px",
                              background: "rgba(59,130,246,0.1)",
                              border: "1px solid rgba(59,130,246,0.2)",
                              borderRadius: 4,
                              color: "#93c5fd",
                              fontSize: 10,
                            }}
                          >
                            #{id}
                          </span>
                        ))}
                      </div>

                      {/* Action buttons */}
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onDispatch(group.group_id);
                          }}
                          id={`dispatch-${group.group_id}`}
                          style={{
                            flex: 1,
                            padding: "7px 0",
                            background: "linear-gradient(135deg,#065f46,#064e3b)",
                            border: "1px solid #059669",
                            borderRadius: 7,
                            color: "#6ee7b7",
                            fontWeight: 700,
                            fontSize: 10,
                            cursor: "pointer",
                            letterSpacing: "0.06em",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 5,
                          }}
                        >
                          <Navigation size={11} /> DISPATCH
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onVoiceClick(group.group_id, "group");
                          }}
                          id={`voice-${group.group_id}`}
                          style={{
                            flex: 1,
                            padding: "7px 0",
                            background: "linear-gradient(135deg,#1e1b4b,#312e81)",
                            border: "1px solid #6366f1",
                            borderRadius: 7,
                            color: "#a5b4fc",
                            fontWeight: 700,
                            fontSize: 10,
                            cursor: "pointer",
                            letterSpacing: "0.06em",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 5,
                          }}
                        >
                          <Mic size={11} /> TALK
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
        )}
      </div>
    </div>
  );
}
