import cv2
import numpy as np
import os

output_path = './data/videos/disaster_demo.mp4'
os.makedirs(os.path.dirname(output_path), exist_ok=True)

width, height = 640, 360
fps = 30
duration = 10  # seconds
num_frames = fps * duration

fourcc = cv2.VideoWriter_fourcc(*'mp4v')
out = cv2.VideoWriter(output_path, fourcc, fps, (width, height))

for i in range(num_frames):
    # Create a dark background
    frame = np.zeros((height, width, 3), dtype=np.uint8)
    
    # Add some text
    cv2.putText(frame, "SIMULATED DISASTER FEED", (50, 50), cv2.FONT_HERSHEY_SIMPLEX, 1, (255, 255, 255), 2)
    
    # Draw a moving "person" (circle)
    x = int(50 + (i / num_frames) * (width - 100))
    y = height // 2 + int(np.sin(i * 0.1) * 50)
    cv2.circle(frame, (x, y), 15, (0, 0, 255), -1)
    
    out.write(frame)

out.release()
print("Generated mock video.")
