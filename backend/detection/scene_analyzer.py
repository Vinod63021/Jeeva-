"""
scene_analyzer.py — Context-aware scene understanding for JEEVA.

Analyses every video frame to produce a SceneReport containing:
  - Water/flood zone detection (OpenCV HSV colour segmentation)
  - Road status (CLEAR / PARTIALLY_FLOODED / BLOCKED)
  - Potential landing zones
  - Per-person context labels (ROOFTOP_STRANDED / SURROUNDED_BY_WATER / OPEN_GROUND)
  - Structured hazard zones for the tactical map overlay

No additional AI model is required — runs on CPU in real-time using classic CV.
"""

import cv2
import numpy as np
from typing import List, Dict, Any, Tuple
from dataclasses import dataclass, field


# ─────────────────────────────────────────────────────────────────────────────
# Data structures
# ─────────────────────────────────────────────────────────────────────────────

@dataclass
class FloodZone:
    bbox: List[int]          # [x1, y1, x2, y2] in frame pixels
    coverage_pct: float      # 0–100 % of that region covered by water pixels
    severity: str            # LOW / MEDIUM / HIGH / CRITICAL


@dataclass
class LandingZone:
    bbox: List[int]
    confidence: float        # 0–1


@dataclass
class SceneReport:
    # Overall frame-level metrics
    water_coverage_pct: float = 0.0
    road_status: str = "UNKNOWN"       # CLEAR / PARTIALLY_FLOODED / BLOCKED
    accessible_routes: int = 0
    blocked_routes: int = 0

    # Detected zones (for map overlay)
    flood_zones: List[Dict] = field(default_factory=list)
    landing_zones: List[Dict] = field(default_factory=list)

    # Per-person context labels  {tracking_id: label}
    person_context: Dict[int, str] = field(default_factory=dict)

    # Counts for dashboard metrics
    high_priority_zones: int = 0
    stranded_in_water: int = 0
    rooftop_persons: int = 0


# ─────────────────────────────────────────────────────────────────────────────
# HSV colour ranges for water/flood detection
# ─────────────────────────────────────────────────────────────────────────────

# Clear blue water (rivers, lakes)
WATER_BLUE_LOWER = np.array([90, 40, 40])
WATER_BLUE_UPPER = np.array([130, 255, 255])

# Muddy brown flood water
WATER_BROWN_LOWER = np.array([10, 30, 30])
WATER_BROWN_UPPER = np.array([25, 200, 180])

# Dark grey flood water (overcast)
WATER_GREY_LOWER = np.array([0, 0, 40])
WATER_GREY_UPPER = np.array([180, 30, 120])


def _water_mask(frame_bgr: np.ndarray) -> np.ndarray:
    """Return a binary mask of water pixels using HSV colour thresholding."""
    hsv = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2HSV)

    mask_blue  = cv2.inRange(hsv, WATER_BLUE_LOWER,  WATER_BLUE_UPPER)
    mask_brown = cv2.inRange(hsv, WATER_BROWN_LOWER, WATER_BROWN_UPPER)
    mask_grey  = cv2.inRange(hsv, WATER_GREY_LOWER,  WATER_GREY_UPPER)

    combined = cv2.bitwise_or(mask_blue, mask_brown)
    combined = cv2.bitwise_or(combined, mask_grey)

    # Morphological cleanup to remove noise
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    combined = cv2.morphologyEx(combined, cv2.MORPH_OPEN,  kernel, iterations=2)
    combined = cv2.morphologyEx(combined, cv2.MORPH_CLOSE, kernel, iterations=2)

    return combined


def _road_status(water_coverage_pct: float) -> Tuple[str, int, int]:
    """Derive road status and route counts from water coverage percentage."""
    if water_coverage_pct < 10:
        return "CLEAR", 4, 0
    elif water_coverage_pct < 30:
        return "PARTIALLY_FLOODED", 2, 2
    elif water_coverage_pct < 55:
        return "MOSTLY_FLOODED", 1, 4
    else:
        return "BLOCKED", 0, 5


def _severity(coverage_pct: float) -> str:
    if coverage_pct >= 60:
        return "CRITICAL"
    if coverage_pct >= 40:
        return "HIGH"
    if coverage_pct >= 20:
        return "MEDIUM"
    return "LOW"


def _bbox_water_coverage(mask: np.ndarray, x1: int, y1: int, x2: int, y2: int) -> float:
    """% of pixels inside a bounding box that are water pixels."""
    region = mask[y1:y2, x1:x2]
    if region.size == 0:
        return 0.0
    return float(np.sum(region > 0)) / region.size * 100.0


