import cv2
import os
import asyncio
from typing import Optional, AsyncGenerator
import base64

class VideoSource:
    def __init__(self, source_path=0): # 0 defaults to the primary webcam
        self.source_path = source_path
        self.cap = None
        self.is_playing = False
        
    def start(self):
        if isinstance(self.source_path, str) and not self.source_path.startswith("http") and not os.path.exists(self.source_path):
            raise FileNotFoundError(f"Video file not found at {self.source_path}")
        self.cap = cv2.VideoCapture(self.source_path)
        if not self.cap.isOpened():
            raise RuntimeError(f"Failed to open video source {self.source_path}")
        self.is_playing = True

    def stop(self):
        self.is_playing = False
        if self.cap:
            self.cap.release()
            
    def read_frame(self):
        if self.cap and self.is_playing:
            ret, frame = self.cap.read()
            return ret, frame
        return False, None

#LIVE_STREAM_URL = "http://10.10.2.31:81/stream"
#LIVE_STREAM_URL = 0
#LIVE_STREAM_URL = 0



class VideoManager:
    def __init__(self):
        self.source = VideoSource(source_path=LIVE_STREAM_URL)
        self.current_frame = None
        self.frame_count = 0
        self.is_running = False
        
    async def process_stream(self) -> AsyncGenerator[tuple, None]:
        try:
            self.source.start()
            self.is_running = True
        except Exception as e:
            print(f"Error starting video source: {e}")
            self.is_running = False
            yield None, None
            return

        while self.is_running:
            ret, frame = self.source.read_frame()
            if ret:
                self.current_frame = frame
                self.frame_count += 1
                
                # Resize for demo WebSocket transmission (reduce bandwidth)
                resized = cv2.resize(frame, (640, 360))
                
                # Encode to JPEG
                _, buffer = cv2.imencode('.jpg', resized, [cv2.IMWRITE_JPEG_QUALITY, 80])
                frame_b64 = base64.b64encode(buffer).decode('utf-8')
                
                yield frame_b64, resized
                
            await asyncio.sleep(1/30) # ~30 FPS
            
    def stop(self):
        self.is_running = False
        self.source.stop()

video_manager = VideoManager()
