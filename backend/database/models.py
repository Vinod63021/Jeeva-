from sqlalchemy import Column, Integer, String, Float, DateTime, Text
from datetime import datetime
from database.database import Base

class PersonDetection(Base):
    __tablename__ = "person_detections"

    id = Column(Integer, primary_key=True, index=True)
    tracking_id = Column(Integer, index=True, unique=True)
    best_image_url = Column(String, nullable=True)
    thumbnail_url = Column(String, nullable=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    altitude = Column(Float, nullable=True)
    gps_accuracy = Column(Float, nullable=True)
    first_seen_at = Column(DateTime, default=datetime.utcnow)
    last_seen_at = Column(DateTime, default=datetime.utcnow)
    detection_count = Column(Integer, default=1)
    confidence = Column(Float, nullable=True)
    image_quality = Column(Float, nullable=True)
    drone_id = Column(String, default="DRONE-01")
    status = Column(String, default="ACTIVE")
    context_label = Column(String, default="OPEN_GROUND")   # ROOFTOP_STRANDED / SURROUNDED_BY_WATER / OPEN_GROUND
    group_id = Column(String, nullable=True)                 # e.g. "GROUP-04"
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)


class DetectionHistory(Base):
    __tablename__ = "detection_history"

    id = Column(Integer, primary_key=True, index=True)
    tracking_id = Column(Integer, index=True)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    timestamp = Column(DateTime, default=datetime.utcnow)
    confidence = Column(Float, nullable=True)


class DetectionGroup(Base):
    """A cluster of nearby persons treated as a single rescue target."""
    __tablename__ = "detection_groups"

    id = Column(Integer, primary_key=True, index=True)
    group_id = Column(String, index=True, unique=True)       # "GROUP-01"
    member_ids = Column(Text, default="")                    # JSON list: "[3,7,8]"
    count = Column(Integer, default=1)
    latitude = Column(Float, nullable=True)
    longitude = Column(Float, nullable=True)
    altitude = Column(Float, nullable=True)
    context_label = Column(String, default="STRANDED_GROUP") # STRANDED_GROUP / CROWD / ROOFTOP_GROUP
    priority = Column(String, default="MEDIUM")              # HIGH / MEDIUM / LOW
    status = Column(String, default="ACTIVE")                # ACTIVE / LAST_SEEN
    drone_id = Column(String, default="DRONE-01")
    first_seen_at = Column(DateTime, default=datetime.utcnow)
    last_seen_at = Column(DateTime, default=datetime.utcnow)


class VoiceSession(Base):
    """Log of voice communication sessions between operators and detected persons."""
    __tablename__ = "voice_sessions"

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(String, unique=True, index=True)
    target_id = Column(String, nullable=True)    # tracking_id or group_id
    target_type = Column(String, default="person")  # person / group
    operator_id = Column(String, default="OPS-01")
    status = Column(String, default="ACTIVE")    # ACTIVE / ENDED
    started_at = Column(DateTime, default=datetime.utcnow)
    ended_at = Column(DateTime, nullable=True)
    duration_seconds = Column(Float, nullable=True)
