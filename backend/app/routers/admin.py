from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..auth import require_admin
from ..database import get_db
from ..ml.research_constants import DQN_RECORDED_CONFIG, EVALUATION_37_DAY_SUMMARY, XGBOOST_RECORDED_METRICS
from ..ml.xgboost_service import xgboost_service
from ..ml.dqn_service import dqn_service
from ..models import (
    AuditLog,
    InventoryMovement,
    Product,
    PurchaseOrder,
    Sale,
    Store,
    User,
    utcnow,
)
from ..schemas import ShopkeeperStatusUpdate
from ..services.audit import log_audit

router = APIRouter(prefix="/api/admin", tags=["Admin"])


@router.get("/dashboard")
def admin_dashboard(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    total_shopkeepers = db.query(func.count(User.id)).filter(User.role == "shopkeeper").scalar() or 0
    active_shopkeepers = db.query(func.count(User.id)).filter(User.role == "shopkeeper", User.is_active == True).scalar() or 0
    total_stores = db.query(func.count(Store.id)).scalar() or 0
    total_products = db.query(func.count(Product.id)).scalar() or 0
    total_inventory_units = db.query(func.coalesce(func.sum(Product.current_stock), 0)).scalar() or 0
    total_inventory_movements = db.query(func.count(InventoryMovement.id)).scalar() or 0
    total_sales_tx = db.query(func.count(Sale.id)).scalar() or 0
    total_sales_revenue = db.query(func.coalesce(func.sum(Sale.total_amount), 0.0)).scalar() or 0.0
    total_purchase_orders = db.query(func.count(PurchaseOrder.id)).scalar() or 0

    recent_registrations = (
        db.query(User)
        .filter(User.role == "shopkeeper")
        .order_by(User.created_at.desc())
        .limit(8)
        .all()
    )

    stores = db.query(Store).order_by(Store.created_at.desc()).all()
    store_activity = []
    for st in stores:
        prod_count = db.query(func.count(Product.id)).filter(Product.store_id == st.id).scalar() or 0
        stock_units = db.query(func.coalesce(func.sum(Product.current_stock), 0)).filter(Product.store_id == st.id).scalar() or 0
        sales_count = db.query(func.count(Sale.id)).filter(Sale.store_id == st.id).scalar() or 0
        sales_rev = db.query(func.coalesce(func.sum(Sale.total_amount), 0.0)).filter(Sale.store_id == st.id).scalar() or 0.0
        po_count = db.query(func.count(PurchaseOrder.id)).filter(PurchaseOrder.store_id == st.id).scalar() or 0
        store_activity.append({
            "store_id": st.id,
            "store_name": st.name,
            "store_code": st.code,
            "city": st.city,
            "owner_name": st.owner.full_name if st.owner else "Unknown",
            "owner_email": st.owner.email if st.owner else "",
            "is_active": st.is_active,
            "product_count": prod_count,
            "stock_units": int(stock_units),
            "sales_count": sales_count,
            "sales_revenue": round(float(sales_rev), 2),
            "po_count": po_count,
        })

    # Inventory category distribution across platform
    cat_rows = (
        db.query(
            Product.category,
            func.count(Product.id).label("sku_count"),
            func.coalesce(func.sum(Product.current_stock), 0).label("total_stock"),
            func.coalesce(func.sum(Product.current_stock * Product.cost_price), 0.0).label("valuation"),
        )
        .group_by(Product.category)
        .all()
    )
    inventory_statistics = [
        {
            "category": r.category,
            "sku_count": int(r.sku_count),
            "total_stock": int(r.total_stock),
            "valuation": round(float(r.valuation), 2),
        }
        for r in cat_rows
    ]

    recent_audit = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(20)
        .all()
    )
    users_by_id = {u.id: u.email for u in db.query(User).all()}

    return {
        "kpis": {
            "total_shopkeepers": total_shopkeepers,
            "active_shopkeepers": active_shopkeepers,
            "total_stores": total_stores,
            "total_products": total_products,
            "total_inventory_units": int(total_inventory_units),
            "total_inventory_records": total_inventory_movements,
            "total_sales_transactions": total_sales_tx,
            "total_sales_revenue": round(float(total_sales_revenue), 2),
            "total_purchase_orders": total_purchase_orders,
        },
        "recent_registrations": [
            {
                "id": u.id,
                "full_name": u.full_name,
                "email": u.email,
                "is_active": u.is_active,
                "store_count": len(u.stores),
                "created_at": u.created_at,
            }
            for u in recent_registrations
        ],
        "store_activity": store_activity,
        "inventory_statistics": inventory_statistics,
        "model_overview": {
            "dqn_mode": dqn_service.get_status()["mode"],
            "xgboost_mode": "ARTIFACT_MODEL" if xgboost_service.artifacts_loaded else "DEMO_MODE",
            "dqn_config": DQN_RECORDED_CONFIG,
            "recorded_xgboost": XGBOOST_RECORDED_METRICS,
            "recorded_37_day": EVALUATION_37_DAY_SUMMARY,
        },
        "activity_history": [
            {
                "id": a.id,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "details": a.details,
                "actor_email": users_by_id.get(a.user_id, "system"),
                "created_at": a.created_at,
            }
            for a in recent_audit
        ],
    }


