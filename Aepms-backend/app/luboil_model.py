from sqlalchemy import (
    Column, Integer, String, DECIMAL, DATE, TIME, TIMESTAMP, TEXT,
    Boolean, ForeignKey, CheckConstraint, UniqueConstraint, func, Index, DateTime, Float
)
from sqlalchemy.orm import relationship, validates
from sqlalchemy.dialects.postgresql import JSONB # <--- Crucial for the full_json_data column
from .database import Base

# =====================================================
# LUBE OIL ANALYSIS TABLES
# =====================================================

class LuboilReport(Base):
    """
    Parent table for Lube Oil Analysis Reports.
    Stores metadata and the complete extracted JSON data for historical backup.
    """
    __tablename__ = 'luboil_report'

    report_id = Column(Integer, primary_key=True, autoincrement=True)
    
    # Link to Vessel Master Data
    imo_number = Column(Integer, ForeignKey('vessel_info.imo_number', ondelete='CASCADE'), nullable=False, index=True)
    
    # Report Metadata
    file_name = Column(String(255), nullable=False, comment="Original PDF filename (e.g., 'GCL GANGA -96.pdf')")
    lab_name = Column(String(100), nullable=True, comment="Lab provider name (e.g., 'Shell LubeAnalyst')")
    report_date = Column(DATE, nullable=False, comment="Date printed on the report")
    
    # The Full Data Dump (Stores the entire JSON extraction for detailed chemistry lookup)
    full_json_data = Column(JSONB(none_as_null=True, astext_type=TEXT), nullable=True, comment="Complete raw JSON structure including all chemical elements")
    
    uploaded_at = Column(TIMESTAMP, default=func.current_timestamp(), nullable=False)
    updated_at = Column(TIMESTAMP, default=func.current_timestamp(), onupdate=func.current_timestamp(), nullable=False)
    report_url = Column(String(500), nullable=True, comment="Azure Blob URL for the raw PDF")

    # Relationships
    vessel = relationship("VesselInfo", back_populates="luboil_reports")
    
    samples = relationship(
        "LuboilSample",
        back_populates="report",
        cascade="all, delete-orphan",
        lazy="select"
    )

    # Constraints and Indexes
    __table_args__ = (
        UniqueConstraint('imo_number', 'file_name', name='uq_luboil_file_per_vessel'),
        Index('ix_luboil_report_date', 'report_date'),
    )

    def __repr__(self):
        return f"<LuboilReport(report_id={self.report_id}, imo={self.imo_number}, date='{self.report_date}')>"


class LuboilSample(Base):
    """
    Child table for individual machinery samples.
    Stores only the Essential Data required for the 'Next Due Date' calculation and Status Dashboard.
    """
    __tablename__ = 'luboil_sample'

    sample_id = Column(Integer, primary_key=True, autoincrement=True)
    report_id = Column(Integer, ForeignKey('luboil_report.report_id', ondelete='CASCADE'), nullable=False, index=True)
    
    # Identity
    machinery_name = Column(String(255), nullable=False, comment="Component name (e.g., 'Main Engine - System')")
    equipment_code = Column(String(50), ForeignKey('luboil_equipment_type.code', ondelete='SET NULL'), nullable=True, index=True, comment="Linked Code (e.g. 'ME.SYS')")
    sample_number = Column(String(50), nullable=True, index=True, comment="Unique Lab Sample ID (e.g., '60500539')")
    
    # Core Data for Backend Logic (Status + Date + Hours)
    sample_date = Column(DATE, nullable=False, comment="The anchor date for calculating next due date")
    status = Column(String(50), nullable=False, comment="Condition: 'Normal', 'Warning', 'Action', 'Critical'")
    
    # Operational Data (Matches precision of MonthlyReportHeader.engine_run_hrs)
    equipment_hours = Column(DECIMAL(12, 2), nullable=True, comment="Running hours at time of sample (for usage-based intervals)")
    
    # Optional High-Level Metrics (for quick sorting/filtering)
    viscosity_100c = Column(DECIMAL(10, 2), nullable=True, comment="Viscosity @ 100C (cSt)")
    water_content_pct = Column(DECIMAL(5, 2), nullable=True, comment="Water Content %")

    officer_remarks = Column(TEXT, nullable=True, comment="Remarks from the Officer on board")
    office_remarks = Column(TEXT, nullable=True, comment="Remarks from the Office/Superintendent")
    status_change_log = Column(TEXT, nullable=True, comment="[Date] User: Status Change Message")
    
    created_at = Column(TIMESTAMP, default=func.current_timestamp(), nullable=False)

    # Relationships
    report = relationship("LuboilReport", back_populates="samples")

    # Constraints and Indexes
    __table_args__ = (
        Index('ix_luboil_sample_status', 'status'),
        Index('ix_luboil_machinery', 'machinery_name'),
        # Broad constraint to handle various lab terminologies
        CheckConstraint("status IN ('Normal', 'Warning', 'Critical', 'Alert', 'Action', 'Caution')", name='ck_luboil_valid_status'),
    )

    def __repr__(self):
        return f"<LuboilSample(machinery='{self.machinery_name}', status='{self.status}', date='{self.sample_date}')>"



