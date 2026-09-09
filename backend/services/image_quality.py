import cv2
import numpy as np

def calculate_quality_score(cropped_img, confidence):
    """
    Calculates a quality score from 0.0 to 1.0 for a cropped image of a person.
    """
    if cropped_img is None or cropped_img.size == 0:
        return 0.0

    height, width = cropped_img.shape[:2]
    
    # 1. Resolution Score (up to 0.4)
    # Assume 150x300 is an excellent resolution for a person
    target_area = 150 * 300
    area = width * height
    res_score = min(area / target_area, 1.0) * 0.4
    
    # 2. Sharpness Score using Laplacian Variance (up to 0.3)
    gray = cv2.cvtColor(cropped_img, cv2.COLOR_BGR2GRAY)
    variance = cv2.Laplacian(gray, cv2.CV_64F).var()
    # Assume variance > 100 is perfectly sharp (thresholds vary by camera)
    sharpness_score = min(variance / 100.0, 1.0) * 0.3
    
    # 3. Confidence Score (up to 0.3)
    conf_score = min(confidence, 1.0) * 0.3
    
    total_score = res_score + sharpness_score + conf_score
    return total_score
