from collections import defaultdict
from datetime import datetime
from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store
from ..database import get_db
from ..models import InventoryMovement, Product, PurchaseOrder, Sale, Store, Supplier, User
from ..services.inventory_service import compute_stock_status
from ..utils.formatting import format_inr

router = APIRouter(prefix="/api/analytics", tags=["Analytics"])


@router.get("/dashboard")
def shopkeeper_dashboard(
    store_id: int | None = Query(None),
    date_from: str | None = Query(None),
    date_to: str | None = Query(None),
    product_id: int | None = Query(None),
    category: str | None = Query(None),
    supplier_id: int | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    dt_from = datetime.fromisoformat(date_from) if date_from else None
    dt_to = datetime.fromisoformat(date_to + "T23:59:59") if date_to and len(date_to) == 10 else (datetime.fromisoformat(date_to) if date_to else None)

    prod_q = db.query(Product).filter(Product.store_id == store.id)
    if product_id:
        prod_q = prod_q.filter(Product.id == product_id)
    if category and category != "all":
        prod_q = prod_q.filter(Product.category == category)
    if supplier_id:
        prod_q = prod_q.filter(Product.supplier_id == supplier_id)
    products = prod_q.order_by(Product.name.asc()).all()
    filtered_product_ids = {p.id for p in products}

    all_store_products = db.query(Product).filter(Product.store_id == store.id).all()
    all_categories = sorted({p.category for p in all_store_products if p.category})
    all_suppliers = db.query(Supplier).filter(Supplier.store_id == store.id).order_by(Supplier.name.asc()).all()

    total_inventory_value = sum(p.current_stock * p.cost_price for p in products)
    low_stock_count = sum(1 for p in products if compute_stock_status(p) == "low_stock")
    out_of_stock_count = sum(1 for p in products if compute_stock_status(p) == "out_of_stock")

    # Sales filtered
    sq = db.query(Sale).filter(Sale.store_id == store.id)
    if dt_from:
        sq = sq.filter(Sale.transaction_date >= dt_from)
    if dt_to:
        sq = sq.filter(Sale.transaction_date <= dt_to)
    sales = sq.order_by(Sale.transaction_date.asc()).all()

    daily_map: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "units": 0})
    monthly_map: dict[str, dict] = defaultdict(lambda: {"revenue": 0.0, "units": 0})
    product_sales_map: dict[int, dict] = defaultdict(lambda: {"units": 0, "revenue": 0.0, "name": "", "sku": ""})

    total_sales_revenue = 0.0
    total_units_sold = 0
    matching_sale_count = 0

    for s in sales:
        sale_rev = 0.0
        sale_units = 0
        for it in s.items:
            if it.product_id not in filtered_product_ids:
                continue
            net_qty = max(0, it.quantity - it.returned_quantity)
            rev = net_qty * it.unit_price
            sale_rev += rev
            sale_units += net_qty
            p_entry = product_sales_map[it.product_id]
            p_entry["units"] += net_qty
            p_entry["revenue"] += rev
            p_entry["name"] = it.product.name if it.product else f"Product #{it.product_id}"
            p_entry["sku"] = it.product.sku if it.product else ""

        if sale_units > 0 or (not product_id and not category and not supplier_id):
            matching_sale_count += 1
        total_sales_revenue += sale_rev
        total_units_sold += sale_units
        day_key = s.transaction_date.strftime("%Y-%m-%d")
        month_key = s.transaction_date.strftime("%Y-%m")
        daily_map[day_key]["revenue"] += sale_rev
        daily_map[day_key]["units"] += sale_units
        monthly_map[month_key]["revenue"] += sale_rev
        monthly_map[month_key]["units"] += sale_units

    daily_sales_trends = [
        {"date": k, "revenue": round(v["revenue"], 2), "units": v["units"]}
        for k, v in sorted(daily_map.items())
    ]
    monthly_sales_trends = [
        {"month": k, "revenue": round(v["revenue"], 2), "units": v["units"]}
        for k, v in sorted(monthly_map.items())
    ]

    # Cumulative + daily revenue trend
    cum_rev = 0.0
    revenue_trends = []
    for row in daily_sales_trends:
        cum_rev += row["revenue"]
        revenue_trends.append({
            "date": row["date"],
            "daily_revenue": row["revenue"],
            "cumulative_revenue": round(cum_rev, 2),
        })

    # Product stock & valuation charts
    stock_by_product = [
        {
            "name": p.name[:22] + ("..." if len(p.name) > 22 else ""),
            "sku": p.sku,
            "current_stock": p.current_stock,
            "reorder_level": p.reorder_level,
            "safety_stock": p.safety_stock,
            "cost_valuation": round(p.current_stock * p.cost_price, 2),
            "retail_valuation": round(p.current_stock * p.unit_price, 2),
        }
        for p in products[:15]
    ]

    cat_map: dict[str, dict] = defaultdict(lambda: {"sku_count": 0, "total_units": 0, "valuation": 0.0})
    for p in products:
        c = cat_map[p.category]
        c["sku_count"] += 1
        c["total_units"] += p.current_stock
        c["valuation"] += p.current_stock * p.cost_price
    category_distribution = [
        {
            "category": cat,
            "sku_count": vals["sku_count"],
            "total_units": vals["total_units"],
            "valuation": round(vals["valuation"], 2),
        }
        for cat, vals in sorted(cat_map.items())
    ]

    top_selling_products = sorted(
        [
            {
                "product_id": pid,
                "name": vals["name"][:24] + ("..." if len(vals["name"]) > 24 else ""),
                "sku": vals["sku"],
                "units_sold": vals["units"],
                "revenue": round(vals["revenue"], 2),
            }
            for pid, vals in product_sales_map.items()
        ],
        key=lambda x: x["units_sold"],
        reverse=True,
    )[:8]

    # Purchase Orders status & Supplier analysis
    po_q = db.query(PurchaseOrder).filter(PurchaseOrder.store_id == store.id)
    if dt_from:
        po_q = po_q.filter(PurchaseOrder.created_at >= dt_from)
    if dt_to:
        po_q = po_q.filter(PurchaseOrder.created_at <= dt_to)
    if supplier_id:
        po_q = po_q.filter(PurchaseOrder.supplier_id == supplier_id)
    pos = po_q.all()

    po_status_map: dict[str, dict] = defaultdict(lambda: {"count": 0, "total_amount": 0.0})
    pending_po_count = 0
    for po in pos:
        po_status_map[po.status]["count"] += 1
        po_status_map[po.status]["total_amount"] += po.total_amount
        if po.status in ("Draft", "Pending", "Approved", "Partially received"):
            pending_po_count += 1

    purchase_order_status = [
        {"status": st, "count": v["count"], "total_amount": round(v["total_amount"], 2)}
        for st, v in po_status_map.items()
    ]

    supplier_analysis = []
    for sup in all_suppliers:
        if supplier_id and sup.id != supplier_id:
            continue
        sup_pos = [po for po in pos if po.supplier_id == sup.id and po.status not in ("Rejected", "Cancelled")]
        sup_prods = [p for p in products if p.supplier_id == sup.id]
        supplier_analysis.append({
            "supplier_id": sup.id,
            "name": sup.name[:22] + ("..." if len(sup.name) > 22 else ""),
            "product_count": len(sup_prods),
            "po_count": len(sup_pos),
            "total_spend": round(sum(po.total_amount for po in sup_pos), 2),
            "lead_time_days": sup.lead_time_days,
        })

    recent_movements = (
        db.query(InventoryMovement)
        .filter(InventoryMovement.store_id == store.id)
        .order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc())
        .limit(8)
        .all()
    )

    return {
        "store": {
            "id": store.id,
            "name": store.name,
            "code": store.code,
            "currency": store.currency,
        },
        "filter_options": {
            "categories": all_categories,
            "products": [{"id": p.id, "name": p.name, "sku": p.sku} for p in all_store_products],
            "suppliers": [{"id": s.id, "name": s.name} for s in all_suppliers],
        },
        "kpis": {
            "total_products": len(products),
            "total_inventory_value": round(total_inventory_value, 2),
            "total_sales": round(total_sales_revenue, 2),
            "total_sales_count": matching_sale_count,
            "total_units_sold": total_units_sold,
            "low_stock_products": low_stock_count,
            "out_of_stock_products": out_of_stock_count,
            "pending_purchase_orders": pending_po_count,
            "recent_activity_count": len(recent_movements),
        },
        "recent_activity": [
            {
                "id": m.id,
                "product_name": m.product.name if m.product else "Unknown",
                "sku": m.product.sku if m.product else "",
                "movement_type": m.movement_type,
                "quantity_change": m.quantity_change,
                "stock_after": m.stock_after,
                "notes": m.notes,
                "created_at": m.created_at,
            }
            for m in recent_movements
        ],
        "charts": {
            "daily_sales_trends": daily_sales_trends,
            "monthly_sales_trends": monthly_sales_trends,
            "revenue_trends": revenue_trends,
            "stock_by_product": stock_by_product,
            "category_distribution": category_distribution,
            "top_selling_products": top_selling_products,
            "purchase_order_status": purchase_order_status,
            "supplier_analysis": supplier_analysis,
        },
    }


