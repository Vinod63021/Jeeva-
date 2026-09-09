"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  Volume2,
  VolumeX,
  Clock,
  Loader2,
} from "lucide-react";

type VoiceSession = {
  session_id: string;
  target_id: string;
  target_type: string;
  started_at: string;
  active: boolean;
};

type Props = {
  targetId: string | null;         // person tracking_id or group_id
  targetType: "person" | "group";
  onClose: () => void;
};

type ConnectionState = "idle" | "connecting" | "connected" | "error";

export default function VoicePanel({ targetId, targetType, onClose }: Props) {
  const [connState, setConnState] = useState<ConnectionState>("idle");
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerMuted, setSpeakerMuted] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);   // 0–100 VU meter
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [duration, setDuration] = useState(0);        // seconds
  const [log, setLog] = useState<{ time: string; msg: string }[]>([]);

  const wsRef    = useRef<WebSocket | null>(null);
  const mediaRef = useRef<MediaStream | null>(null);
  const recRef   = useRef<MediaRecorder | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const animRef  = useRef<number>(0);

  const addLog = useCallback((msg: string) => {
    setLog((prev) => [
      { time: new Date().toLocaleTimeString(), msg },
      ...prev.slice(0, 19),
    ]);
  }, []);

  // ── Connect ──────────────────────────────────────────────────────────────────
  const connect = useCallback(async () => {
    if (!targetId) return;
    setConnState("connecting");
    addLog(`Requesting microphone access…`);

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      setConnState("error");
      addLog("❌ Microphone permission denied.");
      return;
    }
    mediaRef.current = stream;

    // Audio level analyser
    const ctx = new AudioContext();
    audioCtxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyserRef.current = analyser;
    ctx.createMediaStreamSource(stream).connect(analyser);

    // WebSocket voice channel
    const url = `ws://localhost:8000/ws/voice?role=operator&target_id=${targetId}`;
    const ws = new WebSocket(url);
    wsRef.current = ws;
    ws.binaryType = "arraybuffer";

    ws.onopen = () => {
      setConnState("connected");
      addLog(`✅ Voice link established → ${targetType.toUpperCase()} ${targetId}`);

      // Start MediaRecorder
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
      recRef.current = recorder;

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0 && ws.readyState === WebSocket.OPEN && !isMuted) {
          ws.send(e.data);
        }
      };
      recorder.start(200); // chunk every 200ms

      // Duration timer
      timerRef.current = setInterval(() => setDuration((d) => d + 1), 1000);

      // VU meter loop
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        const avg = data.reduce((s, v) => s + v, 0) / data.length;
        setAudioLevel(Math.min(100, Math.round(avg * 2)));
        animRef.current = requestAnimationFrame(tick);
      };
      animRef.current = requestAnimationFrame(tick);
    };

    // Receive drone audio
    ws.onmessage = async (event) => {
      if (typeof event.data === "string") {
        // Control message
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "session_started") {
            setSessionId(msg.session_id);
            addLog(`🔗 Session ID: ${msg.session_id}`);
          } else if (msg.type === "session_ended") {
            addLog("📵 Session ended by remote.");
            disconnect();
          } else if (msg.type === "operator_disconnected") {
            addLog("⚠️ Operator channel disconnected.");
          }
        } catch {}
        return;
      }

      // Binary = audio from drone side — play it back
      if (!isSpeakerMuted && event.data instanceof ArrayBuffer) {
        try {
          const ctx = audioCtxRef.current ?? new AudioContext();
          const decoded = await ctx.decodeAudioData(event.data.slice(0));
          const src = ctx.createBufferSource();
          src.buffer = decoded;
          src.connect(ctx.destination);
          src.start();
        } catch {
          // Silently ignore decode errors (partial chunks)
        }
      }
    };

    ws.onerror = () => {
      setConnState("error");
      addLog("❌ WebSocket error. Is the backend running?");
    };

    ws.onclose = () => {
      if (connState !== "idle") addLog("📵 Voice channel closed.");
      cleanup();
    };
  }, [targetId, targetType, isMuted, isSpeakerMuted, addLog, connState]);

  // ── Disconnect ────────────────────────────────────────────────────────────────
  const cleanup = useCallback(() => {
    cancelAnimationFrame(animRef.current);
    if (timerRef.current) clearInterval(timerRef.current);
    recRef.current?.stop();
    mediaRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    wsRef.current?.close();
    wsRef.current = null;
    mediaRef.current = null;
    recRef.current = null;
    audioCtxRef.current = null;
  }, []);

  const disconnect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: "end_session" }));
    }
    cleanup();
    setConnState("idle");
    setDuration(0);
    setAudioLevel(0);
    addLog("🔴 Voice link closed.");
  }, [cleanup, addLog]);

  useEffect(() => {
    return () => {
      cleanup();
    };
  }, [cleanup]);

  const fmtDuration = (s: number) => {
    const m = Math.floor(s / 60).toString().padStart(2, "0");
    const sec = (s % 60).toString().padStart(2, "0");
    return `${m}:${sec}`;
  };

  const isActive = connState === "connected";

  return (
    <div
      style={{
        background: "rgba(9,9,18,0.97)",
        border: `1px solid ${isActive ? "rgba(99,102,241,0.6)" : "#1f2937"}`,
        borderRadius: 16,
        overflow: "hidden",
        boxShadow: isActive ? "0 0 30px rgba(99,102,241,0.2)" : "none",
        transition: "all 0.3s",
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
          background: isActive ? "rgba(99,102,241,0.08)" : "transparent",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Radio
            size={14}
            color={isActive ? "#818cf8" : "#4b5563"}
            style={{ animation: isActive ? "pulse 1.5s infinite" : "none" }}
          />
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: "0.1em", color: isActive ? "#a5b4fc" : "#6b7280" }}>
            DRONE COMMS
          </span>
          {isActive && sessionId && (
            <span style={{ fontSize: 10, color: "#4b5563", fontFamily: "monospace" }}>
              · SID:{sessionId}
            </span>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {isActive && (
            <span style={{ fontSize: 11, fontFamily: "monospace", color: "#6b7280" }}>
              <Clock size={10} style={{ display: "inline", marginRight: 4 }} />
              {fmtDuration(duration)}
            </span>
          )}
          <button
            onClick={onClose}
            style={{ background: "none", border: "none", cursor: "pointer", color: "#4b5563", fontSize: 16 }}
          >
            ×
          </button>
        </div>
      </div>

      {/* Target info */}
      {targetId && (
        <div
          style={{
            padding: "10px 16px",
            fontSize: 12,
            color: "#9ca3af",
            borderBottom: "1px solid #111827",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <span style={{ color: "#4b5563" }}>TARGET:</span>
          <span style={{ fontWeight: 700, color: "#e5e7eb" }}>
            {targetType === "group" ? targetId : `PERSON #${targetId}`}
          </span>
          {isActive && (
            <span
              style={{
                marginLeft: "auto",
                fontSize: 9,
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: 20,
                background: "rgba(34,197,94,0.15)",
                color: "#22c55e",
                letterSpacing: "0.06em",
                animation: "pulse 2s infinite",
              }}
            >
              ● LIVE
            </span>
          )}
        </div>
      )}

      {/* Controls */}
      <div style={{ padding: "16px", display: "flex", flexDirection: "column", gap: 14 }}>
        {/* VU meter */}
        {isActive && (
          <div>
            <div style={{ fontSize: 10, color: "#4b5563", marginBottom: 5, letterSpacing: "0.06em" }}>MIC LEVEL</div>
            <div style={{ height: 6, background: "#111827", borderRadius: 3, overflow: "hidden" }}>
              <div
                style={{
                  height: "100%",
                  width: `${isMuted ? 0 : audioLevel}%`,
                  background: audioLevel > 70
                    ? "#ef4444"
                    : audioLevel > 40
                    ? "#22c55e"
                    : "#3b82f6",
                  borderRadius: 3,
                  transition: "width 0.1s, background 0.2s",
                }}
              />
            </div>
          </div>
        )}

        {/* Main connect/disconnect button */}
        {!isActive ? (
          <button
            onClick={connect}
            disabled={connState === "connecting" || !targetId}
            id="voice-connect-btn"
            style={{
              width: "100%",
              padding: "12px",
              background:
                connState === "connecting"
                  ? "rgba(99,102,241,0.2)"
                  : "linear-gradient(135deg,#4338ca,#7c3aed)",
              border: "1px solid #6366f1",
              borderRadius: 10,
              color: "white",
              fontWeight: 700,
              fontSize: 13,
              cursor: connState === "connecting" || !targetId ? "not-allowed" : "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              letterSpacing: "0.06em",
              boxShadow: connState === "idle" ? "0 4px 20px rgba(99,102,241,0.3)" : "none",
              transition: "all 0.2s",
            }}
          >
            {connState === "connecting" ? (
              <><Loader2 size={14} className="animate-spin" /> CONNECTING…</>
            ) : connState === "error" ? (
              <><Radio size={14} /> RETRY VOICE LINK</>
            ) : (
              <><Mic size={14} /> OPEN VOICE LINK</>
            )}
          </button>
        ) : (
          <div style={{ display: "flex", gap: 8 }}>
            {/* Mute toggle */}
            <button
              onClick={() => setIsMuted((m) => !m)}
              id="voice-mute-btn"
              title={isMuted ? "Unmute mic" : "Mute mic"}
              style={{
                flex: 1,
                padding: "10px",
                background: isMuted ? "rgba(239,68,68,0.15)" : "rgba(34,197,94,0.12)",
                border: `1px solid ${isMuted ? "rgba(239,68,68,0.4)" : "rgba(34,197,94,0.3)"}`,
                borderRadius: 8,
                cursor: "pointer",
                color: isMuted ? "#fca5a5" : "#86efac",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              {isMuted ? <MicOff size={13} /> : <Mic size={13} />}
              {isMuted ? "MUTED" : "LIVE"}
            </button>

            {/* Speaker toggle */}
            <button
              onClick={() => setSpeakerMuted((m) => !m)}
              id="voice-speaker-btn"
              title={isSpeakerMuted ? "Unmute speaker" : "Mute speaker"}
              style={{
                flex: 1,
                padding: "10px",
                background: isSpeakerMuted ? "rgba(107,114,128,0.15)" : "rgba(59,130,246,0.12)",
                border: `1px solid ${isSpeakerMuted ? "#374151" : "rgba(59,130,246,0.3)"}`,
                borderRadius: 8,
                cursor: "pointer",
                color: isSpeakerMuted ? "#6b7280" : "#93c5fd",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                gap: 6,
                fontSize: 11,
                fontWeight: 700,
              }}
            >
              {isSpeakerMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
              {isSpeakerMuted ? "SILENT" : "HEARING"}
            </button>

            {/* End call */}
            <button
              onClick={disconnect}
              id="voice-end-btn"
              style={{
                padding: "10px 14px",
                background: "rgba(239,68,68,0.15)",
                border: "1px solid rgba(239,68,68,0.4)",
                borderRadius: 8,
                cursor: "pointer",
                color: "#fca5a5",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <PhoneOff size={14} />
            </button>
          </div>
        )}

        {/* Session log */}
        <div>
          <div style={{ fontSize: 10, color: "#374151", letterSpacing: "0.06em", marginBottom: 6 }}>
            SESSION LOG
          </div>
          <div
            style={{
              background: "rgba(0,0,0,0.4)",
              borderRadius: 8,
              padding: "8px 10px",
              maxHeight: 120,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            {log.length === 0 ? (
              <span style={{ fontSize: 11, color: "#374151" }}>No events yet.</span>
            ) : (
              log.map((entry, i) => (
                <div key={i} style={{ fontSize: 11, color: "#6b7280", display: "flex", gap: 8 }}>
                  <span style={{ color: "#374151", flexShrink: 0, fontFamily: "monospace" }}>
                    {entry.time}
                  </span>
                  <span>{entry.msg}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
