import uuid
from uuid import UUID
from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload 
import logging
import io
import xlsxwriter
from PIL import Image as PILImage

from app.core.database import get_db
from app.models.defect import Defect, Thread, Attachment, PrEntry, DefectImage
from app.models.user import User
from app.models.enums import UserRole, DefectStatus, DefectPriority, DefectSource
from app.models.vessel import Vessel
from app.schemas.defect import (
    DefectCreate, DefectUpdate, DefectResponse, 
    ThreadCreate, ThreadResponse, AttachmentResponse, AttachmentBase,
    DefectCloseRequest, VesselUserResponse,
    PrEntryCreate, PrEntryResponse, DefectImageCreate, DefectImageResponse, PrEntryUpdate
)
from app.core.blob_storage import generate_write_sas_url, generate_read_sas_url, container_client
from app.api.deps import get_current_user 
from app.services.email_service import send_defect_email 
from app.services.notification_service import notify_vessel_users, create_task_for_mentions

logger = logging.getLogger(__name__)
router = APIRouter(redirect_slashes=False)

def prepare_email_data(defect: Defect):
    """Safely converts defect object to dictionary for email template"""
    priority_str = defect.priority.value if hasattr(defect.priority, "value") else str(defect.priority)
    status_str = defect.status.value if hasattr(defect.status, "value") else str(defect.status)
    defect_source_str = defect.defect_source.value if hasattr(defect.defect_source, "value") else str(defect.defect_source)
    
    return {
        "vessel_imo": defect.vessel_imo,
        "title": defect.title,
        "equipment_name": defect.equipment_name,
        "priority": priority_str,
        "status": status_str,
        "defect_source": defect_source_str,
        "description": defect.description
    }

# ============================================================================
# COLUMN MAPPING FOR DYNAMIC EXPORT
# ============================================================================
COLUMN_MAP = {
    "sno": ("S.No", lambda d, idx: idx),
    "date": ("Report Date", lambda d, idx: d.date_identified.strftime('%Y-%m-%d') if d.date_identified else "-"),
    "deadline": ("Deadline", lambda d, idx: d.target_close_date.strftime('%Y-%m-%d') if d.target_close_date else "-"),
    "source": ("Defect Source", lambda d, idx: d.defect_source.value if hasattr(d.defect_source, 'value') else str(d.defect_source)),
    "equipment": ("Equipment", lambda d, idx: d.equipment_name),
    "description": ("Description", lambda d, idx: d.description),
    "priority": ("Priority", lambda d, idx: d.priority.value if hasattr(d.priority, 'value') else str(d.priority)),
    "status": ("Status", lambda d, idx: d.status.value if hasattr(d.status, 'value') else str(d.status)),
    "owner": ("Owner", lambda d, idx: "Owner" if d.is_owner else "Not Owner"),
    "pr_details": ("PR Number", lambda d, idx: ", ".join([p.pr_number for p in d.pr_entries if not p.is_deleted]))
}

# ============================================================================
# IMAGE PROCESSING HELPER WITH DIMENSION RETURN
# ============================================================================
def get_image_data(blob_path, max_size=(180, 180)):
    """
    Downloads blob, resizes to fit within max_size maintaining aspect ratio.
    Returns (BytesIO, width, height) to help with centering.
    """
    if not blob_path:
        return None, 0, 0
    try:
        blob_client = container_client.get_blob_client(blob=blob_path)
        if not blob_client.exists():
            return None, 0, 0

        stream = io.BytesIO()
        blob_data = blob_client.download_blob()
        blob_data.readinto(stream)
        stream.seek(0)

        img = PILImage.open(stream)
        if img.mode in ("RGBA", "P"):
            img = img.convert("RGB")

        img.thumbnail(max_size) 
        width, height = img.size

        output_buffer = io.BytesIO()
        img.save(output_buffer, format="JPEG", quality=75)
        output_buffer.seek(0)
        
        return output_buffer, width, height
        
    except Exception as e:
        logger.error(f"Image Error: {e}")
        return None, 0, 0

