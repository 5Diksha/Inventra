import io
import pandas as pd
from fastapi import HTTPException
from sqlalchemy.orm import Session
from ..models import InventoryMovement, Product, Supplier
from .audit import log_audit
from .inventory_service import apply_stock_movement, sync_rule_alerts_for_product

PRODUCT_REQUIRED_COLS = ["sku", "name", "category", "unit_price", "cost_price"]
PRODUCT_ALL_COLS = [
    "sku",
    "name",
    "category",
    "unit_price",
    "cost_price",
    "reorder_level",
    "safety_stock",
    "opening_stock",
    "supplier_name",
    "hsn_code",
    "gst_rate_pct",
    "description",
]

OPENING_INV_REQUIRED_COLS = ["sku", "opening_stock"]
OPENING_INV_ALL_COLS = ["sku", "opening_stock", "notes"]


def get_sample_csv(import_type: str) -> tuple[str, str]:
    if import_type == "products":
        content = (
            "sku,name,category,unit_price,cost_price,reorder_level,safety_stock,opening_stock,supplier_name,hsn_code,gst_rate_pct,description\n"
            "SKU-NEW-101,Tata Gold Assam Tea 1kg,Beverages,540.00,445.00,25,12,60,Mahalaxmi FMCG Distributors,0902,5,Premium Assam CTC & long-leaf blend\n"
            "SKU-NEW-102,Britannia Marie Gold Biscuits 1kg,Snacks,165.00,132.00,30,10,45,Sahyadri Agro & Staples,1905,18,Crispy tea-time family biscuit pack\n"
        )
        return "inventra_sample_products.csv", content
    elif import_type == "opening_inventory":
        content = (
            "sku,opening_stock,notes\n"
            "SKU-OIL-004,120,Initial opening inventory stocktake (Pune Godown)\n"
        )
        return "inventra_sample_opening_inventory.csv", content
    raise HTTPException(status_code=400, detail="Unsupported import_type")


def _parse_int(val, default=None) -> int | None:
    if pd.isna(val) or str(val).strip() == "":
        return default
    f = float(val)
    if not f.is_integer():
        raise ValueError("Must be a whole integer")
    return int(f)


def _parse_float(val) -> float:
    if pd.isna(val) or str(val).strip() == "":
        raise ValueError("Value is required")
    return float(val)


