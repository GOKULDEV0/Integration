import logging
import json
import re
import difflib  # Standard library for comparison
from typing import BinaryIO, Dict, Any, Optional, Set
from sqlalchemy.orm import Session
from datetime import datetime

# Import extractor
from app.luboil_pdf_extractor import extract_lube_oil_report_data

# Import models
from app.models import VesselInfo
from app.luboil_model import LuboilReport, LuboilSample, LuboilEquipmentType, LuboilNameMapping

logger = logging.getLogger(__name__)

# --- SMART MATCHING HELPERS ---

def extract_numbers(text: str) -> Set[str]:
    """Extracts all numbers from a string to ensure strict matching of Unit IDs."""
    return set(re.findall(r'\d+', text))

def calculate_token_similarity(str1: str, str2: str) -> float:
    """
    Calculates similarity based on shared words.
    Helps when words are reordered (e.g. 'Steering Gear No.1' vs 'Steering Gear - System No.1')
    """
    # Normalize: lowercase, remove non-alphanumeric, split into set of words
    def tokenize(s):
        s = re.sub(r'[^\w\s]', '', s.lower())
        return set(s.split())

    tokens1 = tokenize(str1)
    tokens2 = tokenize(str2)
    
    if not tokens1 or not tokens2:
        return 0.0
        
    intersection = tokens1.intersection(tokens2)
    union = tokens1.union(tokens2)
    
    return len(intersection) / len(union)

def find_smart_match(target_name: str, candidates: Dict[str, str]) -> Optional[str]:
    """
    Finds the best matching equipment code using fuzzy logic.
    candidates: Dict { "UI Label": "CODE" }
    """
    best_code = None
    highest_score = 0.0
    
    target_clean = target_name.lower().strip()
    target_nums = extract_numbers(target_name)

    for ui_label, code in candidates.items():
        candidate_clean = ui_label.lower()
        candidate_nums = extract_numbers(ui_label)

        # 🛑 CRITICAL RULE: Numbers must match exactly.
        # This prevents "Aux Engine 1" from matching "Aux Engine 2"
        # Only skip if both strings actually contain numbers.
        if target_nums or candidate_nums:
            if target_nums != candidate_nums:
                continue 

        # 1. Structural Similarity (difflib) - Good for typos/truncation
        # e.g. "HPS Before fine" vs "HPS Before fine Filter"
        seq_score = difflib.SequenceMatcher(None, target_clean, candidate_clean).ratio()

        # 2. Word Overlap (Jaccard) - Good for reordering
        # e.g. "Steering Gear No.1" vs "Steering Gear System No.1"
        token_score = calculate_token_similarity(target_name, ui_label)

        # Take the best of both worlds
        final_score = max(seq_score, token_score)

        # Threshold: 0.8 (80% similarity) is usually safe
        if final_score > 0.8 and final_score > highest_score:
            highest_score = final_score
            best_code = code

    if best_code:
        logger.info(f"   ✅ Smart Match: '{target_name}' mapped to '{best_code}' (Score: {highest_score:.2f})")
    
    return best_code

# --- MAIN PROCESSOR ---

