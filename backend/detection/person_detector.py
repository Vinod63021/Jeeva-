from ultralytics import YOLO
import cv2
import numpy as np

class PersonDetector:
    def __init__(self, model_path="yolov8n.pt"):
        # We use YOLOv8 nano for speed in the prototype
        self.model = YOLO(model_path)
        
        # COCO classes we care about
        self.target_classes = [0, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23]
        self.class_names = self.model.names
        
    def detect_and_track(self, frame):
        # Run inference with tracking (persist=True)
        results = self.model.track(frame, classes=self.target_classes, persist=True, verbose=False) 
        
        detections = []
        
        if len(results) > 0 and results[0].boxes is not None:
            boxes = results[0].boxes
            for box in boxes:
                # get coordinates
                x1, y1, x2, y2 = box.xyxy[0].tolist()
                conf = float(box.conf[0])
                cls_id = int(box.cls[0])
                
                track_id = -1
                if box.id is not None:
                    track_id = int(box.id[0])
                
                # We format this as a dictionary
                detections.append({
                    "track_id": track_id,
                    "class": self.class_names[cls_id],
                    "confidence": conf,
                    "bbox": [int(x1), int(y1), int(x2), int(y2)]
                })
                
        return detections

