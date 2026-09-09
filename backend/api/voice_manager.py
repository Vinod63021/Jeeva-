"""
voice_manager.py — Real-time two-way voice communication over WebSocket for JEEVA.

Architecture:
  - Operators connect at /ws/voice?role=operator&target_id=<id>
  - Drone connects at /ws/voice?role=drone
  - Audio arrives as raw binary WebSocket frames (audio/webm chunks from MediaRecorder)
  - Control messages (JSON text frames) handle session init, heartbeat, end
  - Backend acts as a relay: operator audio → all drone connections, drone audio → all operator connections

Session lifecycle:
  1. Operator sends JSON: {"type": "start_session", "target_id": "3", "target_type": "person"}
  2. Backend records session in DB and broadcasts to drone channel
  3. Binary audio chunks relay in both directions
  4. Either side sends {"type": "end_session"} to close
"""

import asyncio
import json
import uuid
from datetime import datetime
from typing import Dict, List, Optional
from fastapi import WebSocket, WebSocketDisconnect


# ─────────────────────────────────────────────────────────────────────────────
# Session data class
# ─────────────────────────────────────────────────────────────────────────────

class VoiceSessionState:
    def __init__(self, session_id: str, target_id: str, target_type: str):
        self.session_id = session_id
        self.target_id = target_id
        self.target_type = target_type
        self.started_at = datetime.utcnow()
        self.operator_ws: Optional[WebSocket] = None
        self.active = True


# ─────────────────────────────────────────────────────────────────────────────
# Voice Session Manager
# ─────────────────────────────────────────────────────────────────────────────

class VoiceSessionManager:
    def __init__(self):
        # Active WebSocket connections by role
        self._operators: List[WebSocket] = []
        self._drones: List[WebSocket] = []

        # Active sessions keyed by session_id
        self._sessions: Dict[str, VoiceSessionState] = {}

        # Map websocket → session_id (for cleanup)
        self._ws_session: Dict[int, str] = {}

    # ── Connection management ──────────────────────────────────────────────────

    def register_operator(self, ws: WebSocket):
        self._operators.append(ws)

    def register_drone(self, ws: WebSocket):
        self._drones.append(ws)

    def unregister(self, ws: WebSocket):
        if ws in self._operators:
            self._operators.remove(ws)
        if ws in self._drones:
            self._drones.remove(ws)

        # Clean up any session owned by this ws
        ws_id = id(ws)
        session_id = self._ws_session.pop(ws_id, None)
        if session_id and session_id in self._sessions:
            self._sessions[session_id].active = False

    # ── Session control ────────────────────────────────────────────────────────

    def start_session(self, ws: WebSocket, target_id: str, target_type: str = "person") -> str:
        session_id = str(uuid.uuid4())[:8].upper()
        session = VoiceSessionState(session_id, target_id, target_type)
        session.operator_ws = ws
        self._sessions[session_id] = session
        self._ws_session[id(ws)] = session_id
        return session_id

    def end_session(self, session_id: str):
        if session_id in self._sessions:
            self._sessions[session_id].active = False

    def get_active_sessions(self):
        return [
            {
                "session_id": s.session_id,
                "target_id": s.target_id,
                "target_type": s.target_type,
                "started_at": s.started_at.isoformat(),
                "active": s.active,
            }
            for s in self._sessions.values()
            if s.active
        ]

    def get_session_for_ws(self, ws: WebSocket) -> Optional[str]:
        return self._ws_session.get(id(ws))

    # ── Audio relay ────────────────────────────────────────────────────────────

    async def relay_operator_audio(self, audio_bytes: bytes, sender_ws: WebSocket):
        """Forward operator mic audio to all connected drone clients."""
        dead = []
        for drone_ws in self._drones:
            try:
                await drone_ws.send_bytes(audio_bytes)
            except Exception:
                dead.append(drone_ws)
        for ws in dead:
            self.unregister(ws)

    async def relay_drone_audio(self, audio_bytes: bytes, sender_ws: WebSocket):
        """Forward drone/person mic audio to all connected operator clients."""
        dead = []
        for op_ws in self._operators:
            try:
                await op_ws.send_bytes(audio_bytes)
            except Exception:
                dead.append(op_ws)
        for ws in dead:
            self.unregister(ws)

    async def broadcast_control(self, message: dict, target: str = "all"):
        """Broadcast a JSON control message to operators and/or drone connections."""
        payload = json.dumps(message)
        targets = []
        if target in ("all", "operator"):
            targets += self._operators
        if target in ("all", "drone"):
            targets += self._drones

        dead = []
        for ws in targets:
            try:
                await ws.send_text(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.unregister(ws)

    @property
    def operator_count(self) -> int:
        return len(self._operators)

    @property
    def drone_count(self) -> int:
        return len(self._drones)


# ─────────────────────────────────────────────────────────────────────────────
# WebSocket handler (called from main.py)
# ─────────────────────────────────────────────────────────────────────────────

async def handle_voice_websocket(
    websocket: WebSocket,
    role: str,
    target_id: Optional[str],
    voice_manager: "VoiceSessionManager",
):
    """
    Central handler for /ws/voice connections.

    role: "operator" | "drone"
    target_id: tracking_id or group_id the operator wants to reach (None for drone)
    """
    await websocket.accept()

    if role == "operator":
        voice_manager.register_operator(websocket)
        # Auto-start session if target_id provided
        session_id = None
        if target_id:
            session_id = voice_manager.start_session(websocket, target_id)
            # Notify drone that a session started
            await voice_manager.broadcast_control(
                {
                    "type": "session_started",
                    "session_id": session_id,
                    "target_id": target_id,
                    "message": f"Operator connecting to {target_id}. Stand by for voice.",
                },
                target="drone",
            )
    else:
        voice_manager.register_drone(websocket)
        session_id = None

    try:
        while True:
            # Receive either binary (audio) or text (control) frames
            message = await websocket.receive()

            if "bytes" in message and message["bytes"]:
                # Raw audio chunk — relay to the other side
                audio_bytes = message["bytes"]
                if role == "operator":
                    await voice_manager.relay_operator_audio(audio_bytes, websocket)
                else:
                    await voice_manager.relay_drone_audio(audio_bytes, websocket)

            elif "text" in message and message["text"]:
                try:
                    ctrl = json.loads(message["text"])
                except json.JSONDecodeError:
                    continue

                msg_type = ctrl.get("type", "")

                if msg_type == "start_session" and role == "operator":
                    t_id = ctrl.get("target_id", target_id or "unknown")
                    t_type = ctrl.get("target_type", "person")
                    s_id = voice_manager.start_session(websocket, t_id, t_type)
                    await voice_manager.broadcast_control(
                        {
                            "type": "session_started",
                            "session_id": s_id,
                            "target_id": t_id,
                            "target_type": t_type,
                        },
                        target="all",
                    )

                elif msg_type == "end_session":
                    s_id = voice_manager.get_session_for_ws(websocket)
                    if s_id:
                        voice_manager.end_session(s_id)
                    await voice_manager.broadcast_control(
                        {"type": "session_ended", "session_id": s_id},
                        target="all",
                    )

                elif msg_type == "ping":
                    await websocket.send_text(json.dumps({"type": "pong"}))

    except WebSocketDisconnect:
        pass
    finally:
        voice_manager.unregister(websocket)
        # Notify other side when operator disconnects
        if role == "operator":
            s_id = voice_manager.get_session_for_ws(websocket)
            await voice_manager.broadcast_control(
                {"type": "operator_disconnected", "session_id": s_id},
                target="drone",
            )


# Singleton
voice_manager = VoiceSessionManager()
