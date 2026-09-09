class DamageDetector:
    def __init__(self):
        self.is_configured = False # No real building damage model available

    def detect(self, frame):
        # In a real scenario, this would use a custom trained YOLO model for building damage
        # For the prototype demo, we return a simulated damaged building on the right side of the screen
        
        height, width = frame.shape[:2]
        
        return [{
            "building_id": 4,
            "damage_type": "partial_collapse",
            "confidence": 0.87,
            "severity": "HIGH",
            "source": "SIMULATED",
            "bbox": [int(width * 0.7), int(height * 0.3), int(width * 0.9), int(height * 0.6)] # x1, y1, x2, y2
        }]
