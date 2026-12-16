from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from sqlalchemy.orm import Session
from ..auth import get_current_user, verify_store_access
from ..database import get_db
from ..models import User
from ..schemas import CSVCommitRequest
from ..services.csv_service import commit_csv_import, get_sample_csv, preview_csv_import

router = APIRouter(prefix="/api/csv-import", tags=["CSV Import"])


@router.get("/sample")
def download_sample_csv(import_type: str = Query("products", pattern="^(products|opening_inventory)$")):
    filename, content = get_sample_csv(import_type)
    return Response(
        content=content,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.post("/preview")
async def preview_import(
    store_id: int = Form(...),
    import_type: str = Form(..., pattern="^(products|opening_inventory)$"),
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_store_access(db, store_id, current_user)
    raw_bytes = await file.read()
    return preview_csv_import(
        db,
        store_id=store_id,
        import_type=import_type,
        file_bytes=raw_bytes,
        filename=file.filename or "upload.csv",
    )


@router.post("/commit")
def confirm_import(
    payload: CSVCommitRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    verify_store_access(db, payload.store_id, current_user)
    return commit_csv_import(
        db,
        store_id=payload.store_id,
        user_id=current_user.id,
        import_type=payload.import_type,
        valid_rows=payload.valid_rows,
    )