# --- GET ALL DEFECTS ---
@router.get("/", response_model=list[DefectResponse])
async def get_defects(
    vessel_imo: str | None = None,
    status: str | None = None,
    priority: str | None = None,
    defect_source: str | None = None,
    equipment_name: str | None = None,
    is_owner: bool | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get all defects with optional filters"""
    query = select(Defect).options(
        selectinload(Defect.vessel),
        selectinload(Defect.pr_entries)
    ).where(Defect.is_deleted == False)
    
    if vessel_imo:
        query = query.where(Defect.vessel_imo == vessel_imo)
    if status:
        try:
            status_enum = DefectStatus(status)
            query = query.where(Defect.status == status_enum)
        except ValueError:
            pass
    if priority:
        try:
            priority_enum = DefectPriority(priority)
            query = query.where(Defect.priority == priority_enum)
        except ValueError:
            pass
    if defect_source:
        query = query.where(Defect.defect_source == defect_source)
    if equipment_name:
        query = query.where(Defect.equipment_name.ilike(f"%{equipment_name}%"))
    if is_owner is not None:
        query = query.where(Defect.is_owner == is_owner)
    
    result = await db.execute(query)
    defects = result.scalars().all()
    
    defects_with_vessel = []
    for defect in defects:
        defect_dict = DefectResponse.model_validate(defect).model_dump()
        defect_dict['vessel_name'] = defect.vessel.name if defect.vessel else defect.vessel_imo
        defects_with_vessel.append(defect_dict)
    
    return defects_with_vessel

# ============================================================================
# ENHANCED EXCEL EXPORT ENDPOINT
# ============================================================================
@router.get("/export", response_class=StreamingResponse)
async def export_defects(
    vessel_imo: str | None = None,
    status: str | None = None,
    priority: str | None = None,
    defect_source: str | None = None,
    equipment_name: str | None = None,
    is_owner: bool | None = None,
    visible_columns: str | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        logger.info(f"📊 Exporting. Columns requested: {visible_columns}")

        query = select(Defect).options(
            selectinload(Defect.vessel),
            selectinload(Defect.pr_entries),
            selectinload(Defect.images)
        ).where(Defect.is_deleted == False)

        if vessel_imo: query = query.where(Defect.vessel_imo == vessel_imo)
        if status: 
            try: query = query.where(Defect.status == DefectStatus(status))
            except: pass
        if priority:
            try: query = query.where(Defect.priority == DefectPriority(priority))
            except: pass
        if defect_source: query = query.where(Defect.defect_source == defect_source)
        if is_owner is not None: query = query.where(Defect.is_owner == is_owner)
        if equipment_name: query = query.where(Defect.equipment_name.ilike(f"%{equipment_name}%"))

        result = await db.execute(query)
        defects = result.scalars().all()

        if visible_columns:
            requested_cols = visible_columns.split(',')
            active_col_keys = [k for k in requested_cols if k in COLUMN_MAP]
        else:
            active_col_keys = ["date", "deadline", "source", "equipment", "description", "priority", "status", "owner"]

        output = io.BytesIO()
        wb = xlsxwriter.Workbook(output, {'in_memory': True})
        
        header_fmt = wb.add_format({'bold': True, 'bg_color': '#366092', 'font_color': 'white', 'border': 1, 'align': 'center', 'valign': 'vcenter'})
        text_fmt = wb.add_format({'text_wrap': True, 'valign': 'top', 'border': 1})
        center_fmt = wb.add_format({'align': 'center', 'valign': 'top', 'border': 1})

        # ===== SHEET 1: DYNAMIC DEFECT LIST =====
        ws1 = wb.add_worksheet("Defect List")
        
        ws1.write(0, 0, "S.No", header_fmt)
        ws1.write(0, 1, "Vessel Name", header_fmt)
        ws1.set_column(1, 1, 20) 

        col_idx = 2
        for key in active_col_keys:
            header_name = COLUMN_MAP[key][0]
            ws1.write(0, col_idx, header_name, header_fmt)
            
            if key == "description": width = 50
            elif key in ["equipment", "source"]: width = 25
            else: width = 15
            
            ws1.set_column(col_idx, col_idx, width)
            col_idx += 1

        for i, d in enumerate(defects):
            row = i + 1
            vessel_name = d.vessel.name if d.vessel else d.vessel_imo
            
            ws1.write(row, 0, i + 1, center_fmt)
            ws1.write(row, 1, vessel_name, text_fmt)
            
            col_idx = 2
            for key in active_col_keys:
                extractor = COLUMN_MAP[key][1]
                val = extractor(d, i + 1)
                
                fmt = text_fmt if key in ["description", "equipment"] else center_fmt
                ws1.write(row, col_idx, val, fmt)
                col_idx += 1

        # ===== SHEET 2: DETAILED REPORT (IMAGES) =====
        ws2 = wb.add_worksheet("Detailed Report")
        
        headers2 = ["Vessel", "Equipment", "Source", "Owner", "Description", "Ship Remarks", 
                    "Before 1", "Before 2", "After 1", "After 2"]
        
        IMG_COL_WIDTH = 28 
        IMG_ROW_HEIGHT = 150 
        MAX_IMG_PIXELS = 190

        ws2.set_column('A:D', 15)
        ws2.set_column('E:F', 30)
        ws2.set_column('G:J', IMG_COL_WIDTH)

        for col, h in enumerate(headers2):
            ws2.write(0, col, h, header_fmt)

        for i, d in enumerate(defects):
            row = i + 1
            ws2.set_row(row, IMG_ROW_HEIGHT)

            vessel_name = d.vessel.name if d.vessel else d.vessel_imo
            source = d.defect_source.value if hasattr(d.defect_source, 'value') else str(d.defect_source)
            owner_status = "Owner" if d.is_owner else "Not Owner"

            ws2.write(row, 0, vessel_name, text_fmt)
            ws2.write(row, 1, d.equipment_name, text_fmt)
            ws2.write(row, 2, source, center_fmt)
            ws2.write(row, 3, owner_status, center_fmt)
            ws2.write(row, 4, d.description, text_fmt)
            ws2.write(row, 5, d.closure_remarks or "-", text_fmt)

            before_imgs = sorted([img for img in d.images if img.image_type == 'before'], key=lambda x: x.created_at, reverse=True)
            after_imgs = sorted([img for img in d.images if img.image_type == 'after'], key=lambda x: x.created_at, reverse=True)

            def insert_centered_image(col_idx, img_obj):
                if not img_obj:
                    ws2.write(row, col_idx, "No Image", center_fmt)
                    return
                
                buf, w, h = get_image_data(img_obj.blob_path, max_size=(MAX_IMG_PIXELS, MAX_IMG_PIXELS))
                
                if buf:
                    cell_w_px = 200
                    cell_h_px = 200
                    
                    x_off = (cell_w_px - w) / 2
                    y_off = (cell_h_px - h) / 2
                    
                    x_off = max(5, x_off)
                    y_off = max(5, y_off)

                    try:
                        ws2.insert_image(row, col_idx, img_obj.file_name, {
                            'image_data': buf,
                            'x_offset': x_off, 
                            'y_offset': y_off,
                            'object_position': 1
                        })
                    except Exception:
                        ws2.write(row, col_idx, "Err", center_fmt)
                else:
                    ws2.write(row, col_idx, "Load Err", center_fmt)

            insert_centered_image(6, before_imgs[0] if len(before_imgs) > 0 else None)
            insert_centered_image(7, before_imgs[1] if len(before_imgs) > 1 else None)
            insert_centered_image(8, after_imgs[0] if len(after_imgs) > 0 else None)
            insert_centered_image(9, after_imgs[1] if len(after_imgs) > 1 else None)

        wb.close()
        output.seek(0)
        
        filename = f"Defect_Export_{datetime.now().strftime('%Y%m%d_%H%M%S')}.xlsx"
        headers = {'Content-Disposition': f'attachment; filename="{filename}"'}
        
        return StreamingResponse(output, headers=headers, media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')

    except Exception as e:
        logger.error(f"❌ Export failed: {e}")
        raise HTTPException(status_code=500, detail="Export failed")

@router.get("/{defect_id}/validate-images")
async def validate_defect_images(
    defect_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        logger.info(f"🔍 Validating images for defect: {defect_id}")
        
        defect = await db.get(Defect, defect_id)
        if not defect:
            raise HTTPException(status_code=404, detail="Defect not found")
        
        missing_images = []
        
        if defect.before_image_required:
            query = select(DefectImage).where(
                DefectImage.defect_id == defect_id,
                DefectImage.image_type == 'before'
            )
            result = await db.execute(query)
            before_images = result.scalars().all()
            
            if not before_images:
                missing_images.append("⚠️ Before images are mandatory but none uploaded")
                logger.warning(f"Missing BEFORE images for defect {defect_id}")
        
        if defect.after_image_required:
            query = select(DefectImage).where(
                DefectImage.defect_id == defect_id,
                DefectImage.image_type == 'after'
            )
            result = await db.execute(query)
            after_images = result.scalars().all()
            
            if not after_images:
                missing_images.append("⚠️ After images are mandatory but none uploaded")
                logger.warning(f"Missing AFTER images for defect {defect_id}")
        
        can_close = len(missing_images) == 0
        
        logger.info(f"{'✅' if can_close else '❌'} Validation result: can_close={can_close}")
        
        return {
            "can_close": can_close,
            "missing_images": missing_images,
            "defect_id": str(defect_id)
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error validating images: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/images", response_model=DefectImageResponse)
async def save_defect_image(
    image_data: DefectImageCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        logger.info(f"💾 Saving {image_data.image_type} image for defect {image_data.defect_id}")
        
        existing = await db.get(DefectImage, image_data.id)
        if existing:
            logger.info(f"⚠️ Image {image_data.id} already exists")
            return DefectImageResponse(
                id=existing.id,
                defect_id=existing.defect_id,
                image_type=existing.image_type,
                file_name=existing.file_name,
                file_size=existing.file_size,
                blob_path=existing.blob_path,
                created_at=existing.created_at,
                image_url=generate_read_sas_url(existing.blob_path)
            )

        new_image = DefectImage(
            id=image_data.id,
            defect_id=image_data.defect_id,
            image_type=image_data.image_type,
            file_name=image_data.file_name,
            file_size=image_data.file_size,
            blob_path=image_data.blob_path
        )
        
        db.add(new_image)
        await db.commit()
        await db.refresh(new_image)
        
        logger.info(f"✅ Image saved: {new_image.file_name}")
        return DefectImageResponse(
            id=new_image.id,
            defect_id=new_image.defect_id,
            image_type=new_image.image_type,
            file_name=new_image.file_name,
            file_size=new_image.file_size,
            blob_path=new_image.blob_path,
            created_at=new_image.created_at,
            image_url=generate_read_sas_url(new_image.blob_path)
        )
        
    except Exception as e:
        logger.error(f"❌ Error saving image: {str(e)}", exc_info=True)
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{defect_id}/images/{image_type}", response_model=list[DefectImageResponse])
async def get_defect_images(
    defect_id: UUID,
    image_type: str,
    db: AsyncSession = Depends(get_db)
):
    try:
        logger.info(f"📷 Fetching {image_type} images for defect {defect_id}")
        
        if image_type not in ['before', 'after']:
            raise HTTPException(status_code=400, detail="image_type must be 'before' or 'after'")
        
        query = select(DefectImage).where(
            DefectImage.defect_id == defect_id,
            DefectImage.image_type == image_type
        ).order_by(DefectImage.created_at.asc())
        
        result = await db.execute(query)
        images = result.scalars().all()
        
        logger.info(f"✅ Found {len(images)} {image_type} images")
        return [
            DefectImageResponse(
                id=img.id,
                defect_id=img.defect_id,
                image_type=img.image_type,
                file_name=img.file_name,
                file_size=img.file_size,
                blob_path=img.blob_path,
                created_at=img.created_at,
                image_url=generate_read_sas_url(img.blob_path)
            )
            for img in images
        ]
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error fetching images: {str(e)}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/", response_model=DefectResponse)
async def create_defect(
    defect_in: DefectCreate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        logger.info(f"📝 Creating defect: {defect_in.id}")
        logger.info(f"   Vessel IMO: {defect_in.vessel_imo}")
        logger.info(f"   Equipment: {defect_in.equipment}")
        logger.info(f"   Defect Source: {defect_in.defect_source}")
        
        existing = await db.get(Defect, defect_in.id)
        if existing:
            logger.info(f"⚠️ Defect {defect_in.id} already exists, returning existing")
            await db.refresh(existing, attribute_names=["pr_entries"])
            return existing

        if current_user.role == UserRole.VESSEL:
            authorized_imos = [v.imo for v in current_user.vessels]
            if defect_in.vessel_imo not in authorized_imos:
                logger.error(f"❌ User {current_user.id} not authorized for vessel {defect_in.vessel_imo}")
                raise HTTPException(status_code=403, detail="Not authorized for this vessel")

        try:
            priority_enum = DefectPriority(defect_in.priority.upper())
            logger.info(f"   Priority: {priority_enum}")
        except ValueError as e:
            logger.warning(f"⚠️ Invalid priority '{defect_in.priority}', using LOW. Error: {e}")
            priority_enum = DefectPriority.LOW

        try:
            status_enum = DefectStatus(defect_in.status.upper())
            logger.info(f"   Status: {status_enum}")
        except ValueError as e:
            logger.warning(f"⚠️ Invalid status '{defect_in.status}', using OPEN. Error: {e}")
            status_enum = DefectStatus.OPEN

        try:
            defect_source_enum = DefectSource(defect_in.defect_source)
            logger.info(f"   Defect Source: {defect_source_enum}")
        except ValueError as e:
            logger.warning(f"⚠️ Invalid defect source '{defect_in.defect_source}', using INTERNAL_AUDIT. Error: {e}")
            defect_source_enum = DefectSource.INTERNAL_AUDIT

        date_id = None
        if defect_in.date:
            try:
                date_id = datetime.strptime(defect_in.date, '%Y-%m-%d')
                logger.info(f"   Date Identified: {date_id}")
            except ValueError as e:
                logger.error(f"❌ Invalid date format '{defect_in.date}': {e}")
                try:
                    date_id = datetime.fromisoformat(defect_in.date.replace('Z', '+00:00'))
                except Exception as e2:
                    logger.error(f"❌ Failed to parse date with fallback: {e2}")
                    date_id = datetime.now()

        target_date = None
        if defect_in.target_close_date:
            try:
                target_date = datetime.strptime(defect_in.target_close_date, '%Y-%m-%d')
                logger.info(f"   Target Close Date: {target_date}")
            except ValueError as e:
                logger.error(f"❌ Invalid target date format '{defect_in.target_close_date}': {e}")
                try:
                    target_date = datetime.fromisoformat(defect_in.target_close_date.replace('Z', '+00:00'))
                except Exception:
                    target_date = None

        new_defect = Defect(
            id=defect_in.id,
            vessel_imo=defect_in.vessel_imo,
            reported_by_id=current_user.id,
            title=defect_in.equipment,           
            equipment_name=defect_in.equipment,  
            description=defect_in.description,
            defect_source=defect_source_enum,
            priority=priority_enum,  
            status=status_enum,
            responsibility=defect_in.responsibility,
            json_backup_path=defect_in.json_backup_path,
            date_identified=date_id,
            target_close_date=target_date,
            before_image_required=defect_in.before_image_required,
            after_image_required=defect_in.after_image_required
        )
        
        logger.info("💾 Adding defect to database...")
        db.add(new_defect)
        
        logger.info("💾 Committing transaction...")
        await db.commit()
        
        logger.info("🔄 Refreshing defect with relationships...")
        await db.refresh(new_defect, attribute_names=["pr_entries", "vessel"])

        logger.info("✅ Defect created successfully")

        vessel = await db.get(Vessel, new_defect.vessel_imo)
        vessel_name = vessel.name if vessel else new_defect.vessel_imo

        logger.info("📢 Sending notifications to vessel users...")
        await notify_vessel_users(
            db=db,
            vessel_imo=new_defect.vessel_imo,
            vessel_name=vessel_name,
            title="New Defect Reported",
            message=f"{current_user.full_name} reported: {new_defect.title}",
            exclude_user_id=current_user.id,
            defect_id=str(new_defect.id)
        )
        await db.commit()

        logger.info("📧 Scheduling email notification...")
        email_data = prepare_email_data(new_defect)
        background_tasks.add_task(send_defect_email, email_data, "CREATED")
        
        logger.info(f"🎉 Defect {new_defect.id} creation complete")
        return new_defect

    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ CRITICAL ERROR creating defect: {str(e)}", exc_info=True)
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"Failed to create defect: {str(e)}")

@router.post("/pr-entries", response_model=PrEntryResponse)
async def create_pr_entry(
    pr_in: PrEntryCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        logger.info(f"📝 Creating PR entry for defect {pr_in.defect_id}: {pr_in.pr_number}")
        
        defect = await db.get(Defect, pr_in.defect_id)
        if not defect:
            logger.error(f"❌ Defect {pr_in.defect_id} not found")
            raise HTTPException(status_code=404, detail="Defect not found")
        
        new_pr = PrEntry(
            id=uuid.uuid4(),
            defect_id=pr_in.defect_id,
            pr_number=pr_in.pr_number,
            pr_description=pr_in.pr_description,
            created_by_id=current_user.id
        )
        
        db.add(new_pr)
        await db.commit()
        await db.refresh(new_pr)
        
        logger.info(f"✅ PR entry created: {new_pr.id}")
        return new_pr
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error creating PR entry: {str(e)}", exc_info=True)
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))
    
@router.patch("/pr-entries/{pr_id}", response_model=PrEntryResponse)
async def update_pr_entry(
    pr_id: UUID,
    pr_in: PrEntryUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        pr_entry = await db.get(PrEntry, pr_id)

        if not pr_entry or pr_entry.is_deleted:
            raise HTTPException(status_code=404, detail="PR entry not found")

        if pr_in.pr_number is not None:
            pr_entry.pr_number = pr_in.pr_number

        if pr_in.pr_description is not None:
            pr_entry.pr_description = pr_in.pr_description

        await db.commit()
        await db.refresh(pr_entry)

        logger.info(f"✏️ PR entry updated: {pr_id}")
        return pr_entry

    except HTTPException:
        raise
    except Exception as e:
        await db.rollback()
        logger.error(f"❌ Error updating PR entry: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to update PR entry")

@router.get("/{defect_id}/pr-entries", response_model=list[PrEntryResponse])
async def get_pr_entries(
    defect_id: UUID,
    db: AsyncSession = Depends(get_db)
):
    try:
        query = select(PrEntry).where(PrEntry.defect_id == defect_id, PrEntry.is_deleted == False).order_by(PrEntry.created_at.asc())
        result = await db.execute(query)
        return result.scalars().all()
    except Exception as e:
        logger.error(f"❌ Error fetching PR entries: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.delete("/pr-entries/{pr_id}")
async def delete_pr_entry(
    pr_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        pr_entry = await db.get(PrEntry, pr_id)

        if not pr_entry or pr_entry.is_deleted:
            raise HTTPException(status_code=404, detail="PR entry not found")

        pr_entry.is_deleted = True

        await db.commit()
        await db.refresh(pr_entry)

        logger.info(f"🗑️ PR entry soft-deleted: {pr_id}")

        return {
            "message": "PR entry deleted",
            "pr_id": pr_id
        }

    except HTTPException:
        raise
    except Exception as e:
        await db.rollback()
        logger.error(f"❌ Error soft deleting PR entry: {str(e)}")
        raise HTTPException(status_code=500, detail="Failed to delete PR entry")

@router.post("/threads", response_model=ThreadResponse)
async def create_thread(
    thread_in: ThreadCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        existing = await db.get(Thread, thread_in.id)
        if existing:
            res = await db.execute(select(Thread).where(Thread.id == thread_in.id).options(selectinload(Thread.attachments)))
            return res.scalars().first()

        new_thread = Thread(
            id=thread_in.id,
            defect_id=thread_in.defect_id,
            user_id=current_user.id,
            author_role=thread_in.author, 
            body=thread_in.body,
            tagged_user_ids=thread_in.tagged_user_ids
        )
        
        db.add(new_thread)
        
        if thread_in.tagged_user_ids:
            defect = await db.get(Defect, thread_in.defect_id)
            await create_task_for_mentions(
                db=db,
                defect_id=thread_in.defect_id,
                defect_title=defect.title if defect else "Defect",
                creator_id=current_user.id,
                tagged_user_ids=thread_in.tagged_user_ids
            )
        await db.commit()
        await db.refresh(new_thread, attribute_names=["attachments"])
        return new_thread
        
    except Exception as e:
        logger.error(f"❌ Error creating thread: {str(e)}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/attachments", response_model=AttachmentResponse)
async def create_attachment(
    attachment_in: AttachmentBase,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        existing = await db.get(Attachment, attachment_in.id)
        if existing: 
            logger.info(f"⚠️ Attachment {attachment_in.id} already exists")
            return existing

        MAX_FILE_SIZE = 1024 * 1024
        if attachment_in.file_size and attachment_in.file_size > MAX_FILE_SIZE:
            logger.error(f"❌ File size exceeds limit: {attachment_in.file_size} bytes")
            raise HTTPException(
                status_code=400,
                detail=f"File '{attachment_in.file_name}' exceeds 1MB limit ({attachment_in.file_size / 1024 / 1024:.2f}MB)"
            )

        new_attachment = Attachment(
            id=attachment_in.id,
            thread_id=attachment_in.thread_id,
            file_name=attachment_in.file_name,
            file_size=attachment_in.file_size,
            content_type=attachment_in.content_type,
            blob_path=attachment_in.blob_path
        )
        
        db.add(new_attachment)
        await db.commit()
        await db.refresh(new_attachment)
        
        logger.info(f"✅ Attachment created: {new_attachment.file_name}")
        return new_attachment
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error creating attachment: {str(e)}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{defect_id}/threads", response_model=list[ThreadResponse])
async def get_defect_threads(defect_id: UUID, db: AsyncSession = Depends(get_db)):
    try:
        query = select(Thread).where(Thread.defect_id == defect_id)\
                .options(selectinload(Thread.attachments), selectinload(Thread.user))\
                .order_by(Thread.created_at.asc())

        result = await db.execute(query)
        threads = result.scalars().all()

        for thread in threads:
            thread.author_role = thread.user.full_name
                
        return threads
    except Exception as e:
        logger.error(f"❌ Error fetching threads: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/{defect_id}/vessel-users", response_model=list[VesselUserResponse])
async def get_vessel_users_for_defect(defect_id: UUID, db: AsyncSession = Depends(get_db)):
    try:
        defect = await db.get(Defect, defect_id)
        if not defect: 
            raise HTTPException(status_code=404, detail="Defect not found")
        
        query = select(User).join(User.vessels).where(Vessel.imo == defect.vessel_imo)
        result = await db.execute(query)
        users = result.scalars().all()
        
        return [{"id": str(u.id), "full_name": u.full_name} for u in users]
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error fetching vessel users: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

@router.patch("/{defect_id}", response_model=DefectResponse)
async def update_defect(
    defect_id: UUID,
    defect_in: DefectUpdate,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        defect = await db.get(Defect, defect_id)
        if not defect: 
            raise HTTPException(status_code=404, detail="Not found")
        
        old_status = defect.status
        old_priority = defect.priority
        update_data = defect_in.model_dump(exclude_unset=True)
        
        notification_task = None 
        priority_changed = False
        
        for field, value in update_data.items():
            if field == "priority":
                try:
                    new_priority = DefectPriority(value.upper())
                    if new_priority != old_priority:
                        priority_changed = True
                        defect.priority = new_priority
                except ValueError:
                    logger.warning(f"Invalid priority value: {value}")
                continue
    
            elif field == "target_close_date" and value:
                defect.target_close_date = datetime.strptime(value, "%Y-%m-%d")
                continue
            
            elif field == "defect_source":
                try:
                    defect.defect_source = DefectSource(value)
                except ValueError:
                    logger.warning(f"Invalid defect_source value: {value}")
                continue
            
            elif field == "equipment_name":
                defect.title = value
            
            if field == "status":
                try:
                    new_status = DefectStatus(value.upper())
                    
                    if new_status == DefectStatus.PENDING_CLOSURE and old_status != DefectStatus.PENDING_CLOSURE:
                        logger.info(f"🔍 Closure Requested by {current_user.full_name}")

                        remarks_input = update_data.get('closure_remarks', '').strip()
                        if remarks_input:
                            defect.closure_remarks = remarks_input
                        
                        final_remarks = defect.closure_remarks or ""
                        if len(final_remarks) < 50:
                            raise HTTPException(status_code=400, detail="Closure remarks too short.")

                        missing_images = []
                        if defect.before_image_required:
                            res = await db.execute(select(DefectImage).where(DefectImage.defect_id == defect_id, DefectImage.image_type == 'before'))
                            if not res.scalars().first(): missing_images.append("Before Image")
                        if defect.after_image_required:
                            res = await db.execute(select(DefectImage).where(DefectImage.defect_id == defect_id, DefectImage.image_type == 'after'))
                            if not res.scalars().first(): missing_images.append("After Image")

                        if missing_images:
                            raise HTTPException(status_code=400, detail=f"Missing: {', '.join(missing_images)}")

                        sys_thread = Thread(
                            id=uuid.uuid4(), defect_id=defect.id, user_id=current_user.id, author_role="SYSTEM", is_system_message=True,
                            body=f"🔒 Closure Requested by {current_user.full_name}\nRemarks: {final_remarks[:60]}..."
                        )
                        db.add(sys_thread)

                        notification_task = {
                            "type": "Closure Requested",
                            "message": f"Review closure: {defect.title}",
                            "role": "Vessel"
                        }

                    elif new_status == DefectStatus.CLOSED and old_status == DefectStatus.PENDING_CLOSURE:
                        defect.closed_at = datetime.now()
                        defect.closed_by_id = current_user.id
                        
                        sys_thread = Thread(
                            id=uuid.uuid4(), defect_id=defect.id, user_id=current_user.id, author_role="SYSTEM", is_system_message=True,
                            body=f"✅ Closure APPROVED by {current_user.full_name}"
                        )
                        db.add(sys_thread)
                        
                        notification_task = {
                            "type": "Defect Closed",
                            "message": f"Closure accepted: {defect.title}",
                            "role": "Shore"
                        }

                    elif new_status == DefectStatus.OPEN and old_status == DefectStatus.PENDING_CLOSURE:
                        sys_thread = Thread(
                            id=uuid.uuid4(), defect_id=defect.id, user_id=current_user.id, author_role="SYSTEM", is_system_message=True,
                            body=f"❌ Closure REJECTED by {current_user.full_name}. Defect Re-opened."
                        )
                        db.add(sys_thread)

                        notification_task = {
                            "type": "Closure Rejected",
                            "message": f"Closure rejected: {defect.title}",
                            "role": "Shore"
                        }

                    defect.status = new_status

                except ValueError:
                    pass
            
            elif field != "closure_remarks":
                setattr(defect, field, value)
        
        await db.commit()
        await db.refresh(defect, attribute_names=["pr_entries"])

        if notification_task:
            try:
                await notify_vessel_users(
                    db=db, 
                    vessel_imo=defect.vessel_imo, 
                    vessel_name=defect.vessel_imo,
                    title=notification_task["type"], 
                    message=notification_task["message"], 
                    exclude_user_id=current_user.id, 
                    defect_id=str(defect.id)
                )
                await db.commit()
                
            except Exception as notif_error:
                logger.error(f"⚠️ Defect updated but notification failed: {notif_error}")

        return defect
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error updating defect: {str(e)}", exc_info=True)
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.patch("/{defect_id}/close", response_model=DefectResponse)
async def close_defect(
    defect_id: UUID,
    close_data: DefectCloseRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        defect = await db.get(Defect, defect_id)
        if not defect: 
            raise HTTPException(status_code=404, detail="Defect not found")
        
        missing_images = []
        
        if defect.before_image_required:
            query = select(DefectImage).where(
                DefectImage.defect_id == defect_id,
                DefectImage.image_type == 'before'
            )
            result = await db.execute(query)
            if not result.scalars().all():
                missing_images.append("Before")
        
        if defect.after_image_required:
            query = select(DefectImage).where(
                DefectImage.defect_id == defect_id,
                DefectImage.image_type == 'after'
            )
            result = await db.execute(query)
            if not result.scalars().all():
                missing_images.append("After")
        
        if missing_images:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot close defect. Missing mandatory images: {', '.join(missing_images)}"
            )
        
        defect.status = DefectStatus.CLOSED
        defect.closed_at = datetime.now()
        defect.closed_by_id = current_user.id
        defect.closure_remarks = close_data.closure_remarks
        defect.closure_image_before = close_data.closure_image_before
        defect.closure_image_after = close_data.closure_image_after
        
        system_thread = Thread(
            id=uuid.uuid4(),
            defect_id=defect.id,
            user_id=current_user.id,
            author_role="SYSTEM",
            body=f"✅ Defect CLOSED by {current_user.full_name}. Remarks: {close_data.closure_remarks[:50]}...",
            is_system_message=True
        )
        db.add(system_thread)

        vessel = await db.get(Vessel, defect.vessel_imo)
        vessel_name = vessel.name if vessel else defect.vessel_imo

        await notify_vessel_users(
            db=db,
            vessel_imo=defect.vessel_imo,
            vessel_name=vessel_name,
            title="Defect Closed",
            message=f"Defect '{defect.title}' closed with evidence.",
            exclude_user_id=current_user.id,
            defect_id=str(defect.id)
        )

        await db.commit()
        await db.refresh(defect, attribute_names=["pr_entries"])

        email_data = prepare_email_data(defect)
        background_tasks.add_task(send_defect_email, email_data, "CLOSED")

        return defect
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error closing defect: {str(e)}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.delete("/{defect_id}")
async def remove_defect(
    defect_id: UUID,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db)
):
    try:
        defect = await db.get(Defect, defect_id)
        if not defect: 
            raise HTTPException(status_code=404, detail="Defect not found")

        email_data = prepare_email_data(defect)
        
        defect.is_deleted = True 
        await db.commit()

        background_tasks.add_task(send_defect_email, email_data, "REMOVED")

        return {"message": "Defect removed and archived"}
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"❌ Error removing defect: {str(e)}")
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(e))

@router.get("/upload-sas")
async def get_upload_sas(
    file_name: str,
    current_user: User = Depends(get_current_user)
):
    try:
        timestamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        unique_id = str(uuid.uuid4())[:8]
        blob_name = f"defects/{timestamp}_{unique_id}_{file_name}"
        
        sas_url = generate_write_sas_url(blob_name)
        
        return {
            "sas_url": sas_url,
            "blob_path": blob_name
        }
    except Exception as e:
        logger.error(f"❌ Error generating SAS URL: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))