# ─────────────────────────────────────────────────────────────────────────────
# Main Analyser
# ─────────────────────────────────────────────────────────────────────────────

class SceneAnalyzer:
    """
    Runs context analysis on a frame alongside YOLO person detections.
    Returns a SceneReport used by GroupDetector, FusionEngine, and the API.
    """

    def analyze(
        self,
        frame: np.ndarray,
        person_detections: List[Dict[str, Any]],
    ) -> SceneReport:
        """
        Args:
            frame: BGR frame from the drone camera.
            person_detections: List of YOLO detection dicts
                               [{track_id, class, confidence, bbox}, …]

        Returns:
            SceneReport with all context fields populated.
        """
        report = SceneReport()
        h, w = frame.shape[:2]

        # ── 1. Water mask ─────────────────────────────────────────────────────
        water_mask = _water_mask(frame)
        total_pixels = h * w
        water_pixels = int(np.sum(water_mask > 0))
        report.water_coverage_pct = round(water_pixels / total_pixels * 100, 1)

        # ── 2. Flood zones (divide frame into thirds, analyse each) ───────────
        for col_i, (fx1, fx2) in enumerate([(0, w//3), (w//3, 2*w//3), (2*w//3, w)]):
            region_mask = water_mask[:, fx1:fx2]
            region_pixels = region_mask.size
            if region_pixels == 0:
                continue
            zone_coverage = float(np.sum(region_mask > 0)) / region_pixels * 100.0
            if zone_coverage > 15:
                report.flood_zones.append({
                    "bbox": [fx1, 0, fx2, h],
                    "coverage_pct": round(zone_coverage, 1),
                    "severity": _severity(zone_coverage),
                    "zone_id": f"FZ-{col_i+1}",
                })

        # High-priority zones = CRITICAL or HIGH flood zones
        report.high_priority_zones = sum(
            1 for z in report.flood_zones if z["severity"] in ("CRITICAL", "HIGH")
        )

        # ── 3. Road status ───────────────────────────────────────────────────
        road_status, acc, blocked = _road_status(report.water_coverage_pct)
        report.road_status = road_status
        report.accessible_routes = acc
        report.blocked_routes    = blocked

        # ── 4. Landing zone candidates (large dry areas in the frame) ─────────
        dry_mask = cv2.bitwise_not(water_mask)
        contours, _ = cv2.findContours(dry_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        for cnt in contours:
            area = cv2.contourArea(cnt)
            if area < (w * h * 0.06):   # must cover at least 6% of frame
                continue
            x, y, cw, ch = cv2.boundingRect(cnt)
            # Prefer roughly flat/rectangular zones (aspect ratio 1:1 to 4:1)
            aspect = max(cw, ch) / max(min(cw, ch), 1)
            if aspect > 5:
                continue
            confidence = min(1.0, area / (w * h * 0.25))
            report.landing_zones.append({
                "bbox": [x, y, x + cw, y + ch],
                "confidence": round(confidence, 2),
                "zone_id": f"LZ-{len(report.landing_zones)+1}",
            })
            if len(report.landing_zones) >= 3:
                break

        # ── 5. Per-person context ──────────────────────────────────────────────
        for det in person_detections:
            if det["class"] != "person" or det["track_id"] == -1:
                continue

            track_id = det["track_id"]
            x1, y1, x2, y2 = det["bbox"]
            cx = (x1 + x2) // 2
            cy = (y1 + y2) // 2

            # How much water is directly below the person?
            below_y1 = min(y2, h - 1)
            below_y2 = min(y2 + int(h * 0.15), h)
            water_below = _bbox_water_coverage(water_mask, x1, below_y1, x2, below_y2)

            # How much water surrounds the person?
            pad = 40
            surround_x1 = max(0, x1 - pad)
            surround_y1 = max(0, y1 - pad)
            surround_x2 = min(w, x2 + pad)
            surround_y2 = min(h, y2 + pad)
            water_surround = _bbox_water_coverage(water_mask, surround_x1, surround_y1, surround_x2, surround_y2)

            # Rooftop: person in upper 40% of frame AND significant water below
            is_upper_frame = cy < h * 0.40
            has_water_below = water_below > 25

            if is_upper_frame and has_water_below:
                label = "ROOFTOP_STRANDED"
                report.rooftop_persons += 1
            elif water_surround > 30:
                label = "SURROUNDED_BY_WATER"
                report.stranded_in_water += 1
            else:
                label = "OPEN_GROUND"

            report.person_context[track_id] = label

        return report


# Singleton
scene_analyzer = SceneAnalyzer()