def preview_csv_import(
    db: Session,
    *,
    store_id: int,
    import_type: str,
    file_bytes: bytes,
    filename: str,
) -> dict:
    if not filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only .csv files are supported")
    if not file_bytes or len(file_bytes.strip()) == 0:
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty")

    try:
        df = pd.read_csv(io.BytesIO(file_bytes), dtype=str, keep_default_na=False)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Could not parse CSV file: {exc}")

    df.columns = [str(c).strip().lower() for c in df.columns]
    if df.empty:
        raise HTTPException(status_code=400, detail="CSV contains headers only and no data rows")

    required_cols = PRODUCT_REQUIRED_COLS if import_type == "products" else OPENING_INV_REQUIRED_COLS
    missing_cols = [col for col in required_cols if col not in df.columns]
    if missing_cols:
        return {
            "import_type": import_type,
            "filename": filename,
            "total_rows": int(len(df)),
            "valid_count": 0,
            "rejected_count": int(len(df)),
            "missing_columns": missing_cols,
            "columns_detected": list(df.columns),
            "valid_rows": [],
            "rejected_rows": [
                {
                    "row_number": idx + 2,
                    "raw": row.to_dict(),
                    "reason": f"Missing required columns: {', '.join(missing_cols)}",
                }
                for idx, (_, row) in enumerate(df.head(50).iterrows())
            ],
        }

    existing_products = db.query(Product).filter(Product.store_id == store_id).all()
    existing_by_sku = {p.sku.strip().upper(): p for p in existing_products}
    suppliers_by_name = {
        s.name.strip().lower(): s
        for s in db.query(Supplier).filter(Supplier.store_id == store_id).all()
    }

    seen_skus_in_file: set[str] = set()
    valid_rows: list[dict] = []
    rejected_rows: list[dict] = []

    for idx, (_, row) in enumerate(df.iterrows()):
        row_num = idx + 2  # 1-based + header row
        raw = {k: str(v).strip() for k, v in row.to_dict().items()}
        sku = raw.get("sku", "").strip()

        if not sku or len(sku) < 2:
            rejected_rows.append({"row_number": row_num, "raw": raw, "reason": "SKU is required (min 2 chars)"})
            continue
        sku_key = sku.upper()
        if sku_key in seen_skus_in_file:
            rejected_rows.append({"row_number": row_num, "raw": raw, "reason": f"Duplicate SKU '{sku}' inside CSV file"})
            continue
        seen_skus_in_file.add(sku_key)

        if import_type == "products":
            if sku_key in existing_by_sku:
                rejected_rows.append({
                    "row_number": row_num,
                    "raw": raw,
                    "reason": f"SKU '{sku}' already exists in this store (existing products are protected from overwrite)",
                })
                continue
            name = raw.get("name", "").strip()
            category = raw.get("category", "").strip()
            if len(name) < 2 or len(category) < 2:
                rejected_rows.append({"row_number": row_num, "raw": raw, "reason": "Product name and category are required"})
                continue
            try:
                unit_price = _parse_float(raw.get("unit_price"))
                cost_price = _parse_float(raw.get("cost_price"))
                reorder_level = _parse_int(raw.get("reorder_level", "20"), default=20)
                safety_stock = _parse_int(raw.get("safety_stock", "10"), default=10)
                opening_stock = _parse_int(raw.get("opening_stock", "0"), default=0)
                gst_rate = _parse_float(raw.get("gst_rate_pct")) if raw.get("gst_rate_pct", "").strip() else 5.0
            except ValueError as err:
                rejected_rows.append({"row_number": row_num, "raw": raw, "reason": f"Numeric validation failed: {err}"})
                continue

            if unit_price < 0 or cost_price < 0 or (reorder_level or 0) < 0 or (safety_stock or 0) < 0 or (opening_stock or 0) < 0 or gst_rate < 0 or gst_rate > 28:
                rejected_rows.append({"row_number": row_num, "raw": raw, "reason": "Prices, GST% (0-28), and quantities must be valid non-negative values"})
                continue

            sup_name = raw.get("supplier_name", "").strip()
            supplier = suppliers_by_name.get(sup_name.lower()) if sup_name else None

            valid_rows.append({
                "row_number": row_num,
                "sku": sku,
                "name": name,
                "category": category,
                "description": raw.get("description", "") or None,
                "hsn_code": raw.get("hsn_code", "").strip() or None,
                "gst_rate_pct": round(gst_rate, 2),
                "unit_price": round(unit_price, 2),
                "cost_price": round(cost_price, 2),
                "reorder_level": int(reorder_level or 20),
                "safety_stock": int(safety_stock or 10),
                "opening_stock": int(opening_stock or 0),
                "supplier_id": supplier.id if supplier else None,
                "supplier_name": supplier.name if supplier else (sup_name + " (unmatched, left blank)" if sup_name else None),
            })

        else:  # opening_inventory
            product = existing_by_sku.get(sku_key)
            if not product:
                rejected_rows.append({
                    "row_number": row_num,
                    "raw": raw,
                    "reason": f"SKU '{sku}' does not exist in this store. Import product catalog first.",
                })
                continue
            has_prior_movements = (
                db.query(InventoryMovement.id)
                .filter(InventoryMovement.product_id == product.id)
                .first()
                is not None
            )
            if product.current_stock != 0 or has_prior_movements:
                rejected_rows.append({
                    "row_number": row_num,
                    "raw": raw,
                    "reason": f"Product '{sku}' already has stock ({product.current_stock}) or movement history; opening import will not overwrite existing stock.",
                })
                continue
            try:
                opening_stock = _parse_int(raw.get("opening_stock"))
                if opening_stock is None or opening_stock < 0:
                    raise ValueError("opening_stock must be a non-negative integer")
            except ValueError as err:
                rejected_rows.append({"row_number": row_num, "raw": raw, "reason": f"Invalid opening_stock: {err}"})
                continue

            valid_rows.append({
                "row_number": row_num,
                "product_id": product.id,
                "sku": product.sku,
                "product_name": product.name,
                "opening_stock": int(opening_stock),
                "notes": raw.get("notes", "") or "CSV Opening Inventory Import",
            })

    return {
        "import_type": import_type,
        "filename": filename,
        "total_rows": int(len(df)),
        "valid_count": len(valid_rows),
        "rejected_count": len(rejected_rows),
        "missing_columns": [],
        "columns_detected": list(df.columns),
        "valid_rows": valid_rows,
        "rejected_rows": rejected_rows,
    }


