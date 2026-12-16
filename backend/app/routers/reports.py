from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store
from ..database import get_db
from ..models import User
from ..services.report_service import export_report_csv, export_report_pdf, generate_report_data

router = APIRouter(prefix="/api/reports", tags=["Reports"])

VALID_REPORT_TYPES = {
    "inventory",
    "sales",
    "purchases",
    "low_stock",
    "product_performance",
    "supplier",
    "valuation",
}


@router.get("")
def get_report(
    report_type: str = Query("inventory"),
    store_id: int | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    product_id: int | None = Query(None),
    category: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if report_type not in VALID_REPORT_TYPES:
        raise HTTPException(status_code=400, detail=f"Invalid report_type. Choose from: {', '.join(sorted(VALID_REPORT_TYPES))}")
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    return generate_report_data(
        db,
        store=store,
        report_type=report_type,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        category=category if category != "all" else None,
    )


@router.get("/export/csv")
def download_report_csv(
    report_type: str = Query("inventory"),
    store_id: int | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    product_id: int | None = Query(None),
    category: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if report_type not in VALID_REPORT_TYPES:
        raise HTTPException(status_code=400, detail="Invalid report_type")
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    report = generate_report_data(
        db,
        store=store,
        report_type=report_type,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        category=category if category != "all" else None,
    )
    csv_bytes = export_report_csv(report)
    filename = f"inventra_{report_type}_{store.code}.csv"
    return Response(
        content=csv_bytes,
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/export/pdf")
def download_report_pdf(
    report_type: str = Query("inventory"),
    store_id: int | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    product_id: int | None = Query(None),
    category: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if report_type not in VALID_REPORT_TYPES:
        raise HTTPException(status_code=400, detail="Invalid report_type")
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    report = generate_report_data(
        db,
        store=store,
        report_type=report_type,
        date_from=date_from,
        date_to=date_to,
        product_id=product_id,
        category=category if category != "all" else None,
    )
    pdf_bytes = export_report_pdf(report)
    filename = f"inventra_{report_type}_{store.code}.pdf"
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