def save_luboil_report(
    pdf_file_stream: BinaryIO, 
    filename: str, 
    session: Session
) -> Dict[str, Any]:
    
    # 1. EXTRACT DATA
    try:
        extracted_data = extract_lube_oil_report_data(pdf_file_stream)
    except Exception as e:
        logger.error(f"Extraction failed for {filename}: {e}")
        raise ValueError("Failed to parse PDF structure.")

    meta = extracted_data.get('metadata', {})
    vessel_name_extracted = meta.get('vessel_name')
    report_date_str = meta.get('report_date')

    if not vessel_name_extracted or not report_date_str:
        raise ValueError("Missing Vessel Name or Date in report.")

    # 2. FIND VESSEL
    vessel = session.query(VesselInfo).filter(
        VesselInfo.vessel_name.ilike(f"%{vessel_name_extracted}%")
    ).first()

    if not vessel:
        clean_vessel_name = vessel_name_extracted.split('-')[0].strip()
        vessel = session.query(VesselInfo).filter(
            VesselInfo.vessel_name.ilike(f"%{clean_vessel_name}%")
        ).first()

    if not vessel:
        raise ValueError(f"Vessel '{vessel_name_extracted}' not registered.")

    logger.info(f"Matched Vessel: {vessel.vessel_name} (IMO: {vessel.imo_number})")

    # 3. PREPARE MASTER LIST FOR MATCHING
    # Fetch all equipment types from DB to compare against
    all_equipment = session.query(LuboilEquipmentType).all()
    # Create Dict: { "Main Engine - System": "ME.SYS", ... }
    equipment_candidates = {eq.ui_label: eq.code for eq in all_equipment}

    # 4. HANDLE REPORT HEADER
    existing_report = session.query(LuboilReport).filter(
        LuboilReport.imo_number == vessel.imo_number,
        LuboilReport.report_date == report_date_str
    ).first()

    if existing_report:
        logger.info(f"Overwriting existing report for {report_date_str}")
        session.query(LuboilSample).filter(LuboilSample.report_id == existing_report.report_id).delete()
        report = existing_report
        report.full_json_data = extracted_data
    else:
        report = LuboilReport(
            imo_number=vessel.imo_number,
            file_name=filename,
            lab_name=meta.get('lab_name', 'Shell LubeAnalyst'),
            report_date=report_date_str,
            full_json_data=extracted_data
        )
        session.add(report)
        session.flush()

    # 5. SAVE CHILD SAMPLES
    machineries = extracted_data.get('machineries', [])
    samples_to_add = []

    for machine in machineries:
        raw_name = machine.get("name", "").strip()
        
        # Step A: Remove Vessel Suffix (e.g. " - 940095 OZELLAR...")
        # Matches " - " followed by digits until the end
        clean_name = re.sub(r'\s+-\s+\d+.*$', '', raw_name).strip()

        # Step B: Find Equipment Code using Smart Match
        # First, try Mapping Table (Historical overrides)
        mapping = session.query(LuboilNameMapping).filter(
            LuboilNameMapping.lab_raw_string == clean_name
        ).first()

        if mapping:
            equipment_code = mapping.equipment_code
        else:
            # Fallback to Smart Fuzzy Matching
            equipment_code = find_smart_match(clean_name, equipment_candidates)
            
            # Optional: Save this match to Mapping Table for future speed
            if equipment_code:
                try:
                    new_map = LuboilNameMapping(lab_raw_string=clean_name, equipment_code=equipment_code)
                    session.add(new_map)
                    session.flush() 
                except:
                    session.rollback() # Ignore duplicate errors

        if not equipment_code:
            logger.warning(f"⚠️ UNMATCHED MACHINERY: '{clean_name}' (Raw: '{raw_name}')")

        # Save Sample
        m_sample_info = machine.get('sample_info', {})
        sample_date = m_sample_info.get('date') or report_date_str

        chem = machine.get('chemistry', {})
        
        sample = LuboilSample(
            report_id=report.report_id,
            machinery_name=clean_name,      # Store clean name for UI
            equipment_code=equipment_code,  # Link to Config
            sample_number=m_sample_info.get('number'),
            sample_date=sample_date,
            status=machine.get('status', 'Unknown'),
            equipment_hours=m_sample_info.get('hours_equipment'),
            viscosity_100c=chem.get('physical', {}).get('viscosity_100c'),
            water_content_pct=chem.get('contamination', {}).get('water_pct'),
            
            # 🔥 CHANGED: Explicitly set Officer Remarks to None.
            # We do NOT want to auto-populate the diagnosis text here.
            officer_remarks=None 
            # officer_remarks=machine.get('diagnosis') # <--- Logic Removed
        )
        samples_to_add.append(sample)

    if samples_to_add:
        session.bulk_save_objects(samples_to_add)
        logger.info(f"✅ Saved {len(samples_to_add)} samples.")

    session.commit()
    
    return {
        "report_id": report.report_id,
        "vessel": vessel.vessel_name,
        "sample_count": len(samples_to_add),
        "status": "Processed"
    }