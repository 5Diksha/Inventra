from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import InventoryMovement, Product, User
from ..schemas import InventoryAdjustmentRequest, InventoryMovementOut
from ..services.audit import log_audit
from ..services.inventory_service import apply_stock_movement, compute_stock_status

router = APIRouter(prefix="/api/inventory", tags=["Inventory"])


@router.get("/overview")
def inventory_overview(
    store_id: int | None = Query(None),
    search: str | None = Query(None),
    stock_status: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(Product).filter(Product.store_id == store.id)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Product.name.ilike(like)) | (Product.sku.ilike(like)) | (Product.category.ilike(like)))
    products = q.order_by(Product.name.asc()).all()

    items = []
    total_cost_val = 0.0
    total_retail_val = 0.0
    low_count = 0
    out_count = 0

    for p in products:
        st = compute_stock_status(p)
        if st == "out_of_stock":
            out_count += 1
        elif st == "low_stock":
            low_count += 1
        cost_val = round(p.current_stock * p.cost_price, 2)
        retail_val = round(p.current_stock * p.unit_price, 2)
        total_cost_val += cost_val
        total_retail_val += retail_val
        if stock_status and stock_status != "all" and st != stock_status:
            continue
        items.append({
            "id": p.id,
            "sku": p.sku,
            "name": p.name,
            "category": p.category,
            "current_stock": p.current_stock,
            "reorder_level": p.reorder_level,
            "safety_stock": p.safety_stock,
            "cost_price": round(p.cost_price, 2),
            "unit_price": round(p.unit_price, 2),
            "cost_valuation": cost_val,
            "retail_valuation": retail_val,
            "stock_status": st,
            "supplier_name": p.supplier.name if p.supplier else None,
            "updated_at": p.updated_at,
        })

    return {
        "store_id": store.id,
        "store_name": store.name,
        "summary": {
            "total_skus": len(products),
            "total_units": sum(p.current_stock for p in products),
            "total_cost_valuation": round(total_cost_val, 2),
            "total_retail_valuation": round(total_retail_val, 2),
            "low_stock_count": low_count,
            "out_of_stock_count": out_count,
        },
        "items": items,
    }


@router.get("/movements", response_model=list[InventoryMovementOut])
def list_movements(
    store_id: int | None = Query(None),
    product_id: int | None = Query(None),
    movement_type: str | None = Query(None),
    limit: int = Query(100, ge=1, le=500),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(InventoryMovement).filter(InventoryMovement.store_id == store.id)
    if product_id:
        q = q.filter(InventoryMovement.product_id == product_id)
    if movement_type and movement_type != "all":
        q = q.filter(InventoryMovement.movement_type == movement_type)

    rows = q.order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc()).limit(limit).all()
    return [
        InventoryMovementOut(
            id=m.id,
            store_id=m.store_id,
            product_id=m.product_id,
            product_name=m.product.name if m.product else "Unknown",
            sku=m.product.sku if m.product else "N/A",
            movement_type=m.movement_type,
            quantity_change=m.quantity_change,
            stock_before=m.stock_before,
            stock_after=m.stock_after,
            reference_type=m.reference_type,
            reference_id=m.reference_id,
            notes=m.notes,
            created_at=m.created_at,
        )
        for m in rows
    ]


@router.post("/adjust")
def adjust_inventory(
    payload: InventoryAdjustmentRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    product = db.query(Product).filter(Product.id == payload.product_id, Product.store_id == store.id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found in this store")

    if payload.adjustment_type == "opening_stock":
        if product.current_stock != 0:
            raise HTTPException(
                status_code=400,
                detail="Product already has non-zero stock. Use Stock Addition or Stock Reduction instead of Opening Stock.",
            )
        delta = payload.quantity
    elif payload.adjustment_type == "adjustment_add":
        delta = payload.quantity
    else:  # adjustment_reduce
        if not store.allow_negative_stock and product.current_stock - payload.quantity < 0:
            raise HTTPException(
                status_code=400,
                detail=f"Cannot reduce stock by {payload.quantity}; only {product.current_stock} unit(s) available.",
            )
        delta = -payload.quantity

    movement = apply_stock_movement(
        db,
        product=product,
        movement_type=payload.adjustment_type,
        quantity_change=delta,
        reference_type="manual",
        reference_id=product.id,
        notes=payload.notes or f"Manual {payload.adjustment_type.replace('_', ' ')}",
        user_id=current_user.id,
    )
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="INVENTORY_ADJUSTED",
        entity_type="product",
        entity_id=product.id,
        details=f"{payload.adjustment_type} of {delta:+d} units for {product.sku} ({movement.stock_before} -> {movement.stock_after}).",
    )
    db.commit()
    db.refresh(product)
    return {
        "product_id": product.id,
        "sku": product.sku,
        "stock_before": movement.stock_before,
        "stock_after": movement.stock_after,
        "quantity_change": movement.quantity_change,
        "stock_status": compute_stock_status(product),
        "message": f"Inventory updated for {product.name}: {movement.stock_before} -> {movement.stock_after} units.",
    }
