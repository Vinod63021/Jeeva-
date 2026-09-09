"""
image_search.py — Image-based person search service for JEEVA.

Primary: face_recognition library (deep learning embeddings, high accuracy).
Fallback: OpenCV ORB feature matching + histogram comparison (no extra install needed).
"""

import os
import cv2
import numpy as np
from typing import List, Dict, Any

# Try to import face_recognition (optional, best accuracy)
try:
    import face_recognition
    FACE_RECOGNITION_AVAILABLE = True
    print("[ImageSearch] face_recognition available — using deep-learning face embeddings.")
except ImportError:
    FACE_RECOGNITION_AVAILABLE = False
    print("[ImageSearch] face_recognition not installed — falling back to OpenCV ORB + histogram matching.")


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _load_image_rgb(path: str) -> np.ndarray | None:
    """Load an image from disk and return as RGB numpy array, or None on failure."""
    img = cv2.imread(path)
    if img is None:
        return None
    return cv2.cvtColor(img, cv2.COLOR_BGR2RGB)


def _encode_face(rgb_image: np.ndarray) -> np.ndarray | None:
    """Return the first face encoding found in `rgb_image`, or None."""
    encodings = face_recognition.face_encodings(rgb_image)
    if encodings:
        return encodings[0]
    return None


def _histogram_score(img_a: np.ndarray, img_b: np.ndarray) -> float:
    """
    Compare two BGR images using colour histogram correlation.
    Returns a value in [0, 1] where 1 = identical.
    """
    score = 0.0
    for channel in range(3):
        hist_a = cv2.calcHist([img_a], [channel], None, [64], [0, 256])
        hist_b = cv2.calcHist([img_b], [channel], None, [64], [0, 256])
        cv2.normalize(hist_a, hist_a)
        cv2.normalize(hist_b, hist_b)
        score += cv2.compareHist(hist_a, hist_b, cv2.HISTCMP_CORREL)
    return max(0.0, score / 3.0)


def _orb_score(img_a: np.ndarray, img_b: np.ndarray) -> float:
    """
    Compare two BGR images using ORB keypoint/descriptor matching.
    Returns a normalised score in [0, 1].
    """
    orb = cv2.ORB_create(nfeatures=500)
    kp_a, des_a = orb.detectAndCompute(img_a, None)
    kp_b, des_b = orb.detectAndCompute(img_b, None)

    if des_a is None or des_b is None or len(des_a) == 0 or len(des_b) == 0:
        return 0.0

    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    matches = bf.match(des_a, des_b)
    if not matches:
        return 0.0

    # Good matches: distance < 50
    good = [m for m in matches if m.distance < 50]
    return min(1.0, len(good) / max(len(kp_a), len(kp_b)))


def _opencv_similarity(img_a_bgr: np.ndarray, img_b_bgr: np.ndarray) -> float:
    """Combine histogram + ORB scores (60/40 weight)."""
    h = _histogram_score(img_a_bgr, img_b_bgr)
    o = _orb_score(img_a_bgr, img_b_bgr)
    return 0.6 * h + 0.4 * o


# ─────────────────────────────────────────────────────────────────────────────
# Main Search Service
# ─────────────────────────────────────────────────────────────────────────────

