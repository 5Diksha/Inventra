from datetime import datetime
import uuid
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import Product, Sale, SaleItem, User, utcnow
from ..schemas import SaleCreate, SaleItemOut, SaleOut, SaleReturnRequest
from ..services.audit import log_audit
from ..services.inventory_service import apply_stock_movement
from ..utils.formatting import format_inr

router = APIRouter(prefix="/api/sales", tags=["Sales"])


def _serialize_sale(sale: Sale) -> SaleOut:
    return SaleOut(
        id=sale.id,
        store_id=sale.store_id,
        invoice_number=sale.invoice_number,
        customer_name=sale.customer_name,
        transaction_date=sale.transaction_date,
        status=sale.status,
        total_amount=round(float(sale.total_amount), 2),
        notes=sale.notes,
        created_at=sale.created_at,
        items=[
            SaleItemOut(
                id=it.id,
                product_id=it.product_id,
                product_name=it.product.name if it.product else "Unknown",
                sku=it.product.sku if it.product else "N/A",
                quantity=it.quantity,
                returned_quantity=it.returned_quantity,
                unit_price=round(float(it.unit_price), 2),
                line_total=round(float(it.line_total), 2),
            )
            for it in sale.items
        ],
    )


@router.get("", response_model=list[SaleOut])
def list_sales(
    store_id: int | None = Query(None),
    search: str | None = Query(None),
    status_filter: str | None = Query(None),
    product_id: int | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(Sale).filter(Sale.store_id == store.id)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Sale.invoice_number.ilike(like)) | (Sale.customer_name.ilike(like)))
    if status_filter and status_filter != "all":
        q = q.filter(Sale.status == status_filter)
    if product_id:
        q = q.join(SaleItem, SaleItem.sale_id == Sale.id).filter(SaleItem.product_id == product_id).distinct()
    if date_from:
        q = q.filter(Sale.transaction_date >= datetime.fromisoformat(date_from))
    if date_to:
        dt_end = datetime.fromisoformat(date_to + "T23:59:59") if len(date_to) == 10 else datetime.fromisoformat(date_to)
        q = q.filter(Sale.transaction_date <= dt_end)

    sales = q.order_by(Sale.transaction_date.desc(), Sale.id.desc()).all()
    return [_serialize_sale(s) for s in sales]


@router.post("", response_model=SaleOut, status_code=status.HTTP_201_CREATED)
def create_sale(
    payload: SaleCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    tx_date = payload.transaction_date or utcnow()
    invoice_num = f"INV-{utcnow().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"

    sale = Sale(
        store_id=store.id,
        invoice_number=invoice_num,
        customer_name=payload.customer_name or "Walk-in Grahak",
        transaction_date=tx_date,
        status="Completed",
        total_amount=0.0,
        notes=payload.notes,
        created_by=current_user.id,
    )
    db.add(sale)
    db.flush()

    # Validate stock & deduct atomically
    total_amount = 0.0
    aggregated_qty: dict[int, int] = {}
    for item in payload.items:
        aggregated_qty[item.product_id] = aggregated_qty.get(item.product_id, 0) + item.quantity

    products_map: dict[int, Product] = {}
    for pid, total_req_qty in aggregated_qty.items():
        product = db.query(Product).filter(Product.id == pid, Product.store_id == store.id).first()
        if not product:
            raise HTTPException(status_code=400, detail=f"Product ID {pid} not found in this store")
        if not store.allow_negative_stock and product.current_stock < total_req_qty:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient stock for '{product.name}' ({product.sku}): requested {total_req_qty}, available {product.current_stock}.",
            )
        products_map[pid] = product

    for item in payload.items:
        product = products_map[item.product_id]
        price = float(item.unit_price if item.unit_price is not None else product.unit_price)
        line_total = round(price * item.quantity, 2)
        total_amount += line_total
        db.add(
            SaleItem(
                sale_id=sale.id,
                product_id=product.id,
                quantity=item.quantity,
                returned_quantity=0,
                unit_price=price,
                line_total=line_total,
            )
        )
        apply_stock_movement(
            db,
            product=product,
            movement_type="sale_deduction",
            quantity_change=-item.quantity,
            reference_type="sale",
            reference_id=sale.id,
            notes=f"Sale {invoice_num}",
            user_id=current_user.id,
        )

    sale.total_amount = round(total_amount, 2)
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="SALE_CREATED",
        entity_type="sale",
        entity_id=sale.id,
        details=f"Recorded sale {sale.invoice_number} totaling {format_inr(sale.total_amount)}.",
    )
    db.commit()
    db.refresh(sale)
    return _serialize_sale(sale)


@router.post("/{sale_id}/return", response_model=SaleOut)
def process_sale_return(
    sale_id: int,
    payload: SaleReturnRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sale = db.query(Sale).filter(Sale.id == sale_id).first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale transaction not found")
    verify_store_access(db, sale.store_id, current_user)

    if sale.status == "Returned":
        raise HTTPException(status_code=400, detail="All items on this sale have already been returned")

    items_by_id = {it.id: it for it in sale.items}
    returned_units_total = 0

    for ret in payload.items:
        item = items_by_id.get(ret.sale_item_id)
        if not item:
            raise HTTPException(status_code=400, detail=f"Sale item ID {ret.sale_item_id} does not belong to {sale.invoice_number}")
        returnable = item.quantity - item.returned_quantity
        if ret.return_quantity > returnable:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot return {ret.return_quantity} units of '{item.product.name}'; only {returnable} unit(s) remain returnable.",
            )
        item.returned_quantity += ret.return_quantity
        returned_units_total += ret.return_quantity

        apply_stock_movement(
            db,
            product=item.product,
            movement_type="sale_return",
            quantity_change=ret.return_quantity,
            reference_type="sale",
            reference_id=sale.id,
            notes=payload.reason or f"Customer return on {sale.invoice_number}",
            user_id=current_user.id,
        )

    all_returned = all(it.returned_quantity >= it.quantity for it in sale.items)
    sale.status = "Returned" if all_returned else "Partially returned"

    log_audit(
        db,
        user_id=current_user.id,
        store_id=sale.store_id,
        action="SALE_RETURN_PROCESSED",
        entity_type="sale",
        entity_id=sale.id,
        details=f"Processed return of {returned_units_total} unit(s) on {sale.invoice_number}; status -> {sale.status}.",
    )
    db.commit()
    db.refresh(sale)
    return _serialize_sale(sale)
