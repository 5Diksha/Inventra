from datetime import datetime
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import Product, PurchaseOrder, PurchaseOrderItem, Supplier, User, utcnow
from ..schemas import POActionRequest, POCreate, POItemOut, POReceiveRequest, POUpdate, PurchaseOrderOut
from ..services.audit import log_audit
from ..utils.formatting import format_inr
from ..services.inventory_service import apply_stock_movement

router = APIRouter(prefix="/api/purchase-orders", tags=["Purchase Orders"])


def _serialize_po(po: PurchaseOrder) -> PurchaseOrderOut:
    return PurchaseOrderOut(
        id=po.id,
        store_id=po.store_id,
        supplier_id=po.supplier_id,
        supplier_name=po.supplier.name if po.supplier else None,
        po_number=po.po_number,
        status=po.status,
        total_amount=round(float(po.total_amount), 2),
        notes=po.notes,
        expected_date=po.expected_date,
        created_at=po.created_at,
        updated_at=po.updated_at,
        items=[
            POItemOut(
                id=it.id,
                product_id=it.product_id,
                product_name=it.product.name if it.product else "Unknown",
                sku=it.product.sku if it.product else "N/A",
                quantity_ordered=it.quantity_ordered,
                quantity_received=it.quantity_received,
                unit_cost=round(float(it.unit_cost), 2),
                line_total=round(float(it.line_total), 2),
            )
            for it in po.items
        ],
    )


@router.get("", response_model=list[PurchaseOrderOut])
def list_purchase_orders(
    store_id: int | None = Query(None),
    status_filter: str | None = Query(None),
    supplier_id: int | None = Query(None),
    search: str | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(PurchaseOrder).filter(PurchaseOrder.store_id == store.id)
    if status_filter and status_filter != "all":
        q = q.filter(PurchaseOrder.status == status_filter)
    if supplier_id:
        q = q.filter(PurchaseOrder.supplier_id == supplier_id)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter(PurchaseOrder.po_number.ilike(like))
    if date_from:
        q = q.filter(PurchaseOrder.created_at >= datetime.fromisoformat(date_from))
    if date_to:
        dt_end = datetime.fromisoformat(date_to + "T23:59:59") if len(date_to) == 10 else datetime.fromisoformat(date_to)
        q = q.filter(PurchaseOrder.created_at <= dt_end)
    orders = q.order_by(PurchaseOrder.created_at.desc(), PurchaseOrder.id.desc()).all()
    return [_serialize_po(po) for po in orders]


@router.post("", response_model=PurchaseOrderOut, status_code=status.HTTP_201_CREATED)
def create_purchase_order(
    payload: POCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    supplier = db.query(Supplier).filter(Supplier.id == payload.supplier_id, Supplier.store_id == store.id).first()
    if not supplier:
        raise HTTPException(status_code=400, detail="Supplier not found in this store")

    po_number = f"PO-{utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    po = PurchaseOrder(
        store_id=store.id,
        supplier_id=supplier.id,
        po_number=po_number,
        status=payload.status,
        total_amount=0.0,
        notes=payload.notes,
        expected_date=payload.expected_date,
        created_by=current_user.id,
    )
    db.add(po)
    db.flush()

    total_amount = 0.0
    seen_products: set[int] = set()
    for item_in in payload.items:
        if item_in.product_id in seen_products:
            raise HTTPException(status_code=400, detail="Duplicate product lines are not allowed; combine quantities instead.")
        seen_products.add(item_in.product_id)

        product = db.query(Product).filter(Product.id == item_in.product_id, Product.store_id == store.id).first()
        if not product:
            raise HTTPException(status_code=400, detail=f"Product ID {item_in.product_id} not found in this store")
        cost = float(item_in.unit_cost if item_in.unit_cost is not None else product.cost_price)
        line_total = round(cost * item_in.quantity_ordered, 2)
        total_amount += line_total
        db.add(
            PurchaseOrderItem(
                purchase_order_id=po.id,
                product_id=product.id,
                quantity_ordered=item_in.quantity_ordered,
                quantity_received=0,
                unit_cost=cost,
                line_total=line_total,
            )
        )

    po.total_amount = round(total_amount, 2)
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="PO_CREATED",
        entity_type="purchase_order",
        entity_id=po.id,
        details=f"Created PO {po.po_number} ({po.status}) for supplier '{supplier.name}' total {format_inr(po.total_amount)}.",
    )
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


