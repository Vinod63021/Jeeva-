class FloodDetector:
    def __init__(self):
        self.is_configured = False # We don't have a real flood model yet

    def detect(self, frame):
        # In a real scenario, this would run a segmentation model and return a mask
        # For the software prototype demo, we return a simulated flood zone covering the bottom 30% of the screen
        
        height, width = frame.shape[:2]
        
        return [{
            "hazard_type": "flood",
            "source": "SIMULATED",
            "coverage_percentage": 30,
            "severity": "HIGH",
            "mask_bbox": [0, int(height * 0.7), width, height] # x1, y1, x2, y2
        }]