@router.get("/search")
def global_search(
    q: str = Query(..., min_length=1),
    store_id: int | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    term = f"%{q.strip()}%"
    results: list[dict] = []

    if current_user.role == "admin":
        users = db.query(User).filter((User.full_name.ilike(term)) | (User.email.ilike(term))).limit(5).all()
        for u in users:
            results.append({"kind": "Account", "title": u.full_name, "subtitle": f"{u.email} ({u.role})", "path": "/admin"})
        stores = db.query(Store).filter((Store.name.ilike(term)) | (Store.code.ilike(term))).limit(5).all()
        for st in stores:
            results.append({"kind": "Store", "title": st.name, "subtitle": st.code, "path": "/admin"})
        return results

    store = resolve_user_store(db, current_user, store_id, allow_admin_read=False)
    prods = (
        db.query(Product)
        .filter(Product.store_id == store.id, (Product.name.ilike(term)) | (Product.sku.ilike(term)) | (Product.category.ilike(term)))
        .limit(5)
        .all()
    )
    for p in prods:
        results.append({"kind": "Product", "title": p.name, "subtitle": f"{p.sku} · Stock: {p.current_stock}", "path": "/products"})

    sups = db.query(Supplier).filter(Supplier.store_id == store.id, Supplier.name.ilike(term)).limit(3).all()
    for s in sups:
        results.append({"kind": "Supplier", "title": s.name, "subtitle": s.email or "Vendor", "path": "/suppliers"})

    pos = db.query(PurchaseOrder).filter(PurchaseOrder.store_id == store.id, PurchaseOrder.po_number.ilike(term)).limit(3).all()
    for po in pos:
        results.append({"kind": "Purchase Order", "title": po.po_number, "subtitle": f"{po.status} · {format_inr(po.total_amount)}", "path": "/purchase-orders"})

    sales = db.query(Sale).filter(Sale.store_id == store.id, (Sale.invoice_number.ilike(term)) | (Sale.customer_name.ilike(term))).limit(3).all()
    for sl in sales:
        results.append({"kind": "Sale", "title": sl.invoice_number, "subtitle": f"{sl.customer_name or 'Walk-in Grahak'} · {format_inr(sl.total_amount)}", "path": "/sales"})

    return results