def _get_po_for_user(db: Session, po_id: int, current_user: User) -> PurchaseOrder:
    po = db.query(PurchaseOrder).filter(PurchaseOrder.id == po_id).first()
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    verify_store_access(db, po.store_id, current_user)
    return po


@router.put("/{po_id}", response_model=PurchaseOrderOut)
def update_purchase_order(
    po_id: int,
    payload: POUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    po = _get_po_for_user(db, po_id, current_user)
    if po.status not in ("Draft", "Pending"):
        raise HTTPException(status_code=400, detail=f"Only Draft or Pending purchase orders can be edited (current: '{po.status}')")

    if payload.supplier_id is not None:
        sup = db.query(Supplier).filter(Supplier.id == payload.supplier_id, Supplier.store_id == po.store_id).first()
        if not sup:
            raise HTTPException(status_code=400, detail="Supplier not found in this store")
        po.supplier_id = sup.id
    if payload.notes is not None:
        po.notes = payload.notes
    if payload.expected_date is not None:
        po.expected_date = payload.expected_date

    if payload.items is not None:
        seen: set[int] = set()
        for existing_item in list(po.items):
            db.delete(existing_item)
        db.flush()

        total_amt = 0.0
        for item_in in payload.items:
            if item_in.product_id in seen:
                raise HTTPException(status_code=400, detail="Duplicate product lines are not allowed")
            seen.add(item_in.product_id)
            prod = db.query(Product).filter(Product.id == item_in.product_id, Product.store_id == po.store_id).first()
            if not prod:
                raise HTTPException(status_code=400, detail=f"Product ID {item_in.product_id} not found in this store")
            cost = float(item_in.unit_cost if item_in.unit_cost is not None else prod.cost_price)
            lt = round(cost * item_in.quantity_ordered, 2)
            total_amt += lt
            db.add(
                PurchaseOrderItem(
                    purchase_order_id=po.id,
                    product_id=prod.id,
                    quantity_ordered=item_in.quantity_ordered,
                    quantity_received=0,
                    unit_cost=cost,
                    line_total=lt,
                )
            )
        po.total_amount = round(total_amt, 2)

    log_audit(
        db,
        user_id=current_user.id,
        store_id=po.store_id,
        action="PO_UPDATED",
        entity_type="purchase_order",
        entity_id=po.id,
        details=f"Updated {po.po_number} ({po.status}), new total {format_inr(po.total_amount)}.",
    )
    db.commit()
    db.refresh(po)
    return _serialize_po(po)
    if not po:
        raise HTTPException(status_code=404, detail="Purchase order not found")
    verify_store_access(db, po.store_id, current_user)
    return po


@router.post("/{po_id}/submit", response_model=PurchaseOrderOut)
def submit_po(po_id: int, current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    po = _get_po_for_user(db, po_id, current_user)
    if po.status != "Draft":
        raise HTTPException(status_code=400, detail="Only Draft orders can be submitted for approval")
    po.status = "Pending"
    log_audit(db, user_id=current_user.id, store_id=po.store_id, action="PO_SUBMITTED", entity_type="purchase_order", entity_id=po.id, details=f"Submitted {po.po_number} for approval.")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/approve", response_model=PurchaseOrderOut)
def approve_po(
    po_id: int,
    payload: POActionRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    po = _get_po_for_user(db, po_id, current_user)
    if po.status not in ("Draft", "Pending"):
        raise HTTPException(status_code=400, detail=f"Cannot approve PO in status '{po.status}'")
    po.status = "Approved"
    po.approved_by = current_user.id
    po.approved_at = utcnow()
    if payload and payload.notes:
        po.notes = payload.notes
    log_audit(db, user_id=current_user.id, store_id=po.store_id, action="PO_APPROVED", entity_type="purchase_order", entity_id=po.id, details=f"Approved PO {po.po_number}.")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/reject", response_model=PurchaseOrderOut)
def reject_po(
    po_id: int,
    payload: POActionRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    po = _get_po_for_user(db, po_id, current_user)
    if po.status not in ("Draft", "Pending"):
        raise HTTPException(status_code=400, detail=f"Cannot reject PO in status '{po.status}'")
    po.status = "Rejected"
    if payload and payload.notes:
        po.notes = payload.notes
    log_audit(db, user_id=current_user.id, store_id=po.store_id, action="PO_REJECTED", entity_type="purchase_order", entity_id=po.id, details=f"Rejected PO {po.po_number}.")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/cancel", response_model=PurchaseOrderOut)
def cancel_po(
    po_id: int,
    payload: POActionRequest | None = None,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    po = _get_po_for_user(db, po_id, current_user)
    if po.status in ("Received", "Partially received", "Rejected", "Cancelled"):
        raise HTTPException(status_code=400, detail=f"Cannot cancel PO in status '{po.status}'")
    po.status = "Cancelled"
    if payload and payload.notes:
        po.notes = payload.notes
    log_audit(db, user_id=current_user.id, store_id=po.store_id, action="PO_CANCELLED", entity_type="purchase_order", entity_id=po.id, details=f"Cancelled PO {po.po_number}.")
    db.commit()
    db.refresh(po)
    return _serialize_po(po)


@router.post("/{po_id}/receive", response_model=PurchaseOrderOut)
def receive_po(
    po_id: int,
    payload: POReceiveRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    Receives ordered quantities partially or fully.
    Strictly checks remaining unreceived quantity so duplicate inventory additions are impossible.
    """
    po = _get_po_for_user(db, po_id, current_user)
    if po.status not in ("Approved", "Partially received"):
        raise HTTPException(
            status_code=400,
            detail=f"PO must be Approved or Partially received before receiving inventory (current: '{po.status}')",
        )

    items_by_id = {it.id: it for it in po.items}
    total_received_this_call = 0

    for rec in payload.items:
        item = items_by_id.get(rec.item_id)
        if not item:
            raise HTTPException(status_code=400, detail=f"PO item ID {rec.item_id} does not belong to {po.po_number}")
        remaining = item.quantity_ordered - item.quantity_received
        if remaining <= 0:
            raise HTTPException(status_code=400, detail=f"Item '{item.product.name}' has already been fully received")
        if rec.receive_quantity > remaining:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot receive {rec.receive_quantity} units for '{item.product.name}'; only {remaining} remaining.",
            )
        item.quantity_received += rec.receive_quantity
        total_received_this_call += rec.receive_quantity

        apply_stock_movement(
            db,
            product=item.product,
            movement_type="purchase_receive",
            quantity_change=rec.receive_quantity,
            reference_type="purchase_order",
            reference_id=po.id,
            notes=payload.notes or f"Received {rec.receive_quantity} units against {po.po_number}",
            user_id=current_user.id,
        )

    all_received = all(it.quantity_received >= it.quantity_ordered for it in po.items)
    po.status = "Received" if all_received else "Partially received"

    log_audit(
        db,
        user_id=current_user.id,
        store_id=po.store_id,
        action="PO_RECEIVED",
        entity_type="purchase_order",
        entity_id=po.id,
        details=f"Received {total_received_this_call} unit(s) for {po.po_number}; new status: {po.status}.",
    )
    db.commit()
    db.refresh(po)
    return _serialize_po(po)