@router.get("/users")
def list_users(
    search: str | None = Query(None),
    status_filter: str | None = Query(None, description="active | inactive | all"),
    role_filter: str | None = Query(None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    q = db.query(User)
    if search:
        like = f"%{search.strip()}%"
        q = q.filter((User.full_name.ilike(like)) | (User.email.ilike(like)))
    if status_filter == "active":
        q = q.filter(User.is_active == True)
    elif status_filter == "inactive":
        q = q.filter(User.is_active == False)
    if role_filter and role_filter != "all":
        q = q.filter(User.role == role_filter)

    users = q.order_by(User.created_at.desc()).all()
    results = []
    for u in users:
        stores = [{"id": s.id, "name": s.name, "code": s.code, "city": s.city} for s in u.stores]
        prod_cnt = (
            db.query(func.count(Product.id))
            .join(Store, Product.store_id == Store.id)
            .filter(Store.owner_id == u.id)
            .scalar()
            or 0
        )
        results.append({
            "id": u.id,
            "full_name": u.full_name,
            "email": u.email,
            "role": u.role,
            "is_active": u.is_active,
            "phone": u.phone,
            "store_count": len(stores),
            "stores": stores,
            "product_count": int(prod_cnt),
            "created_at": u.created_at,
        })
    return results


@router.patch("/users/{user_id}")
def update_user_access(
    user_id: int,
    payload: ShopkeeperStatusUpdate,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.query(User).filter(User.id == user_id).first()
    if not target:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id and payload.is_active is False:
        raise HTTPException(status_code=400, detail="Administrator cannot deactivate their own active account")
    if target.id == admin.id and payload.role and payload.role != "admin":
        raise HTTPException(status_code=400, detail="Administrator cannot demote their own active account")

    changes = []
    if payload.is_active is not None and payload.is_active != target.is_active:
        target.is_active = payload.is_active
        changes.append(f"is_active={payload.is_active}")
    if payload.role is not None and payload.role != target.role:
        target.role = payload.role
        changes.append(f"role={payload.role}")

    if changes:
        target.updated_at = utcnow()
        log_audit(
            db,
            user_id=admin.id,
            store_id=None,
            action="ADMIN_USER_PERMISSION_UPDATE",
            entity_type="user",
            entity_id=target.id,
            details=f"Admin {admin.email} updated {target.email}: {', '.join(changes)}",
        )
        db.commit()
        db.refresh(target)

    return {
        "id": target.id,
        "full_name": target.full_name,
        "email": target.email,
        "role": target.role,
        "is_active": target.is_active,
        "message": "User permissions updated successfully",
    }
