import pdfplumber
import re
import logging
from datetime import datetime
from decimal import Decimal
from typing import Any, Dict, Optional, BinaryIO

logger = logging.getLogger(__name__)

# ==========================================
# 1. HELPER FUNCTIONS
# ==========================================

def parse_date(date_str: str) -> Optional[str]:
    """
    Parses dates like '11/Oct/2025' or '11/10/2025' into 'YYYY-MM-DD'.
    """
    if not date_str: return None
    date_str = date_str.strip()
    
    formats = [
        "%d/%b/%Y",  # 11/Oct/2025
        "%d-%b-%y",  # 11-Oct-25
        "%d/%m/%Y",  # 11/10/2025
        "%d-%m-%Y",  # 11-10-2025
        "%Y-%m-%d"   # 2025-10-11
    ]
    
    for fmt in formats:
        try:
            return datetime.strptime(date_str, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None

def clean_number(value: Any) -> Optional[float]:
    """
    Cleans strings like '>190', '<0.1', '1,000' into pure floats.
    Returns None if invalid.
    """
    if value is None: return None
    if isinstance(value, (int, float)): return float(value)
    
    # Remove non-numeric chars except dot and minus
    # We strip < and > because databases usually need pure numbers for sorting
    clean_str = re.sub(r'[^\d.-]', '', str(value))
    
    try:
        if not clean_str: return None
        return float(clean_str)
    except ValueError:
        return None

def extract_value_by_regex(text: str, pattern: str) -> Optional[float]:
    """
    Helper to find a number based on a Regex pattern.
    """
    match = re.search(pattern, text, re.IGNORECASE)
    if match:
        return clean_number(match.group(1))
    return None

# ==========================================
# 2. MAIN EXTRACTOR LOGIC
# ==========================================

def extract_lube_oil_report_data(pdf_file_stream: BinaryIO) -> Optional[Dict[str, Any]]:
    """
    Reads a Shell LubeAnalyst PDF stream and returns a structured dictionary.
    """
    logger.info("Starting Lube Oil PDF Extraction...")
    
    full_report = {
        "metadata": {
            "vessel_name": None,
            "report_date": None,
            "lab_name": "Shell LubeAnalyst"
        },
        "machineries": []
    }

    try:
        with pdfplumber.open(pdf_file_stream) as pdf:
            
            # --- STEP A: GLOBAL METADATA (Page 1) ---
            if len(pdf.pages) > 0:
                p1_text = pdf.pages[0].extract_text() or ""
                
                # 1. EXTRACT VESSEL NAME
                
                # Strategy A: "Report Summary" Header (AM TARANG style)
                v_match = re.search(r"Report Summary\s*\n\s*(.*?) -", p1_text, re.IGNORECASE)
                if v_match: 
                    full_report['metadata']['vessel_name'] = v_match.group(1).strip()
                
                # Strategy B: Fallback for GCL YAMUNA (Name - 5+ Digits Code)
                if not full_report['metadata']['vessel_name']:
                    # Split page into lines to avoid multiline regex confusion
                    lines = p1_text.split('\n')
                    for line in lines:
                        # Regex: Look for "Text - Digits" (e.g., GCL Yamuna - 940095)
                        match = re.search(r"([A-Z0-9][\w\s\(\)\.]+?)\s+-\s+\d{5,}", line)
                        
                        if match:
                            candidate = match.group(1).strip()
                            
                            # 🔥 NEW FIX: Clean up page numbers/artifacts at the start
                            # Turns "26 GCL Yamuna" -> "GCL Yamuna"
                            # Turns "23 / 26 GCL Yamuna" -> "GCL Yamuna"
                            candidate = re.sub(r"^[\d\s/]+", "", candidate) 
                            
                            # Blacklist checks
                            bad_keywords = [
                                "Manufacturer", "Model", "LubeAnalyst", "Code", 
                                "Site/Vessel", "Component", "Precision", "Crane",
                                "System", "Hydraulic", "Provision", "Registered", "Lubricant"
                            ]
                            
                            if any(bad in candidate for bad in bad_keywords):
                                continue
                            
                            # Ensure we didn't clean it down to an empty string
                            if len(candidate) < 3: 
                                continue

                            # If it passes filters, it's our vessel
                            full_report['metadata']['vessel_name'] = candidate
                            break
                
                # 2. EXTRACT REPORT DATE
                
                # Strategy A: Standard Date Pattern (DD/MM/YYYY)
                dates = re.findall(r"(\d{2}/\d{2}/\d{4})", p1_text)
                if dates:
                    full_report['metadata']['report_date'] = parse_date(dates[-1])
                
                # Strategy B: Explicit Label "Sample Date 06/Nov/2025" (GCL YAMUNA)
                if not full_report['metadata']['report_date']:
                    s_date_match = re.search(r"Sample Date\s+(\d{2}/[A-Za-z]{3}/\d{4})", p1_text, re.IGNORECASE)
                    if s_date_match:
                        full_report['metadata']['report_date'] = parse_date(s_date_match.group(1))

            # --- STEP B: DETAIL PAGES SCAN ---
            for i, page in enumerate(pdf.pages):
                text = page.extract_text()
                if not text: continue

                # Only process pages that contain machinery details
                if "Equipment - Component" in text:
                    machine = {
                        "page_index": i,
                        "name": None,
                        "status": "Unknown",
                        "diagnosis": None,
                        "sample_info": {
                            "date": None,
                            "number": None,
                            "hours_equipment": None,
                            "hours_oil": None
                        },
                        "chemistry": {
                            "wear": {},
                            "contamination": {},
                            "additives": {},
                            "physical": {}
                        }
                    }

                    # -------------------------------------------
                    # 1. EXTRACT MACHINERY NAME (Robust Logic)
                    # -------------------------------------------
                    lines = text.split('\n')
                    name_found = False
                    
                    for idx, line in enumerate(lines):
                        if "Equipment - Component" in line:
                            # Check next 3 lines for the real name
                            for offset in range(1, 4):
                                if idx + offset < len(lines):
                                    candidate = lines[idx + offset].strip()
                                    # Blocklist: Don't accept headers as names
                                    bad_keywords = ["Site/Vessel", "Customer", "Manufacturer", "LubeAnalyst", "Sample Number"]
                                    
                                    if candidate and not any(bad in candidate for bad in bad_keywords):
                                        machine['name'] = candidate
                                        name_found = True
                                        break
                        if name_found: break

                    # Fallback Regex if line parsing fails
                    if not machine['name']:
                        fallback = re.search(r"Equipment - Component\s*\n(.*?)\n", text, re.DOTALL)
                        if fallback: machine['name'] = fallback.group(1).strip()

                    # Cleanup Name (Remove Vessel Name if it appears inside)
                    vn = full_report['metadata']['vessel_name']
                    if vn and machine['name'] and vn in machine['name']:
                        machine['name'] = machine['name'].replace(vn, "").strip()

                    # -------------------------------------------
                    # 2. EXTRACT STATUS & DIAGNOSIS
                    # -------------------------------------------
                    header_text = text[:1000] # Look at top of page
                    if re.search(r"\bAction\b", header_text, re.IGNORECASE):
                        machine['status'] = "Critical"
                    elif re.search(r"\bAttention\b", header_text, re.IGNORECASE):
                        machine['status'] = "Warning"
                    elif re.search(r"\bNormal\b", header_text, re.IGNORECASE):
                        machine['status'] = "Normal"

                    # Diagnosis Text
                    diag_match = re.search(r"Diagnosis\s+(.*?)\s+Sample Information", text, re.DOTALL)
                    if diag_match:
                        machine['diagnosis'] = diag_match.group(1).replace('\n', ' ').strip()

                    # -------------------------------------------
                    # 3. EXTRACT SAMPLE INFO
                    # -------------------------------------------
                    s_date = re.search(r"Sample Date\s+(\d{2}/\w{3}/\d{4})", text, re.IGNORECASE)
                    if s_date: machine['sample_info']['date'] = parse_date(s_date.group(1))

                    s_num = re.search(r"Sample Number\s+(\d+)", text)
                    if s_num: machine['sample_info']['number'] = s_num.group(1)

                    eq_life = re.search(r"Equipment Life\s+(\d+)", text)
                    if eq_life: machine['sample_info']['hours_equipment'] = clean_number(eq_life.group(1))

                    oil_life = re.search(r"Lubricant Life\s+(\d+)", text)
                    if oil_life: machine['sample_info']['hours_oil'] = clean_number(oil_life.group(1))

                    # -------------------------------------------
                    # 4. EXTRACT CHEMISTRY DATA
                    # -------------------------------------------
                    
                    # A. Physical Properties
                    phys = machine['chemistry']['physical']
                    phys['viscosity_100c'] = extract_value_by_regex(text, r"Viscosity 100.*?C.*?\s+([\d.]+)")
                    phys['viscosity_40c'] = extract_value_by_regex(text, r"Viscosity 40.*?C.*?\s+([\d.]+)")
                    phys['flash_point'] = extract_value_by_regex(text, r"Flash Point.*?\s+([>\d.]+)")
                    phys['tbn'] = extract_value_by_regex(text, r"TBN.*?\s+([\d.]+)")
                    phys['tan'] = extract_value_by_regex(text, r"TAN.*?\s+([\d.]+)")

                    # B. Wear Metals
                    wear = machine['chemistry']['wear']
                    wear['iron'] = extract_value_by_regex(text, r"Iron \(Fe\) ppm\s+(\d+)")
                    wear['chromium'] = extract_value_by_regex(text, r"Chromium \(Cr\) ppm\s+(\d+)")
                    wear['tin'] = extract_value_by_regex(text, r"Tin \(Sn\) ppm\s+(\d+)")
                    wear['lead'] = extract_value_by_regex(text, r"Lead \(Pb\) ppm\s+(\d+)")
                    wear['copper'] = extract_value_by_regex(text, r"Copper \(Cu\) ppm\s+(\d+)")
                    wear['aluminium'] = extract_value_by_regex(text, r"Aluminium \(Al\) ppm\s+(\d+)")
                    wear['vanadium'] = extract_value_by_regex(text, r"Vanadium \(V\) ppm\s+(\d+)")
                    wear['nickel'] = extract_value_by_regex(text, r"Nickel \(Ni\) ppm\s+(\d+)")

                    # C. Contamination
                    contam = machine['chemistry']['contamination']
                    contam['water_pct'] = extract_value_by_regex(text, r"Water Content.*?%\s+([\d.]+)")
                    contam['silicon'] = extract_value_by_regex(text, r"Silicon \(Si\) ppm\s+(\d+)")
                    contam['sodium'] = extract_value_by_regex(text, r"Sodium \(Na\) ppm\s+(\d+)")
                    contam['soot_pct'] = extract_value_by_regex(text, r"Insolubles.*?%\s+([<\d.]+)")

                    # D. Additives
                    adds = machine['chemistry']['additives']
                    adds['calcium'] = extract_value_by_regex(text, r"Calcium \(Ca\).*?%\s+([\d.]+)")
                    adds['zinc'] = extract_value_by_regex(text, r"Zinc \(Zn\).*?%\s+([\d.]+)")
                    adds['phosphorus'] = extract_value_by_regex(text, r"Phosphorus \(P\).*?%\s+([\d.]+)")

                    # -------------------------------------------
                    # 5. DEDUPLICATION & STORAGE
                    # -------------------------------------------
                    if machine['name']:
                        # Check if we already added this machine (e.g. previous page was same machine)
                        exists = False
                        for existing in full_report['machineries']:
                            if existing['name'] == machine['name']:
                                exists = True
                                # If the new page has better data (e.g. chemistry), merge it
                                if not existing['chemistry']['wear'].get('iron') and machine['chemistry']['wear'].get('iron'):
                                    existing.update(machine)
                                break
                        
                        if not exists:
                            full_report['machineries'].append(machine)

        logger.info(f"Extracted {len(full_report['machineries'])} machineries from {full_report['metadata']['vessel_name']}")
        return full_report

    except Exception as e:
        logger.error(f"PDF Extraction Failed: {e}", exc_info=True)
        return None

# ==========================================
# TEST BLOCK (Run this file directly to test)
# ==========================================
if __name__ == "__main__":
    import sys
    import os
    
    # Define a test file path here
    test_pdf_path = "GCL GANGA -96.pdf"
    
    if os.path.exists(test_pdf_path):
        with open(test_pdf_path, "rb") as f:
            result = extract_lube_oil_report_data(f)
            
        if result:
            print(json.dumps(result, indent=2, default=str))
        else:
            print("Extraction failed.")
    else:
        print(f"Test file '{test_pdf_path}' not found.")