class ImageSearchService:
    """Compares a query image against all stored person crops and returns ranked matches."""

    def __init__(self, data_dir: str = "../data/drone-data"):
        self.data_dir = data_dir

    # ------------------------------------------------------------------
    # Public API
    # ------------------------------------------------------------------

    def search(
        self,
        query_image_bytes: bytes,
        persons: List[Dict[str, Any]],
        top_k: int = 20,
        min_score: float = 0.10,
    ) -> List[Dict[str, Any]]:
        """
        Args:
            query_image_bytes: Raw bytes of the uploaded query image.
            persons: List of PersonDetection ORM rows (as dicts) from the DB.
            top_k: Maximum number of results to return.
            min_score: Minimum similarity score (0-1) to include in results.

        Returns:
            List of result dicts, sorted descending by match_score.
        """
        # Decode query image
        nparr = np.frombuffer(query_image_bytes, np.uint8)
        query_bgr = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        if query_bgr is None:
            raise ValueError("Could not decode the uploaded image.")

        query_rgb = cv2.cvtColor(query_bgr, cv2.COLOR_BGR2RGB)

        if FACE_RECOGNITION_AVAILABLE:
            return self._search_face(query_rgb, persons, top_k, min_score)
        else:
            return self._search_opencv(query_bgr, persons, top_k, min_score)

    # ------------------------------------------------------------------
    # face_recognition path
    # ------------------------------------------------------------------

    def _search_face(self, query_rgb, persons, top_k, min_score):
        query_enc = _encode_face(query_rgb)

        results = []
        for p in persons:
            best_img_rel = p.get("best_image_url") if isinstance(p, dict) else p.best_image_url
            if not best_img_rel:
                continue

            img_path = os.path.join(self.data_dir, best_img_rel)
            candidate_rgb = _load_image_rgb(img_path)
            if candidate_rgb is None:
                continue

            candidate_enc = _encode_face(candidate_rgb)

            if query_enc is not None and candidate_enc is not None:
                # Face distance → score: 0 distance = 1.0 score
                dist = float(face_recognition.face_distance([candidate_enc], query_enc)[0])
                score = max(0.0, 1.0 - dist)
                method = "face_recognition"
            else:
                # No face detected in one of the images — fall back to visual similarity
                candidate_bgr = cv2.cvtColor(candidate_rgb, cv2.COLOR_RGB2BGR)
                query_bgr = cv2.cvtColor(query_rgb, cv2.COLOR_RGB2BGR)
                score = _opencv_similarity(query_bgr, candidate_bgr) * 0.6  # lower weight
                method = "opencv_fallback"

            if score >= min_score:
                results.append(self._build_result(p, score, method))

        results.sort(key=lambda x: x["match_score"], reverse=True)
        return results[:top_k]

    # ------------------------------------------------------------------
    # OpenCV path
    # ------------------------------------------------------------------

    def _search_opencv(self, query_bgr, persons, top_k, min_score):
        results = []
        for p in persons:
            best_img_rel = p.get("best_image_url") if isinstance(p, dict) else p.best_image_url
            if not best_img_rel:
                continue

            img_path = os.path.join(self.data_dir, best_img_rel)
            candidate_bgr = cv2.imread(img_path)
            if candidate_bgr is None:
                continue

            score = _opencv_similarity(query_bgr, candidate_bgr)

            if score >= min_score:
                results.append(self._build_result(p, score, "opencv"))

        results.sort(key=lambda x: x["match_score"], reverse=True)
        return results[:top_k]

    # ------------------------------------------------------------------
    # Helper
    # ------------------------------------------------------------------

    @staticmethod
    def _build_result(person, score: float, method: str) -> Dict[str, Any]:
        """Normalise a PersonDetection ORM row or dict into a result dict."""
        def _get(obj, attr):
            return obj.get(attr) if isinstance(obj, dict) else getattr(obj, attr, None)

        return {
            "tracking_id": _get(person, "tracking_id"),
            "match_score": round(score, 4),
            "match_confidence": f"{round(score * 100, 1)}%",
            "method": method,
            "status": _get(person, "status"),
            "best_image_url": _get(person, "best_image_url"),
            "thumbnail_url": _get(person, "thumbnail_url"),
            "last_seen_at": str(_get(person, "last_seen_at")),
            "latitude": _get(person, "latitude"),
            "longitude": _get(person, "longitude"),
            "altitude": _get(person, "altitude"),
            "drone_id": _get(person, "drone_id"),
            "detection_count": _get(person, "detection_count"),
            "confidence": _get(person, "confidence"),
        }


# Singleton
image_search_service = ImageSearchService()