def commit_csv_import(
    db: Session,
    *,
    store_id: int,
    user_id: int,
    import_type: str,
    valid_rows: list[dict],
) -> dict:
    if not valid_rows:
        raise HTTPException(status_code=400, detail="No valid rows supplied to commit")

    imported_count = 0
    skipped_count = 0
    errors: list[str] = []

    try:
        if import_type == "products":
            existing_skus = {
                p.sku.strip().upper()
                for p in db.query(Product.sku).filter(Product.store_id == store_id).all()
            }
            for row in valid_rows:
                sku = str(row["sku"]).strip()
                if sku.upper() in existing_skus:
                    skipped_count += 1
                    errors.append(f"Skipped duplicate SKU {sku}")
                    continue
                existing_skus.add(sku.upper())
                opening = int(row.get("opening_stock", 0))
                product = Product(
                    store_id=store_id,
                    supplier_id=row.get("supplier_id"),
                    sku=sku,
                    name=str(row["name"]).strip(),
                    category=str(row["category"]).strip(),
                    description=row.get("description"),
                    hsn_code=row.get("hsn_code"),
                    gst_rate_pct=float(row.get("gst_rate_pct", 5.0)),
                    unit_price=float(row["unit_price"]),
                    cost_price=float(row["cost_price"]),
                    current_stock=0,
                    reorder_level=int(row.get("reorder_level", 20)),
                    safety_stock=int(row.get("safety_stock", 10)),
                )
                db.add(product)
                db.flush()
                if opening > 0:
                    apply_stock_movement(
                        db,
                        product=product,
                        movement_type="csv_import",
                        quantity_change=opening,
                        reference_type="csv_import",
                        reference_id=None,
                        notes="Opening stock imported via Product CSV",
                        user_id=user_id,
                    )
                else:
                    sync_rule_alerts_for_product(db, product)
                imported_count += 1

        elif import_type == "opening_inventory":
            for row in valid_rows:
                sku = str(row["sku"]).strip()
                product = (
                    db.query(Product)
                    .filter(Product.store_id == store_id, Product.sku == sku)
                    .first()
                )
                if not product:
                    skipped_count += 1
                    errors.append(f"Product SKU {sku} not found")
                    continue
                has_movements = (
                    db.query(InventoryMovement.id)
                    .filter(InventoryMovement.product_id == product.id)
                    .first()
                    is not None
                )
                if product.current_stock != 0 or has_movements:
                    skipped_count += 1
                    errors.append(f"SKU {sku} already has stock/history; skipped to prevent overwrite")
                    continue
                qty = int(row["opening_stock"])
                if qty > 0:
                    apply_stock_movement(
                        db,
                        product=product,
                        movement_type="opening_stock",
                        quantity_change=qty,
                        reference_type="csv_import",
                        reference_id=None,
                        notes=str(row.get("notes") or "CSV Opening Inventory Import")[:250],
                        user_id=user_id,
                    )
                imported_count += 1
        else:
            raise HTTPException(status_code=400, detail="Invalid import_type")

        log_audit(
            db,
            user_id=user_id,
            store_id=store_id,
            action=f"CSV_IMPORT_{import_type.upper()}",
            entity_type="csv_import",
            entity_id=None,
            details=f"Imported {imported_count} rows (skipped {skipped_count}) for {import_type}",
        )
        db.commit()
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"Transactional CSV import failed and was rolled back: {exc}")

    return {
        "import_type": import_type,
        "imported_count": imported_count,
        "skipped_count": skipped_count,
        "errors": errors,
        "message": f"Successfully imported {imported_count} records into database.",
    }
