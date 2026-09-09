"""
group_detector.py — Proximity-based rescue group clustering for JEEVA.

After YOLOv8 detects individual persons, this module:
  1. Clusters nearby bounding boxes into groups using a simple union-find approach.
  2. Assigns stable GROUP-{N} IDs (persists across frames by centroid proximity).
  3. Scores each group's rescue priority (HIGH / MEDIUM / LOW).
  4. Returns GroupRecord objects ready for DB persistence and API serialisation.
"""

import json
import math
from typing import List, Dict, Any, Optional
from dataclasses import dataclass, field
from datetime import datetime

from detection.scene_analyzer import SceneReport


# ─────────────────────────────────────────────────────────────────────────────
# Config
# ─────────────────────────────────────────────────────────────────────────────

# Two person boxes are considered the same group when their centres are within
# this many pixels of each other (at 640×360 resolution).
PROXIMITY_THRESHOLD_PX = 100

# Minimum members to form a named group (solo person stays as a PersonDetection)
MIN_GROUP_SIZE = 2

# Maximum pixel distance for stable group ID re-assignment across frames
GROUP_REUSE_THRESHOLD_PX = 150


# ─────────────────────────────────────────────────────────────────────────────
# Data structures
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class GroupRecord:
    group_id: str
    member_ids: List[int]          # tracking_ids
    count: int
    centroid_x: int                # pixel centroid
    centroid_y: int
    latitude: float
    longitude: float
    altitude: float
    context_label: str             # STRANDED_GROUP / ROOFTOP_GROUP / CROWD / GROUP
    priority: str                  # HIGH / MEDIUM / LOW
    status: str = "ACTIVE"
    drone_id: str = "DRONE-01"
    first_seen_at: Optional[datetime] = None
    last_seen_at: Optional[datetime] = None


# ─────────────────────────────────────────────────────────────────────────────
# Union-Find for proximity clustering
# ─────────────────────────────────────────────────────────────────────────────

def _centre(bbox: List[int]):
    x1, y1, x2, y2 = bbox
    return (x1 + x2) // 2, (y1 + y2) // 2


def _distance(c1, c2) -> float:
    return math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2)


def _cluster_detections(detections: List[Dict]) -> List[List[int]]:
    """
    Returns a list of clusters; each cluster is a list of indices into `detections`.
    Uses simple greedy union-find by bounding-box centre proximity.
    """
    n = len(detections)
    parent = list(range(n))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        parent[find(a)] = find(b)

    centres = [_centre(d["bbox"]) for d in detections]

    for i in range(n):
        for j in range(i + 1, n):
            if _distance(centres[i], centres[j]) <= PROXIMITY_THRESHOLD_PX:
                union(i, j)

    clusters: Dict[int, List[int]] = {}
    for i in range(n):
        root = find(i)
        clusters.setdefault(root, []).append(i)

    return list(clusters.values())


# ─────────────────────────────────────────────────────────────────────────────
# Main GroupDetector
# ─────────────────────────────────────────────────────────────────────────────

class GroupDetector:
    def __init__(self):
        self._group_counter = 0
        # Stable group registry: group_id → last centroid (x, y)
        self._known_groups: Dict[str, tuple] = {}
        # Track which groups were active last frame
        self._last_active_ids: set = set()

    # ── Public API ─────────────────────────────────────────────────────────────

    def detect_groups(
        self,
        person_detections: List[Dict[str, Any]],
        scene_report: SceneReport,
        gps: Dict[str, float],
    ) -> List[GroupRecord]:
        """
        Args:
            person_detections: Output from PersonDetector.detect_and_track()
            scene_report:      Output from SceneAnalyzer.analyze()
            gps:               Current drone GPS {latitude, longitude, altitude}

        Returns:
            List of GroupRecord objects (only groups with ≥ MIN_GROUP_SIZE members).
        """
        # Filter to tracked persons only
        persons = [d for d in person_detections
                   if d["class"] == "person" and d["track_id"] != -1]

        if len(persons) < MIN_GROUP_SIZE:
            self._last_active_ids = set()
            return []

        clusters = _cluster_detections(persons)
        now = datetime.utcnow()
        records: List[GroupRecord] = []
        active_ids: set = set()

        for cluster_indices in clusters:
            if len(cluster_indices) < MIN_GROUP_SIZE:
                continue

            members = [persons[i] for i in cluster_indices]
            member_ids = [m["track_id"] for m in members]

            # Compute centroid
            centres = [_centre(m["bbox"]) for m in members]
            cx = int(sum(c[0] for c in centres) / len(centres))
            cy = int(sum(c[1] for c in centres) / len(centres))

            # Assign or reuse a stable group ID
            group_id = self._assign_group_id(cx, cy, now)
            active_ids.add(group_id)

            # Context label from scene report
            context_label = self._context_label(member_ids, scene_report)

            # Priority
            priority = self._priority(context_label, len(member_ids))

            record = GroupRecord(
                group_id=group_id,
                member_ids=member_ids,
                count=len(member_ids),
                centroid_x=cx,
                centroid_y=cy,
                latitude=gps["latitude"],
                longitude=gps["longitude"],
                altitude=gps["altitude"],
                context_label=context_label,
                priority=priority,
                last_seen_at=now,
            )
            records.append(record)

        self._last_active_ids = active_ids
        return records

    # ── Helpers ────────────────────────────────────────────────────────────────

    def _assign_group_id(self, cx: int, cy: int, now: datetime) -> str:
        """
        Tries to reuse a known group ID whose centroid is close to (cx, cy).
        Creates a new GROUP-{N} if no match is found.
        """
        best_id = None
        best_dist = float("inf")

        for gid, (gx, gy) in self._known_groups.items():
            dist = _distance((cx, cy), (gx, gy))
            if dist < GROUP_REUSE_THRESHOLD_PX and dist < best_dist:
                best_dist = dist
                best_id = gid

        if best_id:
            self._known_groups[best_id] = (cx, cy)   # update centroid
            return best_id

        # New group
        self._group_counter += 1
        new_id = f"GROUP-{self._group_counter:02d}"
        self._known_groups[new_id] = (cx, cy)
        return new_id

    @staticmethod
    def _context_label(member_ids: List[int], scene_report: SceneReport) -> str:
        """Derive group context from its members' individual context labels."""
        labels = [scene_report.person_context.get(tid, "OPEN_GROUND")
                  for tid in member_ids]

        if any(l == "ROOFTOP_STRANDED" for l in labels):
            return "ROOFTOP_GROUP"
        if any(l == "SURROUNDED_BY_WATER" for l in labels):
            return "STRANDED_GROUP"
        if len(member_ids) >= 5:
            return "CROWD"
        return "GROUP"

    @staticmethod
    def _priority(context_label: str, count: int) -> str:
        """Score rescue priority."""
        if context_label in ("STRANDED_GROUP", "ROOFTOP_GROUP"):
            return "HIGH"
        if count >= 4:
            return "HIGH"
        if count >= 2:
            return "MEDIUM"
        return "LOW"


# Singleton
group_detector = GroupDetector()