class LuboilEquipmentType(Base):
    """
    TABLE 1: THE MASTER RULES (Reference Table)
    Defines the standard columns for your Dashboard (e.g., 'ME SYS', 'AE #1').
    """
    __tablename__ = 'luboil_equipment_type'

    code = Column(String(50), primary_key=True, comment="Internal Code (e.g., 'ME.SYS', 'AE.SYS.01')")
    ui_label = Column(String(100), nullable=False, comment="Dashboard Header (e.g., 'Main Engine', 'AE #1')")
    category = Column(String(50), nullable=False, comment="Grouping (e.g., 'Main Engine', 'Aux Engine')")
    default_interval_months = Column(Integer, default=3, nullable=False, comment="Standard Interval (e.g., 3 or 6)")
    sort_order = Column(Integer, default=999, comment="Order of columns in the UI (1, 2, 3...)")

    # Relationships
    configs = relationship("LuboilVesselConfig", back_populates="equipment_type")
    mappings = relationship("LuboilNameMapping", back_populates="equipment_type")
    # Link back to samples to easily query history for a specific equipment type
    samples = relationship("LuboilSample", backref="equipment_type")

    def __repr__(self):
        return f"<LuboilEquipmentType(code='{self.code}', label='{self.ui_label}')>"


class LuboilVesselConfig(Base):
    """
    TABLE 2: THE CHECKLIST (Configuration Table)
    Defines which ship has which equipment. (The 'X' marks in Excel).
    """
    __tablename__ = 'luboil_vessel_config'

    config_id = Column(Integer, primary_key=True, autoincrement=True)
    
    # Link to Vessel (in models.py)
    imo_number = Column(Integer, ForeignKey('vessel_info.imo_number', ondelete='CASCADE'), nullable=False, index=True)
    
    # Link to Master Equipment (in this file)
    equipment_code = Column(String(50), ForeignKey('luboil_equipment_type.code', ondelete='CASCADE'), nullable=False)
    
    is_active = Column(Boolean, default=True, comment="1 = Active (X), 0 = Inactive (-)")

    # Relationships
    vessel = relationship("VesselInfo", back_populates="luboil_configs")
    equipment_type = relationship("LuboilEquipmentType", back_populates="configs")

    # Constraints: One config per equipment per vessel
    __table_args__ = (
        UniqueConstraint('imo_number', 'equipment_code', name='uq_vessel_equip_config'),
    )

    def __repr__(self):
        return f"<LuboilVesselConfig(imo={self.imo_number}, code='{self.equipment_code}')>"


class LuboilNameMapping(Base):
    """
    TABLE 3: THE TRANSLATOR (Mapping Table)
    Maps the messy names found in PDF reports to the Clean Codes in Master Table.
    """
    __tablename__ = 'luboil_name_mapping'

    mapping_id = Column(Integer, primary_key=True, autoincrement=True)
    
    # The messy string from the Lab Report (PDF)
    lab_raw_string = Column(String(255), unique=True, nullable=False, comment="Exact string found in PDF (e.g. 'Aux Diesel No.1 - Crankcase')")
    
    # The Clean Code it maps to
    equipment_code = Column(String(50), ForeignKey('luboil_equipment_type.code', ondelete='CASCADE'), nullable=False)

    # Relationships
    equipment_type = relationship("LuboilEquipmentType", back_populates="mappings")

    def __repr__(self):
        return f"<LuboilNameMapping('{self.lab_raw_string}' -> '{self.equipment_code}')>"