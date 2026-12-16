from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import asc, desc
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..models import Product, PurchaseOrderItem, SaleItem, Supplier, User
from ..schemas import ProductCreate, ProductOut, ProductPaginatedOut, ProductUpdate
from ..services.audit import log_audit
from ..services.inventory_service import apply_stock_movement, compute_stock_status, sync_rule_alerts_for_product

router = APIRouter(prefix="/api/products", tags=["Products"])


def _serialize_product(p: Product) -> ProductOut:
    return ProductOut(
        id=p.id,
        store_id=p.store_id,
        supplier_id=p.supplier_id,
        supplier_name=p.supplier.name if p.supplier else None,
        sku=p.sku,
        name=p.name,
        category=p.category,
        description=p.description,
        hsn_code=p.hsn_code,
        gst_rate_pct=round(float(p.gst_rate_pct if p.gst_rate_pct is not None else 5.0), 2),
        unit_price=round(float(p.unit_price), 2),
        cost_price=round(float(p.cost_price), 2),
        current_stock=p.current_stock,
        reorder_level=p.reorder_level,
        safety_stock=p.safety_stock,
        stock_status=compute_stock_status(p),
        inventory_value=round(float(p.current_stock * p.cost_price), 2),
        is_active=p.is_active,
        created_at=p.created_at,
        updated_at=p.updated_at,
    )


@router.get("", response_model=ProductPaginatedOut)
def list_products(
    store_id: int | None = Query(None),
    search: str | None = Query(None),
    category: str | None = Query(None),
    stock_status: str | None = Query(None, description="healthy | low_stock | out_of_stock"),
    supplier_id: int | None = Query(None),
    sort_by: str = Query("name"),
    sort_dir: str = Query("asc"),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=200),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = resolve_user_store(db, current_user, store_id, allow_admin_read=True)
    q = db.query(Product).filter(Product.store_id == store.id)

    all_cats = sorted(
        {
            r[0]
            for r in db.query(Product.category).filter(Product.store_id == store.id).distinct().all()
            if r[0]
        }
    )

    if search:
        like = f"%{search.strip()}%"
        q = q.filter((Product.name.ilike(like)) | (Product.sku.ilike(like)) | (Product.category.ilike(like)))
    if category and category != "all":
        q = q.filter(Product.category == category)
    if supplier_id:
        q = q.filter(Product.supplier_id == supplier_id)
    if stock_status == "out_of_stock":
        q = q.filter(Product.current_stock <= 0)
    elif stock_status == "low_stock":
        q = q.filter(Product.current_stock > 0, Product.current_stock <= Product.reorder_level)
    elif stock_status == "healthy":
        q = q.filter(Product.current_stock > Product.reorder_level)

    sort_col_map = {
        "name": Product.name,
        "sku": Product.sku,
        "category": Product.category,
        "unit_price": Product.unit_price,
        "cost_price": Product.cost_price,
        "current_stock": Product.current_stock,
        "reorder_level": Product.reorder_level,
        "created_at": Product.created_at,
    }
    col = sort_col_map.get(sort_by, Product.name)
    order_expr = desc(col) if sort_dir.lower() == "desc" else asc(col)

    total = q.count()
    items = q.order_by(order_expr).offset((page - 1) * page_size).limit(page_size).all()
    return ProductPaginatedOut(
        items=[_serialize_product(p) for p in items],
        total=total,
        page=page,
        page_size=page_size,
        categories=all_cats,
    )


