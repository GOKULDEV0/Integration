import argparse
import pandas as pd
import sys
import os
import logging
from sqlalchemy.orm import Session

# Ensure we can import from 'app'
sys.path.append(os.getcwd())

from app.database import SessionLocal
from app.models import VesselInfo
from app.luboil_model import LuboilEquipmentType, LuboilVesselConfig, LuboilNameMapping

# Configure Logging
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

def normalize_column_name(name):
    """
    Aggressively cleans column names to match them.
    Removes spaces, underscores, and PARENTHESES.
    Example: "Interval (Month)" -> "intervalmonth"
    """
    if not isinstance(name, str): return str(name)
    if "unnamed" in str(name).lower(): return ""
    
    clean = name.strip().lower()
    for char in ['_', ' ', '(', ')', '.', '-']:
        clean = clean.replace(char, '')
    return clean

def find_header_row_and_fix(file_path, target_col="Sample ID"):
    """Scans for header row and fixes merged cells from the row above."""
    df_raw = pd.read_excel(file_path, header=None, nrows=10)
    target_idx = -1
    
    for idx, row in df_raw.iterrows():
        row_values = [str(val).strip() for val in row.values if pd.notna(val)]
        if any(target_col.lower().replace(' ', '') in val.lower().replace(' ', '') for val in row_values):
            target_idx = idx
            break
            
    if target_idx == -1: return None, None

    df = pd.read_excel(file_path, header=target_idx)
    
    # Fix Empty Headers (Grab from row above)
    if target_idx > 0:
        prev_row = df_raw.iloc[target_idx - 1]
        new_columns = []
        for i, col in enumerate(df.columns):
            col_str = str(col)
            if "Unnamed" in col_str or col_str == "nan":
                val_above = str(prev_row[i]).strip()
                new_columns.append(val_above if val_above.lower() != "nan" else col_str)
            else:
                new_columns.append(col_str)
        df.columns = new_columns

    return target_idx, df

def load_luboil_config(file_path: str):
    logger.info(f"🚀 Starting Import: {file_path}")
    
    try:
        # 1. READ EXCEL
        header_row_idx, df = find_header_row_and_fix(file_path, "Sample ID")
        if df is None:
            logger.error("❌ CRITICAL ERROR: Could not find 'Sample ID' column.")
            return

        df.columns = df.columns.str.strip()
        
        # 2. IDENTIFY COLUMNS DYNAMICALLY
        col_map = {normalize_column_name(c): c for c in df.columns}
        
        equipment_col_real_name = col_map.get('equipment')
        interval_col_real_name = col_map.get('intervalmonth') or col_map.get('interval')
        sample_id_real_name = col_map.get('sampleid')

        # 3. FIX MERGED CELLS (Forward Fill)
        # We must use the REAL column names found in step 2
        if equipment_col_real_name:
            logger.info(f"🔧 Fixing merged cells for: '{equipment_col_real_name}'")
            df[equipment_col_real_name] = df[equipment_col_real_name].ffill()
        
        if interval_col_real_name:
            logger.info(f"🔧 Fixing merged cells for: '{interval_col_real_name}'")
            df[interval_col_real_name] = df[interval_col_real_name].ffill()
        
        # 4. CLEANUP (Drop rows where Sample ID is empty)
        if sample_id_real_name:
            df = df.dropna(subset=[sample_id_real_name])

    except Exception as e:
        logger.error(f"❌ Error reading Excel file: {e}")
        return

    # Map Mapped Columns for loop
    col_map = {normalize_column_name(c): c for c in df.columns}
    sample_id_col = col_map.get('sampleid')
    equipment_col = col_map.get('equipment')
    sample_name_col = col_map.get('samplename')
    interval_col = col_map.get('intervalmonth') or col_map.get('interval')

    if not sample_id_col:
        logger.error("❌ Cannot identify 'Sample ID' column.")
        return

    db: Session = SessionLocal()

    try:
        db_vessels = db.query(VesselInfo).all()
        vessel_map = {normalize_column_name(v.vessel_name): v.imo_number for v in db_vessels}
        
        stats = {"equipment_updated": 0, "mappings_added": 0, "config_set": 0}

        for index, row in df.iterrows():
            # --- PART A: MASTER DATA ---
            code = str(row.get(sample_id_col, '')).strip()
            if not code or code.lower() == 'nan': continue

            category = str(row.get(equipment_col, 'General')).strip()
            name = str(row.get(sample_name_col, code)).strip()
            
            # --- INTERVAL LOGIC ---
            interval = 3 # Default fallback
            if interval_col:
                try:
                    val = row.get(interval_col)
                    # Handle numbers that might be read as text or floats
                    if pd.notna(val) and str(val).strip() not in ['-', 'nan']:
                        interval = int(float(val))
                except: 
                    pass 

            # Debugging specific problematic rows
            if "DK.CRANE" in code:
                logger.info(f"🔎 DEBUG: {code} -> Interval: {interval} (Raw: {row.get(interval_col)})")

            # Upsert Equipment
            equip = db.query(LuboilEquipmentType).filter_by(code=code).first()
            if not equip:
                equip = LuboilEquipmentType(
                    code=code, category=category, ui_label=name, 
                    default_interval_months=interval, sort_order=index + 1
                )
                db.add(equip)
                stats["equipment_updated"] += 1
            else:
                # Always update to ensure fixes apply
                equip.default_interval_months = interval 
                equip.ui_label = name
                equip.category = category
                equip.sort_order = index + 1
                stats["equipment_updated"] += 1

            # --- PART B: MAPPING ---
            if name:
                mapping = db.query(LuboilNameMapping).filter_by(lab_raw_string=name).first()
                if not mapping:
                    new_map = LuboilNameMapping(lab_raw_string=name, equipment_code=code)
                    db.add(new_map)
                    stats["mappings_added"] += 1

            # --- PART C: VESSEL CONFIG ---
            metadata_normalized = [
                normalize_column_name(c) for c in 
                [sample_id_col, equipment_col, sample_name_col, interval_col, 'Note', 'Remarks'] if c
            ]

            for col_name in df.columns:
                norm_col = normalize_column_name(col_name)
                if not norm_col or norm_col in metadata_normalized: continue 
                
                imo = vessel_map.get(norm_col)
                if not imo: continue 

                is_active_excel = 'X' in str(row[col_name]).strip().upper()

                config = db.query(LuboilVesselConfig).filter_by(imo_number=imo, equipment_code=code).first()
                if config:
                    if config.is_active != is_active_excel:
                        config.is_active = is_active_excel
                        stats["config_set"] += 1
                elif is_active_excel:
                    db.add(LuboilVesselConfig(imo_number=imo, equipment_code=code, is_active=True))
                    stats["config_set"] += 1

        db.commit()
        logger.info(f"--- ✅ Success! ---")
        logger.info(f"Equipment Synced: {stats['equipment_updated']}")
        logger.info(f"Mappings Created: {stats['mappings_added']}")
        logger.info(f"Configs Updated:  {stats['config_set']}")

    except Exception as e:
        db.rollback()
        logger.error(f"❌ Critical Error: {e}")
    finally:
        db.close()

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Load Fleet Luboil Config from Excel")
    parser.add_argument("file", help="Path to the Excel file")
    args = parser.parse_args()
    
    if os.path.exists(args.file):
        load_luboil_config(args.file)
    else:
        logger.error(f"❌ File not found: {args.file}")