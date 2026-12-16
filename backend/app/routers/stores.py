from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..auth import get_current_user, verify_store_access
from ..database import get_db
from ..models import Product, PurchaseOrder, Sale, Store, User
from ..schemas import StoreCreate, StoreOut, StoreUpdate
from ..services.audit import log_audit

router = APIRouter(prefix="/api/stores", tags=["Stores"])


def _serialize_store(db: Session, s: Store) -> StoreOut:
    prod_cnt = db.query(func.count(Product.id)).filter(Product.store_id == s.id).scalar() or 0
    stock_units = db.query(func.coalesce(func.sum(Product.current_stock), 0)).filter(Product.store_id == s.id).scalar() or 0
    return StoreOut(
        id=s.id,
        owner_id=s.owner_id,
        name=s.name,
        code=s.code,
        address=s.address,
        city=s.city,
        state=s.state,
        pincode=s.pincode,
        gstin=s.gstin,
        phone=s.phone,
        currency=s.currency,
        allow_negative_stock=s.allow_negative_stock,
        is_active=s.is_active,
        created_at=s.created_at,
        product_count=int(prod_cnt),
        total_stock_units=int(stock_units),
    )


@router.get("", response_model=list[StoreOut])
def list_stores(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role == "admin":
        stores = db.query(Store).order_by(Store.id.asc()).all()
    else:
        stores = db.query(Store).filter(Store.owner_id == current_user.id).order_by(Store.id.asc()).all()
    return [_serialize_store(db, s) for s in stores]


@router.post("", response_model=StoreOut, status_code=status.HTTP_201_CREATED)
def create_store(
    payload: StoreCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if current_user.role != "shopkeeper":
        raise HTTPException(status_code=403, detail="Only shopkeeper accounts own and manage operational stores")

    code = payload.code.strip().upper()
    dup = db.query(Store).filter(Store.owner_id == current_user.id, Store.code == code).first()
    if dup:
        raise HTTPException(status_code=400, detail=f"Store code '{code}' already exists in your account")

    store = Store(
        owner_id=current_user.id,
        name=payload.name.strip(),
        code=code,
        address=payload.address,
        city=payload.city,
        state=payload.state,
        pincode=payload.pincode,
        gstin=payload.gstin.strip().upper() if payload.gstin else None,
        phone=payload.phone,
        currency=(payload.currency or "INR").upper(),
        allow_negative_stock=payload.allow_negative_stock,
    )
    db.add(store)
    db.flush()
    if not current_user.active_store_id:
        current_user.active_store_id = store.id

    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="STORE_CREATED",
        entity_type="store",
        entity_id=store.id,
        details=f"Created store '{store.name}' ({store.code}).",
    )
    db.commit()
    db.refresh(store)
    return _serialize_store(db, store)


@router.put("/{store_id}", response_model=StoreOut)
def update_store(
    store_id: int,
    payload: StoreUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, store_id, current_user)
    if payload.code is not None:
        new_code = payload.code.strip().upper()
        dup = db.query(Store).filter(Store.owner_id == current_user.id, Store.code == new_code, Store.id != store.id).first()
        if dup:
            raise HTTPException(status_code=400, detail=f"Store code '{new_code}' already exists")
        store.code = new_code
    if payload.name is not None:
        store.name = payload.name.strip()
    if payload.address is not None:
        store.address = payload.address
    if payload.city is not None:
        store.city = payload.city
    if payload.state is not None:
        store.state = payload.state
    if payload.pincode is not None:
        store.pincode = payload.pincode
    if payload.gstin is not None:
        store.gstin = payload.gstin.strip().upper() if payload.gstin.strip() else None
    if payload.phone is not None:
        store.phone = payload.phone
    if payload.currency is not None:
        store.currency = payload.currency.upper()
    if payload.allow_negative_stock is not None:
        store.allow_negative_stock = payload.allow_negative_stock
    if payload.is_active is not None:
        store.is_active = payload.is_active

    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="STORE_UPDATED",
        entity_type="store",
        entity_id=store.id,
        details=f"Updated store '{store.name}' ({store.code}).",
    )
    db.commit()
    db.refresh(store)
    return _serialize_store(db, store)


@router.post("/{store_id}/activate")
def activate_store(
    store_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, store_id, current_user)
    current_user.active_store_id = store.id
    db.commit()
    return {"active_store_id": store.id, "store_name": store.name, "message": f"Switched active store to {store.name}"}


@router.get("/{store_id}/summary")
def get_store_summary(
    store_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, store_id, current_user, allow_admin_read=True)
    products = db.query(Product).filter(Product.store_id == store.id).all()
    total_valuation = sum(p.current_stock * p.cost_price for p in products)
    low_stock = sum(1 for p in products if 0 < p.current_stock <= p.reorder_level)
    out_of_stock = sum(1 for p in products if p.current_stock <= 0)
    sales_cnt = db.query(func.count(Sale.id)).filter(Sale.store_id == store.id).scalar() or 0
    sales_rev = db.query(func.coalesce(func.sum(Sale.total_amount), 0.0)).filter(Sale.store_id == store.id).scalar() or 0.0
    po_cnt = db.query(func.count(PurchaseOrder.id)).filter(PurchaseOrder.store_id == store.id).scalar() or 0
    pending_po = (
        db.query(func.count(PurchaseOrder.id))
        .filter(PurchaseOrder.store_id == store.id, PurchaseOrder.status.in_(["Draft", "Pending", "Approved", "Partially received"]))
        .scalar()
        or 0
    )
    return {
        "store": _serialize_store(db, store),
        "metrics": {
            "total_cost_valuation": round(float(total_valuation), 2),
            "low_stock_count": low_stock,
            "out_of_stock_count": out_of_stock,
            "sales_count": int(sales_cnt),
            "sales_revenue": round(float(sales_rev), 2),
            "purchase_order_count": int(po_cnt),
            "pending_po_count": int(pending_po),
        },
    }


@router.delete("/{store_id}")
def delete_store(
    store_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, store_id, current_user)
    total_user_stores = db.query(func.count(Store.id)).filter(Store.owner_id == current_user.id).scalar() or 0
    if total_user_stores <= 1:
        raise HTTPException(status_code=400, detail="Cannot delete your only remaining store")

    has_orders_or_sales = (
        db.query(Sale.id).filter(Sale.store_id == store.id).first() is not None
        or db.query(PurchaseOrder.id).filter(PurchaseOrder.store_id == store.id).first() is not None
    )
    if has_orders_or_sales:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete store with historical sales or purchase orders. Deactivate the store instead to preserve audit history.",
        )

    store_name = store.name
    if current_user.active_store_id == store.id:
        other = db.query(Store).filter(Store.owner_id == current_user.id, Store.id != store.id).first()
        current_user.active_store_id = other.id if other else None

    log_audit(
        db,
        user_id=current_user.id,
        store_id=None,
        action="STORE_DELETED",
        entity_type="store",
        entity_id=store.id,
        details=f"Deleted empty store '{store_name}'.",
    )
    db.delete(store)
    db.commit()
    return {"message": f"Store '{store_name}' deleted"}
