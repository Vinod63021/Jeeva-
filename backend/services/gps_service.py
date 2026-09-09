import time
import math

class GPSService:
    def __init__(self):
        # Base coordinates (Kathmandu for example)
        self.base_lat = 27.7172
        self.base_lon = 85.3240
        self.start_time = time.time()
        
    def get_current_location(self):
        """Simulate a drone flying in a slow circular pattern around the base coordinate"""
        elapsed = time.time() - self.start_time
        
        # 1 degree of latitude is roughly 111km. 
        # 0.0001 is roughly 11 meters.
        radius_lat = 0.0005  # ~50m
        radius_lon = 0.0005  # ~50m
        
        # Complete a circle every 120 seconds
        angle = (elapsed / 120.0) * 2 * math.pi
        
        lat_offset = math.sin(angle) * radius_lat
        lon_offset = math.cos(angle) * radius_lon
        
        return {
            "latitude": self.base_lat + lat_offset,
            "longitude": self.base_lon + lon_offset,
            "altitude": 85.0 + math.sin(elapsed/10.0) * 5.0, # Altitude bobbing 80-90m
            "gps_accuracy": 2.5
        }

# Global singleton
gps_service = GPSService()
