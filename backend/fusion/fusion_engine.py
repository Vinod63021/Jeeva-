import time

class FusionEngine:
    def __init__(self):
        pass
        
    def evaluate(self, people, floods, damages):
        # Calculate Risk Score (0-100)
        risk_score = 0
        alerts = []
        
        people_count = len(people)
        if people_count > 0:
            risk_score += min(people_count * 10, 20)  # Max +20 for people
            
        flood_present = len(floods) > 0
        if flood_present:
            risk_score += 30
            
        damage_present = len(damages) > 0
        if damage_present:
            risk_score += 20
            
        # Spatial Analysis: Check if person is INSIDE a flood zone or near damage
        # For prototype simplicity, if both person and hazard exist, we assume proximity
        # In a real model we would calculate IoU or distance between bounding boxes
        critical_incident = False
        person_in_water = False
        
        if people_count > 0 and flood_present:
            risk_score += 20
            person_in_water = True
            
            alerts.append({
                "id": f"alert-{int(time.time()*1000)}",
                "severity": "CRITICAL",
                "title": "PERSON IN WATER",
                "timestamp": time.strftime('%H:%M:%S')
            })
            
        if damage_present:
             alerts.append({
                "id": f"alert-{int(time.time()*1000)+1}",
                "severity": "HIGH",
                "title": "VISIBLE DAMAGE DETECTED",
                "timestamp": time.strftime('%H:%M:%S')
            })
            
        if people_count > 0 and damage_present and flood_present:
            risk_score = 100
            critical_incident = True
            alerts.append({
                "id": f"alert-{int(time.time()*1000)+2}",
                "severity": "CRITICAL",
                "title": "CRITICAL INCIDENT: MULTI-HAZARD",
                "timestamp": time.strftime('%H:%M:%S')
            })

        # Normalize score
        risk_score = min(max(risk_score, 0), 100)
        
        return {
            "risk_score": risk_score,
            "alerts": alerts,
            "person_in_water": person_in_water,
            "critical_incident": critical_incident
        }
