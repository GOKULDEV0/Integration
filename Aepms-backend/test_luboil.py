import pdfplumber
import re
import json
import os
from datetime import datetime

# ==========================================
# 1. HELPER FUNCTIONS
# ==========================================

def clean_date(date_str):
    """Parses dates (e.g., 11/Oct/2025) into YYYY-MM-DD."""
    if not date_str: return None
    date_str = date_str.strip()
    formats = ["%d/%b/%Y", "%d/%m/%Y", "%d-%b-%y", "%Y-%m-%d"]
    for fmt in formats:
        try:
            return datetime.strptime(date_str, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return date_str

def clean_num(value):
    """Converts strings like '>190', '13.09', '<0.01' into floats."""
    if not value: return None
    # Remove chars that aren't digits, dots, or minus signs
    # We keep the value even if it had < or >
    clean = re.sub(r'[^\d.-]', '', value)
    try:
        return float(clean)
    except:
        return None

def extract_value_by_label(text, label_pattern, unit_pattern=""):
    """
    Robustly finds a value following a label and optional unit.
    Example: Looks for "Iron (Fe)" ... "ppm" ... "9"
    """
    # Construct regex: Label + variable junk/whitespace + unit + whitespace + (CAPTURE GROUP)
    # Capture group handles: integers (9), decimals (9.1), inequalities (<0.1, >190)
    regex = rf"{label_pattern}.*?{unit_pattern}\s+([<>~]?\s*\d+(?:\.\d+)?)"
    match = re.search(regex, text, re.IGNORECASE)
    if match:
        return clean_num(match.group(1))
    return None

def clean_machinery_name(raw_name, vessel_name):
    """Removes Vessel Name and noise words from Machinery Name."""
    if not raw_name: return None
    if vessel_name and vessel_name.lower() in raw_name.lower():
        raw_name = re.split(re.escape(vessel_name), raw_name, flags=re.IGNORECASE)[0]
    noise_words = ["OZELLAR", "GLOBAL", "PTE", "LTD", "Customer"]
    for word in noise_words:
        if word in raw_name: raw_name = raw_name.split(word)[0]
    return raw_name.strip().rstrip('-').strip()

# ==========================================
# 2. CORE EXTRACTION LOGIC
# ==========================================

def extract_full_report_to_json(pdf_path):
    print(f"🚀 Analyzing PDF: {os.path.basename(pdf_path)}")
    
    if not os.path.exists(pdf_path):
        print(f"❌ Error: File not found at {pdf_path}")
        return None

    full_report = {
        "metadata": {
            "vessel_name": None,
            "report_date": None,
            "lab_name": "Shell LubeAnalyst",
            "file_name": os.path.basename(pdf_path)
        },
        "machineries": []
    }

    try:
        with pdfplumber.open(pdf_path) as pdf:
            
            # --- STEP 1: GLOBAL METADATA ---
            if len(pdf.pages) > 0:
                p1_text = pdf.pages[0].extract_text() or ""
                v_match = re.search(r"Report Summary\s*\n\s*(.*?) -", p1_text, re.IGNORECASE)
                if v_match: full_report['metadata']['vessel_name'] = v_match.group(1).strip()
                dates = re.findall(r"(\d{2}/\d{2}/\d{4})", p1_text)
                if dates: full_report['metadata']['report_date'] = clean_date(dates[-1])

            vessel_name_filter = full_report['metadata']['vessel_name']

            # --- STEP 2: DETAILED MACHINERY SCAN ---
            print(f"📄 Scanning {len(pdf.pages)} pages...")
            
            for i, page in enumerate(pdf.pages):
                text = page.extract_text()
                if not text: continue

                if "Equipment - Component" in text:
                    machine = {
                        "id": i,
                        "name": None,
                        "status": "Unknown",
                        "sample_info": {"date": None, "number": None, "hours_equipment": None},
                        "chemistry": { "physical": {}, "wear": {}, "contamination": {}, "additives": {} }
                    }

                    # --- A. NAME EXTRACTION ---
                    lines = text.split('\n')
                    for idx, line in enumerate(lines):
                        if "Equipment - Component" in line:
                            for offset in range(1, 4): 
                                if idx + offset < len(lines):
                                    candidate = lines[idx + offset].strip()
                                    bad_keywords = ["Site/Vessel", "Sample Number", "Manufacturer"]
                                    if candidate and not any(bad in candidate for bad in bad_keywords):
                                        machine['name'] = candidate
                                        break
                            break
                    if not machine['name']:
                         fallback = re.search(r"Equipment - Component\s*\n(.*?)\n", text, re.DOTALL)
                         if fallback: machine['name'] = fallback.group(1).strip()

                    machine['name'] = clean_machinery_name(machine['name'], vessel_name_filter)

                    # --- B. STATUS ---
                    header = text[:1000]
                    if re.search(r"\bAction\b", header, re.IGNORECASE): machine['status'] = "Critical"
                    elif re.search(r"\bAttention\b", header, re.IGNORECASE): machine['status'] = "Warning"
                    elif re.search(r"\bNormal\b", header, re.IGNORECASE): machine['status'] = "Normal"

                    # --- C. SAMPLE INFO (FIXED) ---
                    # Date
                    s_date = re.search(r"Sample Date\s+(\d{2}/\w{3}/\d{4})", text, re.IGNORECASE)
                    if s_date: machine['sample_info']['date'] = clean_date(s_date.group(1))

                    # Number: Look for "Sample Number" followed by digits
                    s_num = re.search(r"Sample Number\s+(\d{5,})", text) # Expecting at least 5 digits
                    if s_num: 
                        machine['sample_info']['number'] = s_num.group(1)

                    # Equipment Life
                    eq_life = re.search(r"Equipment Life\s+(\d+)", text)
                    if eq_life: machine['sample_info']['hours_equipment'] = clean_num(eq_life.group(1))

                    # --- D. TECHNICAL PARAMETERS (FIXED) ---
                    
                    # 1. WEAR METALS
                    # Regex pattern: e.g. "Iron \(Fe\) ppm" ... value
                    wear_mapping = {
                        "iron": r"Iron\s*\(Fe\)",
                        "chromium": r"Chromium\s*\(Cr\)",
                        "tin": r"Tin\s*\(Sn\)",
                        "lead": r"Lead\s*\(Pb\)",
                        "copper": r"Copper\s*\(Cu\)",
                        "aluminium": r"Aluminium\s*\(Al\)", # Note spelling variations (Aluminum vs Aluminium)
                        "nickel": r"Nickel\s*\(Ni\)",
                        "vanadium": r"Vanadium\s*\(V\)"
                    }
                    for key, pattern in wear_mapping.items():
                        val = extract_value_by_label(text, pattern, "ppm")
                        if val is not None: machine['chemistry']['wear'][key] = val

                    # 2. CONTAMINATION
                    contam_mapping = {
                        "silicon": (r"Silicon\s*\(Si\)", "ppm"),
                        "sodium": (r"Sodium\s*\(Na\)", "ppm"),
                        "water_pct": (r"Water Content", "%"),
                        "insolubles_pct": (r"Insolubles", "%")
                    }
                    for key, (pattern, unit) in contam_mapping.items():
                        val = extract_value_by_label(text, pattern, unit)
                        if val is not None: machine['chemistry']['contamination'][key] = val

                    # 3. ADDITIVES
                    additives_mapping = {
                        "calcium": (r"Calcium\s*\(Ca\)", "%"),
                        "zinc": (r"Zinc\s*\(Zn\)", "%"),
                        "phosphorus": (r"Phosphorus\s*\(P\)", "%"),
                        "barium": (r"Barium\s*\(Ba\)", "%"),
                        "magnesium": (r"Magnesium\s*\(Mg\)", "ppm"),
                        "molybdenum": (r"Molybdenum\s*\(Mo\)", "ppm"),
                        "boron": (r"Boron\s*\(B\)", "ppm")
                    }
                    for key, (pattern, unit) in additives_mapping.items():
                        val = extract_value_by_label(text, pattern, unit)
                        if val is not None: machine['chemistry']['additives'][key] = val

                    # 4. PHYSICAL (Viscosity, Flash Point, TBN/TAN)
                    machine['chemistry']['physical']['viscosity_100c'] = extract_value_by_label(text, r"Viscosity 100.*?C", "cSt")
                    machine['chemistry']['physical']['viscosity_40c'] = extract_value_by_label(text, r"Viscosity 40.*?C", "cSt")
                    machine['chemistry']['physical']['flash_point'] = extract_value_by_label(text, r"Flash Point", "°C")
                    machine['chemistry']['physical']['tbn'] = extract_value_by_label(text, r"TBN", "mg KOH/g")
                    machine['chemistry']['physical']['tan'] = extract_value_by_label(text, r"TAN", "mg KOH/g")

                    # --- E. STORE ---
                    if machine['name']:
                        exists = False
                        for m in full_report['machineries']:
                            if m['name'] == machine['name']:
                                exists = True
                                # Merge chemistry if this page has better data
                                if not m['chemistry']['wear'] and machine['chemistry']['wear']:
                                    m['chemistry'] = machine['chemistry']
                                    m['sample_info'] = machine['sample_info'] # Update sample info too
                                break
                        if not exists:
                            full_report['machineries'].append(machine)

        return full_report

    except Exception as e:
        print(f"❌ Extraction Error: {e}")
        return None

# ==========================================
# MAIN EXECUTION
# ==========================================
if __name__ == "__main__":
    
    # 🔴 PASTE YOUR FILE PATH HERE
    full_path = r"C:\Users\Deepalakshmi\Downloads\GCL GANGA -96.pdf"
    
    json_data = extract_full_report_to_json(full_path)

    if json_data:
        print("\n✅ SUCCESS! Extraction Complete.")
        print(f"Vessel: {json_data['metadata']['vessel_name']}")
        print(f"Count: {len(json_data['machineries'])}")
        print("-" * 80)
        print(f"{'NAME':<30} | {'SAMPLE #':<10} | {'IRON':<5} | {'WATER%':<6} | {'VISC'}")
        print("-" * 80)
        
        for m in json_data['machineries']:
            s_num = m['sample_info'].get('number', '-')
            fe = m['chemistry']['wear'].get('iron', '-')
            h2o = m['chemistry']['contamination'].get('water_pct', '-')
            
            # Get Visc 100 or 40
            visc = m['chemistry']['physical'].get('viscosity_100c')
            if not visc: visc = m['chemistry']['physical'].get('viscosity_40c')
            
            print(f"{m['name'][:30]:<30} | {str(s_num):<10} | {str(fe):<5} | {str(h2o):<6} | {str(visc)}")

        # Save output
        with open("lube_report_dump.json", "w") as f:
            json.dump(json_data, f, indent=4)
        print(f"\n📄 Verified JSON saved to: lube_report_dump.json")
    else:
        print("❌ Failed.")