@router.post("", response_model=ProductOut, status_code=status.HTTP_201_CREATED)
def create_product(
    payload: ProductCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    sku_clean = payload.sku.strip().upper()
    dup = db.query(Product).filter(Product.store_id == store.id, Product.sku == sku_clean).first()
    if dup:
        raise HTTPException(status_code=400, detail=f"Product SKU '{sku_clean}' already exists in store '{store.name}'")

    if payload.supplier_id is not None:
        sup = db.query(Supplier).filter(Supplier.id == payload.supplier_id, Supplier.store_id == store.id).first()
        if not sup:
            raise HTTPException(status_code=400, detail="Selected supplier does not belong to this store")

    product = Product(
        store_id=store.id,
        supplier_id=payload.supplier_id,
        sku=sku_clean,
        name=payload.name.strip(),
        category=payload.category.strip(),
        description=payload.description,
        hsn_code=payload.hsn_code.strip() if payload.hsn_code else None,
        gst_rate_pct=float(payload.gst_rate_pct if payload.gst_rate_pct is not None else 5.0),
        unit_price=payload.unit_price,
        cost_price=payload.cost_price,
        current_stock=0,
        reorder_level=payload.reorder_level,
        safety_stock=payload.safety_stock,
    )
    db.add(product)
    db.flush()

    if payload.opening_stock > 0:
        apply_stock_movement(
            db,
            product=product,
            movement_type="opening_stock",
            quantity_change=payload.opening_stock,
            reference_type="product_create",
            reference_id=product.id,
            notes="Opening stock entered during product creation",
            user_id=current_user.id,
        )
    else:
        sync_rule_alerts_for_product(db, product)

    log_audit(
        db,
        user_id=current_user.id,
        store_id=store.id,
        action="PRODUCT_CREATED",
        entity_type="product",
        entity_id=product.id,
        details=f"Created product '{product.name}' ({product.sku}) with stock {product.current_stock}.",
    )
    db.commit()
    db.refresh(product)
    return _serialize_product(product)


@router.put("/{product_id}", response_model=ProductOut)
def update_product(
    product_id: int,
    payload: ProductUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    verify_store_access(db, product.store_id, current_user)

    if payload.sku is not None:
        new_sku = payload.sku.strip().upper()
        dup = (
            db.query(Product)
            .filter(Product.store_id == product.store_id, Product.sku == new_sku, Product.id != product.id)
            .first()
        )
        if dup:
            raise HTTPException(status_code=400, detail=f"SKU '{new_sku}' already exists in this store")
        product.sku = new_sku

    if payload.supplier_id is not None:
        if payload.supplier_id == 0:
            product.supplier_id = None
        else:
            sup = db.query(Supplier).filter(Supplier.id == payload.supplier_id, Supplier.store_id == product.store_id).first()
            if not sup:
                raise HTTPException(status_code=400, detail="Supplier does not belong to this store")
            product.supplier_id = payload.supplier_id

    for field in ["name", "category", "description", "hsn_code", "gst_rate_pct", "unit_price", "cost_price", "reorder_level", "safety_stock", "is_active"]:
        val = getattr(payload, field)
        if val is not None:
            setattr(product, field, val.strip() if isinstance(val, str) else val)

    sync_rule_alerts_for_product(db, product)
    log_audit(
        db,
        user_id=current_user.id,
        store_id=product.store_id,
        action="PRODUCT_UPDATED",
        entity_type="product",
        entity_id=product.id,
        details=f"Updated product '{product.name}' ({product.sku}).",
    )
    db.commit()
    db.refresh(product)
    return _serialize_product(product)


@router.delete("/{product_id}")
def delete_product(
    product_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    verify_store_access(db, product.store_id, current_user)

    has_tx = (
        db.query(SaleItem.id).filter(SaleItem.product_id == product.id).first() is not None
        or db.query(PurchaseOrderItem.id).filter(PurchaseOrderItem.product_id == product.id).first() is not None
    )
    if has_tx:
        raise HTTPException(
            status_code=400,
            detail="Cannot delete product with existing sales or purchase order records. Edit or mark inactive instead.",
        )

    sku = product.sku
    store_id = product.store_id
    log_audit(
        db,
        user_id=current_user.id,
        store_id=store_id,
        action="PRODUCT_DELETED",
        entity_type="product",
        entity_id=product.id,
        details=f"Deleted product {sku}.",
    )
    db.delete(product)
    db.commit()
    return {"message": f"Product '{sku}' deleted"}
