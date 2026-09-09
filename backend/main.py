from fastapi import FastAPI, WebSocket, WebSocketDisconnect, UploadFile, File, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from typing import Optional

from api.video_manager import video_manager
from api.voice_manager import voice_manager, handle_voice_websocket
from detection.person_detector import PersonDetector
from detection.scene_analyzer import scene_analyzer
from detection.group_detector import group_detector
from fusion.fusion_engine import FusionEngine
from services.evidence_manager import evidence_manager
from services.image_search import image_search_service
from database.database import SessionLocal
from database.models import PersonDetection, DetectionHistory, DetectionGroup, VoiceSession, Base
from database.database import engine
from fastapi.staticfiles import StaticFiles
import time
import csv
import io
import json
import os

# Ensure all tables exist (including new ones)
Base.metadata.create_all(bind=engine)

app = FastAPI(title="JEEVA Disaster Intelligence API")

# Initialize models
person_detector = PersonDetector()
fusion_engine = FusionEngine()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static drone data directory for serving images
os.makedirs("../data/drone-data", exist_ok=True)
app.mount("/images", StaticFiles(directory="../data/drone-data"), name="images")


# ─────────────────────────────────────────────────────────────────────────────
# Status
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/api/status")
async def get_status():
    return {
        "ai_engine": "ONLINE",
        "scene_analyzer": "ONLINE",
        "group_detector": "ONLINE",
        "voice_channels": {
            "operators": voice_manager.operator_count,
            "drones": voice_manager.drone_count,
            "active_sessions": len(voice_manager.get_active_sessions()),
        },
        "timestamp": time.time(),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Persons
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/api/persons")
async def get_persons():
    db = SessionLocal()
    try:
        persons = db.query(PersonDetection).order_by(PersonDetection.last_seen_at.desc()).all()
        return persons
    finally:
        db.close()


@app.get("/api/persons/{tracking_id}/history")
async def get_person_history(tracking_id: int):
    db = SessionLocal()
    try:
        history = (
            db.query(DetectionHistory)
            .filter(DetectionHistory.tracking_id == tracking_id)
            .order_by(DetectionHistory.timestamp.asc())
            .all()
        )
        return history
    finally:
        db.close()


# ─────────────────────────────────────────────────────────────────────────────
# Groups
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/api/groups")
async def get_groups():
    """Return all rescue groups currently tracked."""
    db = SessionLocal()
    try:
        groups = (
            db.query(DetectionGroup)
            .order_by(DetectionGroup.last_seen_at.desc())
            .all()
        )
        result = []
        for g in groups:
            result.append({
                "group_id": g.group_id,
                "member_ids": json.loads(g.member_ids) if g.member_ids else [],
                "count": g.count,
                "latitude": g.latitude,
                "longitude": g.longitude,
                "altitude": g.altitude,
                "context_label": g.context_label,
                "priority": g.priority,
                "status": g.status,
                "drone_id": g.drone_id,
                "first_seen_at": g.first_seen_at.isoformat() if g.first_seen_at else None,
                "last_seen_at": g.last_seen_at.isoformat() if g.last_seen_at else None,
            })
        return result
    finally:
        db.close()


# ─────────────────────────────────────────────────────────────────────────────
# Scene status
# ─────────────────────────────────────────────────────────────────────────────

# Cache the latest scene report for polling
_latest_scene: dict = {
    "water_coverage_pct": 0.0,
    "road_status": "UNKNOWN",
    "accessible_routes": 0,
    "blocked_routes": 0,
    "high_priority_zones": 0,
    "flood_zones": [],
    "landing_zones": [],
    "stranded_in_water": 0,
    "rooftop_persons": 0,
}


@app.get("/api/scene/status")
async def get_scene_status():
    """Return the latest scene analysis results (water coverage, road status, zones)."""
    return _latest_scene


# ─────────────────────────────────────────────────────────────────────────────
# Image-based person search
# ─────────────────────────────────────────────────────────────────────────────

@app.post("/api/search-by-image")
async def search_by_image(image: UploadFile = File(...)):
    """Upload a photo to find visually matching persons in the detection database."""
    if not image.content_type or not image.content_type.startswith("image/"):
        raise HTTPException(status_code=400, detail="Uploaded file must be an image.")

    image_bytes = await image.read()
    if len(image_bytes) == 0:
        raise HTTPException(status_code=400, detail="Uploaded image is empty.")

    db = SessionLocal()
    try:
        persons = db.query(PersonDetection).all()
        persons_data = [
            {
                "tracking_id": p.tracking_id,
                "best_image_url": p.best_image_url,
                "thumbnail_url": p.thumbnail_url,
                "status": p.status,
                "last_seen_at": p.last_seen_at,
                "latitude": p.latitude,
                "longitude": p.longitude,
                "altitude": p.altitude,
                "drone_id": p.drone_id,
                "detection_count": p.detection_count,
                "confidence": p.confidence,
            }
            for p in persons
        ]
    finally:
        db.close()

    try:
        results = image_search_service.search(image_bytes, persons_data)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))

    return {"matches": results, "total": len(results)}


