# Jeeva - Drone Search & Rescue System

Jeeva is an intelligent drone-based search and rescue application designed for disaster response operations (such as floods). It processes live video feeds from drones (e.g., ESP32-CAM) to detect, track, and locate people in real-time. 

When a person is detected, the system captures high-quality evidence images, records their precise GPS location, and logs their tracking history to assist rescue teams in locating survivors.

## Features
* **Real-time Person Detection**: Uses YOLOv8 to detect and track individuals in live video streams.
* **Evidence Management**: Automatically evaluates image quality (blur, resolution, confidence) to capture and store the best possible photo of each person.
* **Live Map Dashboard**: A Next.js frontend with an interactive split-view dashboard, displaying live drone video, active detections, and a live tracking map (via CartoDB & Leaflet).
* **Location Tracking**: Correlates detections with simulated/live GPS coordinates to pin "Last Seen" locations on the map.
* **Offline Capable**: Uses a local SQLite database (`jeeva_detections.db`) to ensure the system continues recording evidence even without internet connectivity.

## Tech Stack
* **Backend**: Python, FastAPI, Uvicorn, YOLOv8 (Ultralytics), OpenCV, SQLAlchemy (SQLite)
* **Frontend**: TypeScript, Next.js, React, Tailwind CSS, React-Leaflet, WebSockets

---

## How to Run the Application

Follow these steps to manually start both the AI backend and the dashboard frontend.

### 1. Start the Backend (AI & API)
1. Open a new terminal and navigate to the project directory:
   ```bash
   cd path/to/jeeva
   ```
2. Activate the Python virtual environment:
   ```bash
   # On Windows
   .\venv\Scripts\Activate.ps1
   # On macOS/Linux
   source venv/bin/activate
   ```
3. Navigate to the `backend` folder:
   ```bash
   cd backend
   ```
4. Start the FastAPI server:
   ```bash
   uvicorn main:app --host 0.0.0.0 --port 8000 --reload
   ```
   *The backend will now be running at `http://localhost:8000`*

### 2. Start the Frontend (Dashboard)
1. Open a second, separate terminal and navigate to the project directory:
   ```bash
   cd path/to/jeeva
   ```
2. Navigate to the `frontend` folder:
   ```bash
   cd frontend
   ```
3. Install dependencies (if running for the first time):
   ```bash
   npm install
   ```
4. Start the Next.js development server:
   ```bash
   npm run dev
   ```
5. Open your browser and navigate to **`http://localhost:3000`** to view the live dashboard!
