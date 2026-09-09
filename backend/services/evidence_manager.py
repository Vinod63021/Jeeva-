import os
import cv2
import json
from datetime import datetime
from database.database import SessionLocal, engine
from database.models import Base, PersonDetection, DetectionHistory, DetectionGroup
from services.gps_service import gps_service
from services.image_quality import calculate_quality_score

# Initialize database tables
Base.metadata.create_all(bind=engine)


class EvidenceManager:
    def __init__(self, data_dir="../data/drone-data/DRONE-01"):
        self.data_dir = data_dir
        if not os.path.exists(self.data_dir):
            os.makedirs(self.data_dir, exist_ok=True)

        self.MIN_CONFIDENCE = 0.70
        self.MIN_QUALITY = 0.65
        self.MIN_BOX_AREA = 1000

    # ─────────────────────────────────────────────────────────────────────────
    # Person evidence
    # ─────────────────────────────────────────────────────────────────────────

    def process_detections(self, frame, detections, scene_report=None):
        """
        Processes YOLO detections to update DB and save evidence images.
        scene_report: optional SceneReport from SceneAnalyzer — provides context labels.
        """
        db = SessionLocal()
        current_gps = gps_service.get_current_location()
        current_time = datetime.utcnow()
        active_ids = []

        # Build context label map from scene report
        context_map = {}
        if scene_report is not None:
            context_map = scene_report.person_context  # {track_id: label}

        try:
            for det in detections:
                if det["class"] != "person" or det["track_id"] == -1:
                    continue

                track_id = det["track_id"]
                conf = det["confidence"]
                x1, y1, x2, y2 = det["bbox"]
                area = (x2 - x1) * (y2 - y1)
                active_ids.append(track_id)

                context_label = context_map.get(track_id, "OPEN_GROUND")

                person = db.query(PersonDetection).filter(
                    PersonDetection.tracking_id == track_id
                ).first()

                if not person:
                    person = PersonDetection(
                        tracking_id=track_id,
                        first_seen_at=current_time,
                        last_seen_at=current_time,
                        latitude=current_gps["latitude"],
                        longitude=current_gps["longitude"],
                        altitude=current_gps["altitude"],
                        gps_accuracy=current_gps["gps_accuracy"],
                        confidence=conf,
                        image_quality=0.0,
                        status="ACTIVE",
                        context_label=context_label,
                        detection_count=1,
                    )
                    db.add(person)
                    db.commit()
                    db.refresh(person)
                else:
                    person.last_seen_at = current_time
                    person.latitude = current_gps["latitude"]
                    person.longitude = current_gps["longitude"]
                    person.altitude = current_gps["altitude"]
                    person.gps_accuracy = current_gps["gps_accuracy"]
                    person.status = "ACTIVE"
                    person.context_label = context_label
                    person.detection_count += 1

                # Add GPS history point
                history = DetectionHistory(
                    tracking_id=track_id,
                    latitude=current_gps["latitude"],
                    longitude=current_gps["longitude"],
                    timestamp=current_time,
                    confidence=conf,
                )
                db.add(history)

                # Evaluate and save best image
                if conf >= self.MIN_CONFIDENCE and area >= self.MIN_BOX_AREA:
                    h, w = frame.shape[:2]
                    crop_x1, crop_y1 = max(0, x1), max(0, y1)
                    crop_x2, crop_y2 = min(w, x2), min(h, y2)
                    cropped_person = frame[crop_y1:crop_y2, crop_x1:crop_x2]
                    quality = calculate_quality_score(cropped_person, conf)

                    if quality >= self.MIN_QUALITY and quality > (person.image_quality or 0.0):
                        date_str = current_time.strftime("%Y-%m-%d")
                        person_dir = os.path.join(self.data_dir, date_str, f"person-{track_id}")
                        os.makedirs(person_dir, exist_ok=True)

                        img_path = os.path.join(person_dir, "best.jpg")
                        thumb_path = os.path.join(person_dir, "thumbnail.jpg")

                        cv2.imwrite(img_path, cropped_person)
                        thumb_h = min(150, cropped_person.shape[0])
                        aspect = cropped_person.shape[1] / cropped_person.shape[0]
                        thumb_w = int(thumb_h * aspect)
                        thumbnail = cv2.resize(cropped_person, (thumb_w, thumb_h))
                        cv2.imwrite(thumb_path, thumbnail)

                        person.best_image_url = f"DRONE-01/{date_str}/person-{track_id}/best.jpg"
                        person.thumbnail_url = f"DRONE-01/{date_str}/person-{track_id}/thumbnail.jpg"
                        person.image_quality = quality
                        person.confidence = conf

                db.commit()

            # Mark persons not in frame as LAST_SEEN (3-second buffer)
            active_persons = db.query(PersonDetection).filter(
                PersonDetection.status == "ACTIVE"
            ).all()
            for p in active_persons:
                if p.tracking_id not in active_ids:
                    time_diff = (current_time - p.last_seen_at).total_seconds()
                    if time_diff > 3.0:
                        p.status = "LAST_SEEN"
            db.commit()

        finally:
            db.close()

    # ─────────────────────────────────────────────────────────────────────────
    # Group evidence
    # ─────────────────────────────────────────────────────────────────────────

    def process_groups(self, group_records):
        """
        Upsert DetectionGroup records from GroupDetector output.
        group_records: list of GroupRecord dataclass instances.
        """
        if not group_records:
            return

        db = SessionLocal()
        current_time = datetime.utcnow()

        try:
            active_group_ids = []

            for rec in group_records:
                active_group_ids.append(rec.group_id)
                existing = db.query(DetectionGroup).filter(
                    DetectionGroup.group_id == rec.group_id
                ).first()

                if not existing:
                    grp = DetectionGroup(
                        group_id=rec.group_id,
                        member_ids=json.dumps(rec.member_ids),
                        count=rec.count,
                        latitude=rec.latitude,
                        longitude=rec.longitude,
                        altitude=rec.altitude,
                        context_label=rec.context_label,
                        priority=rec.priority,
                        status="ACTIVE",
                        drone_id=rec.drone_id,
                        first_seen_at=current_time,
                        last_seen_at=current_time,
                    )
                    db.add(grp)
                else:
                    existing.member_ids = json.dumps(rec.member_ids)
                    existing.count = rec.count
                    existing.latitude = rec.latitude
                    existing.longitude = rec.longitude
                    existing.altitude = rec.altitude
                    existing.context_label = rec.context_label
                    existing.priority = rec.priority
                    existing.status = "ACTIVE"
                    existing.last_seen_at = current_time

            # Mark missing groups as LAST_SEEN
            all_active = db.query(DetectionGroup).filter(
                DetectionGroup.status == "ACTIVE"
            ).all()
            for g in all_active:
                if g.group_id not in active_group_ids:
                    g.status = "LAST_SEEN"

            db.commit()

        finally:
            db.close()


evidence_manager = EvidenceManager()
