from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import Product, PurchaseOrder, Supplier, User
from ..schemas import SupplierCreate, SupplierOut, SupplierProductMapRequest, SupplierUpdate
from ..services.audit import log_audit

router = APIRouter(prefix="/api/suppliers", tags=["Suppliers"])


def _serialize_supplier(db: Session, sup: Supplier) -> SupplierOut:
    prod_cnt = db.query(func.count(Product.id)).filter(Product.supplier_id == sup.id).scalar() or 0
    po_cnt = db.query(func.count(PurchaseOrder.id)).filter(PurchaseOrder.supplier_id == sup.id).scalar() or 0
    po_amt = (
        db.query(func.coalesce(func.sum(PurchaseOrder.total_amount), 0.0))
        .filter(PurchaseOrder.supplier_id == sup.id, PurchaseOrder.status.notin_(["Rejected", "Cancelled"]))
        .scalar()
        or 0.0
    )
    return SupplierOut(
        id=sup.id,
        store_id=sup.store_id,
        name=sup.name,
        contact_person=sup.contact_person,
        phone=sup.phone,
        email=sup.email,
        address=sup.address,
        state=sup.state,
        pincode=sup.pincode,
        gstin=sup.gstin,
        lead_time_days=sup.lead_time_days,
        is_active=sup.is_active,
        created_at=sup.created_at,
        product_count=int(prod_cnt),
        purchase_order_count=int(po_cnt),
        total_purchased_amount=round(float(po_amt), 2),
    )


@router.get("", response_model=list[SupplierOut])
def list_suppliers(
    store_id: int | None = Query(None),
    search: str | None = Query(None),
    status_filter: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(Supplier).filter(Supplier.store_id == store.id)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter(
            (Supplier.name.ilike(like))
            | (Supplier.contact_person.ilike(like))
            | (Supplier.email.ilike(like))
        )
    if status_filter == "active":
        q = q.filter(Supplier.is_active == True)
    elif status_filter == "inactive":
        q = q.filter(Supplier.is_active == False)

    suppliers = q.order_by(Supplier.name.asc()).all()
    return [_serialize_supplier(db, s) for s in suppliers]


@router.post("", response_model=SupplierOut, status_code=status.HTTP_201_CREATED)
def create_supplier(
    payload: SupplierCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    sup = Supplier(
        store_id=store.id,
        name=payload.name.strip(),
        contact_person=payload.contact_person,
        phone=payload.phone,
        email=payload.email,
        address=payload.address,
        state=payload.state,
        pincode=payload.pincode,
        gstin=payload.gstin.strip().upper() if payload.gstin else None,
        lead_time_days=payload.lead_time_days,
    )
    db.add(sup)
    db.flush()
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="SUPPLIER_CREATED",
        entity_type="supplier",
        entity_id=sup.id,
        details=f"Added supplier '{sup.name}' to store {store.code}.",
    )
    db.commit()
    db.refresh(sup)
    return _serialize_supplier(db, sup)


@router.put("/{supplier_id}", response_model=SupplierOut)
def update_supplier(
    supplier_id: int,
    payload: SupplierUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    verify_store_access(db, sup.store_id, current_user)

    for field in ["name", "contact_person", "phone", "email", "address", "state", "pincode", "gstin", "lead_time_days", "is_active"]:
        val = getattr(payload, field)
        if val is not None:
            cleaned = val.strip() if isinstance(val, str) else val
            if field == "gstin" and isinstance(cleaned, str):
                cleaned = cleaned.upper() or None
            setattr(sup, field, cleaned)

    log_audit(
        db,
        user_id=current_user.id,
        store_id=sup.store_id,
        action="SUPPLIER_UPDATED",
        entity_type="supplier",
        entity_id=sup.id,
        details=f"Updated supplier '{sup.name}'.",
    )
    db.commit()
    db.refresh(sup)
    return _serialize_supplier(db, sup)


@router.get("/{supplier_id}/details")
def get_supplier_details(
    supplier_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    verify_store_access(db, sup.store_id, current_user, allow_admin_read=True)

    products = [
        {"id": p.id, "sku": p.sku, "name": p.name, "current_stock": p.current_stock, "cost_price": p.cost_price}
        for p in sup.products
    ]
    orders = (
        db.query(PurchaseOrder)
        .filter(PurchaseOrder.supplier_id == sup.id)
        .order_by(PurchaseOrder.created_at.desc())
        .all()
    )
    history = [
        {
            "id": po.id,
            "po_number": po.po_number,
            "status": po.status,
            "total_amount": po.total_amount,
            "created_at": po.created_at,
        }
        for po in orders
    ]
    return {"supplier": _serialize_supplier(db, sup), "products": products, "purchase_history": history}


@router.put("/{supplier_id}/products")
def update_supplier_products(
    supplier_id: int,
    payload: SupplierProductMapRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    verify_store_access(db, sup.store_id, current_user)

    target_ids = set(payload.product_ids)
    store_products = db.query(Product).filter(Product.store_id == sup.store_id).all()
    valid_ids = {p.id for p in store_products}
    invalid = target_ids - valid_ids
    if invalid:
        raise HTTPException(status_code=400, detail="One or more selected products do not belong to this store")

    mapped_count = 0
    for p in store_products:
        if p.id in target_ids:
            p.supplier_id = sup.id
            mapped_count += 1
        elif p.supplier_id == sup.id:
            p.supplier_id = None

    log_audit(
        db,
        user_id=current_user.id,
        store_id=sup.store_id,
        action="SUPPLIER_PRODUCTS_MAPPED",
        entity_type="supplier",
        entity_id=sup.id,
        details=f"Updated product-supplier mapping for '{sup.name}': {mapped_count} product(s) assigned.",
    )
    db.commit()
    return {"supplier_id": sup.id, "mapped_count": mapped_count, "message": f"Mapped {mapped_count} product(s) to {sup.name}."}


@router.delete("/{supplier_id}")
def delete_supplier(
    supplier_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sup = db.query(Supplier).filter(Supplier.id == supplier_id).first()
    if not sup:
        raise HTTPException(status_code=404, detail="Supplier not found")
    verify_store_access(db, sup.store_id, current_user)

    has_po = db.query(PurchaseOrder.id).filter(PurchaseOrder.supplier_id == sup.id).first() is not None
    if has_po:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete supplier with existing purchase orders. Deactivate the supplier instead.",
        )

    sup_name = sup.name
    store_id = sup.store_id
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store_id,
        action="SUPPLIER_DELETED",
        entity_type="supplier",
        entity_id=sup.id,
        details=f"Deleted supplier '{sup_name}'.",
    )
    db.delete(sup)
    db.commit()
    return {"message": f"Supplier '{sup_name}' deleted"}
