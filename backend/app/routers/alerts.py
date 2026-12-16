import uuid
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import AlertAndRecommendation, Product, PurchaseOrder, PurchaseOrderItem, Supplier, User, utcnow
from ..schemas import AlertOut, RecommendationConfirmRequest
from ..services.audit import log_audit
from ..services.inventory_service import sync_rule_alerts_for_product

router = APIRouter(prefix="/api/alerts", tags=["Alerts & Replenishment"])


def _serialize_alert(a: AlertAndRecommendation) -> AlertOut:
    return AlertOut(
        id=a.id,
        store_id=a.store_id,
        product_id=a.product_id,
        product_name=a.product.name if a.product else "Unknown",
        sku=a.product.sku if a.product else "N/A",
        source_type=a.source_type,
        alert_type=a.alert_type,
        severity=a.severity,
        title=a.title,
        message=a.message,
        current_stock_snapshot=a.current_stock_snapshot,
        current_live_stock=a.product.current_stock if a.product else a.current_stock_snapshot,
        reorder_level_snapshot=a.reorder_level_snapshot,
        suggested_quantity=a.suggested_quantity,
        status=a.status,
        linked_po_id=a.linked_po_id,
        mode_label=a.mode_label,
        confirmed_at=a.confirmed_at,
        created_at=a.created_at,
    )


@router.get("", response_model=list[AlertOut])
def list_alerts(
    store_id: int | None = Query(None),
    source_type: str | None = Query(None, description="rule_reorder | ml_dqn_integrated | all"),
    status_filter: str | None = Query(None, description="open | confirmed | dismissed | resolved | all"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    # Refresh rule alerts lazily for consistency
    if current_user.role == "shopkeeper":
        for p in db.query(Product).filter(Product.store_id == store.id).all():
            sync_rule_alerts_for_product(db, p)
        db.commit()

    q = db.query(AlertAndRecommendation).filter(AlertAndRecommendation.store_id == store.id)
    if source_type and source_type != "all":
        q = q.filter(AlertAndRecommendation.source_type == source_type)
    if status_filter and status_filter != "all":
        q = q.filter(AlertAndRecommendation.status == status_filter)

    rows = q.order_by(AlertAndRecommendation.created_at.desc(), AlertAndRecommendation.id.desc()).all()
    return [_serialize_alert(a) for a in rows]


@router.post("/{alert_id}/confirm")
def confirm_recommendation(
    alert_id: int,
    payload: RecommendationConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = db.query(AlertAndRecommendation).filter(AlertAndRecommendation.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert or recommendation not found")
    verify_store_access(db, alert.store_id, current_user)

    if alert.status != "open":
        raise HTTPException(status_code=400, detail=f"Only open recommendations can be confirmed (current status: {alert.status})")

    product = alert.product
    qty = payload.override_quantity or alert.suggested_quantity
    if qty <= 0:
        raise HTTPException(status_code=400, detail="Replenishment quantity must be greater than zero")

    linked_po = None
    if payload.create_purchase_order:
        supplier_id = payload.supplier_id or (product.supplier_id if product else None)
        if not supplier_id:
            sup = db.query(Supplier).filter(Supplier.store_id == alert.store_id, Supplier.is_active == True).first()
            supplier_id = sup.id if sup else None
        if not supplier_id:
            raise HTTPException(status_code=400, detail="Please assign a supplier before creating a purchase order")

        po_number = f"PO-REC-{utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"
        unit_cost = product.cost_price if product else 10.0
        line_total = round(qty * unit_cost, 2)
        linked_po = PurchaseOrder(
            store_id=alert.store_id,
            supplier_id=supplier_id,
            po_number=po_number,
            status="Draft",
            total_amount=line_total,
            notes=payload.notes or f"Created upon shopkeeper confirmation of {alert.source_type} recommendation #{alert.id}",
            created_by=current_user.id,
        )
        db.add(linked_po)
        db.flush()
        db.add(
            PurchaseOrderItem(
                purchase_order_id=linked_po.id,
                product_id=alert.product_id,
                quantity_ordered=qty,
                quantity_received=0,
                unit_cost=unit_cost,
                line_total=line_total,
            )
        )

    alert.status = "confirmed"
    alert.suggested_quantity = qty
    alert.linked_po_id = linked_po.id if linked_po else None
    alert.confirmed_by = current_user.id
    alert.confirmed_at = utcnow()

    log_audit(
        db,
        user_id=current_user.id,
        store_id=alert.store_id,
        action="REPLENISHMENT_CONFIRMED",
        entity_type="alert_recommendation",
        entity_id=alert.id,
        details=(
            f"Confirmed {alert.source_type} recommendation for {product.sku if product else alert.product_id} ({qty} units). "
            + (f"Draft PO {linked_po.po_number} created." if linked_po else "Confirmed without PO.")
        ),
    )
    db.commit()
    db.refresh(alert)
    return {
        "alert": _serialize_alert(alert),
        "linked_po_number": linked_po.po_number if linked_po else None,
        "message": (
            f"Confirmed replenishment! Draft PO {linked_po.po_number} created for review."
            if linked_po
            else "Recommendation marked as confirmed."
        ),
    }


@router.post("/{alert_id}/dismiss")
def dismiss_alert(
    alert_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    alert = db.query(AlertAndRecommendation).filter(AlertAndRecommendation.id == alert_id).first()
    if not alert:
        raise HTTPException(status_code=404, detail="Alert not found")
    verify_store_access(db, alert.store_id, current_user)
    alert.status = "dismissed"
    log_audit(db, user_id=current_user.id, store_id=alert.store_id, action="ALERT_DISMISSED", entity_type="alert_recommendation", entity_id=alert.id, details=f"Dismissed alert '{alert.title}'.")
    db.commit()
    return {"message": "Alert dismissed"}