# ─────────────────────────────────────────────────────────────────────────────
# Reports / CSV export
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/api/report/export")
async def export_report():
    """Download all person detection records as a CSV file."""
    db = SessionLocal()
    try:
        persons = db.query(PersonDetection).order_by(PersonDetection.last_seen_at.desc()).all()

        output = io.StringIO()
        writer = csv.writer(output)
        writer.writerow([
            "tracking_id", "status", "context_label", "group_id", "drone_id",
            "latitude", "longitude", "altitude", "gps_accuracy",
            "confidence", "image_quality", "detection_count",
            "first_seen_at", "last_seen_at",
        ])
        for p in persons:
            writer.writerow([
                p.tracking_id, p.status,
                getattr(p, "context_label", ""),
                getattr(p, "group_id", ""),
                p.drone_id,
                p.latitude, p.longitude, p.altitude, p.gps_accuracy,
                round(p.confidence * 100, 1) if p.confidence else "",
                round(p.image_quality * 100, 1) if p.image_quality else "",
                p.detection_count,
                p.first_seen_at, p.last_seen_at,
            ])

        output.seek(0)
        return StreamingResponse(
            iter([output.getvalue()]),
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=jeeva_report.csv"},
        )
    finally:
        db.close()


# ─────────────────────────────────────────────────────────────────────────────
# Rescue commands
# ─────────────────────────────────────────────────────────────────────────────

@app.post("/api/rescue/release")
async def rescue_release():
    return {
        "status": "COMMAND_SENT",
        "target": "DETECTED_PERSON",
        "timestamp": time.time(),
    }


@app.post("/api/rescue/dispatch")
async def rescue_dispatch(target_id: str, target_type: str = "person"):
    """Dispatch a rescue team to a person or group location."""
    return {
        "status": "DISPATCHED",
        "target_id": target_id,
        "target_type": target_type,
        "team": "RESCUE-ALPHA",
        "eta_minutes": 8,
        "timestamp": time.time(),
    }


# ─────────────────────────────────────────────────────────────────────────────
# Voice sessions API
# ─────────────────────────────────────────────────────────────────────────────

@app.get("/api/voice/sessions")
async def get_voice_sessions():
    return {"sessions": voice_manager.get_active_sessions()}


# ─────────────────────────────────────────────────────────────────────────────
# WebSocket — live video + AI events
# ─────────────────────────────────────────────────────────────────────────────

@app.websocket("/ws/events")
async def websocket_endpoint(websocket: WebSocket):
    await websocket.accept()
    global _latest_scene
    try:
        async for frame_b64, frame in video_manager.process_stream():
            if frame_b64 is None:
                continue

            # ── AI Pipeline ────────────────────────────────────────────────
            people = person_detector.detect_and_track(frame)

            # ── Scene analysis ─────────────────────────────────────────────
            scene_report = scene_analyzer.analyze(frame, people)
            _latest_scene = {
                "water_coverage_pct": scene_report.water_coverage_pct,
                "road_status": scene_report.road_status,
                "accessible_routes": scene_report.accessible_routes,
                "blocked_routes": scene_report.blocked_routes,
                "high_priority_zones": scene_report.high_priority_zones,
                "flood_zones": scene_report.flood_zones,
                "landing_zones": scene_report.landing_zones,
                "stranded_in_water": scene_report.stranded_in_water,
                "rooftop_persons": scene_report.rooftop_persons,
            }

            # ── Group detection ────────────────────────────────────────────
            from services.gps_service import gps_service
            current_gps = gps_service.get_current_location()
            groups = group_detector.detect_groups(people, scene_report, current_gps)

            # ── Evidence manager ───────────────────────────────────────────
            evidence_manager.process_detections(frame, people, scene_report)
            evidence_manager.process_groups(groups)

            # ── Risk fusion ────────────────────────────────────────────────
            fusion_result = fusion_engine.evaluate(people, scene_report.flood_zones, [])

            # ── Serialise groups for WebSocket ─────────────────────────────
            groups_payload = [
                {
                    "group_id": g.group_id,
                    "member_ids": g.member_ids,
                    "count": g.count,
                    "latitude": g.latitude,
                    "longitude": g.longitude,
                    "context_label": g.context_label,
                    "priority": g.priority,
                }
                for g in groups
            ]

            event = {
                "type": "detection_update",
                "timestamp": time.time(),
                "frame": frame_b64,
                "people": people,
                "groups": groups_payload,
                "scene": _latest_scene,
                "fusion": fusion_result,
                "alerts": fusion_result.get("alerts", []),
                "buildings": [],
                "damage": [],
                "flood": scene_report.flood_zones,
            }
            await websocket.send_json(event)

    except WebSocketDisconnect:
        print("Client disconnected")
    finally:
        video_manager.stop()


# ─────────────────────────────────────────────────────────────────────────────
# WebSocket — two-way voice communication
# ─────────────────────────────────────────────────────────────────────────────

@app.websocket("/ws/voice")
async def voice_endpoint(
    websocket: WebSocket,
    role: str = Query(default="operator"),
    target_id: Optional[str] = Query(default=None),
):
    """
    Voice relay WebSocket.
    Connect as: ws://localhost:8000/ws/voice?role=operator&target_id=3
    Or drone:   ws://localhost:8000/ws/voice?role=drone
    """
    await handle_voice_websocket(websocket, role, target_id, voice_manager)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
