from datetime import timedelta
import random
from sqlalchemy.orm import Session
from .auth import hash_password
from .models import (
    AlertAndRecommendation,
    InventoryMovement,
    Product,
    PurchaseOrder,
    PurchaseOrderItem,
    Sale,
    SaleItem,
    Store,
    Supplier,
    User,
    utcnow,
)
from .services.audit import log_audit
from .services.inventory_service import sync_rule_alerts_for_product


def seed_database(db: Session) -> None:
    if db.query(User).first() is not None:
        seeded_admin = db.query(User).filter(User.email == "admin@inventra.ai").first()
        if seeded_admin and seeded_admin.full_name == "Dr. Ananya Deshmukh":
            seeded_admin.full_name = "Diksha Gole"
            db.commit()
        return

    now = utcnow()
    rng = random.Random(42)

    # 1. Users (Fictional Demo Accounts — India Localized)
    admin = User(
        full_name="Diksha Gole",
        email="admin@inventra.ai",
        password_hash=hash_password("Admin@2026"),
        role="admin",
        is_active=True,
        theme_preference="dark",
        phone="+91 98201 44100",
    )
    rajesh = User(
        full_name="Rajesh Sharma",
        email="shopkeeper@inventra.ai",
        password_hash=hash_password("Shop@2026"),
        role="shopkeeper",
        is_active=True,
        theme_preference="dark",
        phone="+91 98220 51204",
    )
    priya = User(
        full_name="Priya Patil",
        email="priya.retail@inventra.ai",
        password_hash=hash_password("Retail@2026"),
        role="shopkeeper",
        is_active=True,
        theme_preference="light",
        phone="+91 98450 31882",
    )
    db.add_all([admin, rajesh, priya])
    db.flush()

    # 2. Stores (Fictional Indian Businesses, GSTINs, PIN codes & INR currency)
    store_flagship = Store(
        owner_id=rajesh.id,
        name="Sharma General Stores",
        code="STR-SGS-01",
        address="412 Sadashiv Peth, Near Tilak Road",
        city="Pune",
        state="Maharashtra",
        pincode="411030",
        gstin="27AABCS1429B1Z5",
        phone="+91 98220 51204",
        currency="INR",
        allow_negative_stock=False,
    )
    store_express = Store(
        owner_id=rajesh.id,
        name="FreshMart Pune — Kothrud",
        code="STR-FMP-02",
        address="Shop 4, Paud Road, Kothrud",
        city="Pune",
        state="Maharashtra",
        pincode="411038",
        gstin="27AABCS1429B2Z4",
        phone="+91 98220 51209",
        currency="INR",
        allow_negative_stock=False,
    )
    store_priya = Store(
        owner_id=priya.id,
        name="Patil Supermarket",
        code="STR-PSM-01",
        address="100 Feet Road, Indiranagar",
        city="Bengaluru",
        state="Karnataka",
        pincode="560038",
        gstin="29AABCP5621K1Z8",
        phone="+91 98450 31882",
        currency="INR",
        allow_negative_stock=False,
    )
    db.add_all([store_flagship, store_express, store_priya])
    db.flush()

    rajesh.active_store_id = store_flagship.id
    priya.active_store_id = store_priya.id

    # 3. Fictional Indian Suppliers
    sup_mahalaxmi = Supplier(
        store_id=store_flagship.id,
        name="Mahalaxmi FMCG Distributors",
        contact_person="Vikram Joshi",
        phone="+91 98230 21104",
        email="orders@mahalaxmifmcg.in",
        address="Plot 18, Market Yard, Gultekdi, Pune",
        state="Maharashtra",
        pincode="411037",
        gstin="27AABCM2210R1Z2",
        lead_time_days=3,
    )
    sup_konkan = Supplier(
        store_id=store_flagship.id,
        name="Konkan Dairy & Oil Traders",
        contact_person="Neha Deshpande",
        phone="+91 98204 72990",
        email="dispatch@konkantraders.in",
        address="204 APMC Masala Market, Vashi, Navi Mumbai",
        state="Maharashtra",
        pincode="400703",
        gstin="27AAACK9182D1Z7",
        lead_time_days=2,
    )
    sup_deccan = Supplier(
        store_id=store_flagship.id,
        name="Deccan Electronics & Care",
        contact_person="Karthik Reddy",
        phone="+91 98490 62781",
        email="supply@deccancare.in",
        address="410 HITEC Trade Centre, Madhapur, Hyderabad",
        state="Telangana",
        pincode="500081",
        gstin="36AAECD3390P1Z1",
        lead_time_days=4,
    )
    sup_sahyadri = Supplier(
        store_id=store_flagship.id,
        name="Sahyadri Agro & Staples",
        contact_person="Sunita Kulkarni",
        phone="+91 94222 83419",
        email="b2b@sahyadriagro.in",
        address="55 Krishi Mandi Complex, Panchavati, Nashik",
        state="Maharashtra",
        pincode="422003",
        gstin="27AADCS7741M1Z9",
        lead_time_days=3,
    )

    sup_exp_1 = Supplier(
        store_id=store_express.id,
        name="Konkan Dairy & Oil Traders",
        contact_person="Neha Deshpande",
        phone="+91 98204 72990",
        email="dispatch@konkantraders.in",
        address="204 APMC Masala Market, Vashi, Navi Mumbai",
        state="Maharashtra",
        pincode="400703",
        gstin="27AAACK9182D1Z7",
        lead_time_days=2,
    )
    sup_exp_2 = Supplier(
        store_id=store_express.id,
        name="Mahalaxmi FMCG Distributors",
        contact_person="Vikram Joshi",
        phone="+91 98230 21104",
        email="orders@mahalaxmifmcg.in",
        address="Plot 18, Market Yard, Gultekdi, Pune",
        state="Maharashtra",
        pincode="411037",
        gstin="27AABCM2210R1Z2",
        lead_time_days=3,
    )

    sup_priya_1 = Supplier(
        store_id=store_priya.id,
        name="Kaveri Retail Provisioners",
        contact_person="Rohan Gowda",
        phone="+91 98452 31109",
        email="supply@kaveriprovision.in",
        address="78 Yeshwanthpur APMC Yard, Bengaluru",
        state="Karnataka",
        pincode="560022",
        gstin="29AAACK8841N1Z3",
        lead_time_days=3,
    )
    db.add_all([sup_mahalaxmi, sup_konkan, sup_deccan, sup_sahyadri, sup_exp_1, sup_exp_2, sup_priya_1])
    db.flush()

    # 4. Indian Retail Products for Sharma General Stores (INR MRP & Cost, HSN, GST %)
    flagship_specs = [
        ("SKU-BEV-001", "Tata Tea Premium Leaf 1kg", "Beverages", 540.00, 448.00, 145, 45, 25, sup_mahalaxmi, "0902", 5.0),
        ("SKU-GRC-002", "India Gate Basmati Rice 5kg", "Staples & Grains", 595.00, 480.00, 22, 35, 15, sup_sahyadri, "1006", 5.0),  # Low stock
        ("SKU-DRY-003", "Amul Pasteurised Butter 500g", "Dairy", 285.00, 242.00, 88, 30, 15, sup_konkan, "0405", 12.0),
        ("SKU-OIL-004", "Fortune Sunflower Oil 1L Pouch", "Edible Oils", 155.00, 132.00, 0, 25, 12, sup_konkan, "1512", 5.0),  # Out of stock
        ("SKU-GRC-005", "Aashirvaad Shudh Chakki Atta 5kg", "Staples & Grains", 295.00, 246.00, 64, 25, 12, sup_sahyadri, "1101", 0.0),
        ("SKU-PAN-006", "Tata Salt Vacuum Iodised 1kg", "Pantry & Spices", 28.00, 21.50, 134, 40, 20, sup_sahyadri, "2501", 0.0),
        ("SKU-SNK-007", "Parle-G Gold Biscuits Pack 800g", "Biscuits & Snacks", 90.00, 72.00, 14, 28, 12, sup_mahalaxmi, "1905", 18.0),  # Low stock
        ("SKU-ELC-008", "Syska 65W GaN Type-C Charger", "Electronics", 1299.00, 890.00, 41, 15, 8, sup_deccan, "8504", 18.0),
        ("SKU-ELC-009", "Havells LED Desk Lamp Pro 9W", "Electronics", 1650.00, 1180.00, 9, 14, 6, sup_deccan, "9405", 18.0),  # Low stock
        ("SKU-PER-010", "Patanjali Neem Hand Wash 500ml", "Personal Care", 125.00, 88.00, 110, 30, 15, sup_deccan, "3401", 18.0),
        ("SKU-HOM-011", "Surf Excel Matic Top Load 2kg", "Home Care", 440.00, 352.00, 38, 20, 10, sup_mahalaxmi, "3402", 18.0),
        ("SKU-BEV-012", "Bru Instant Coffee Jar 200g", "Beverages", 410.00, 332.00, 28, 20, 10, sup_mahalaxmi, "2101", 18.0),
    ]
    flagship_products: list[Product] = []
    for sku, name, cat, up, cp, stock, rl, ss, sup, hsn, gst in flagship_specs:
        p = Product(
            store_id=store_flagship.id,
            supplier_id=sup.id,
            sku=sku,
            name=name,
            category=cat,
            description=f"{name} (HSN {hsn}, {int(gst)}% GST demo slab) stocked at {store_flagship.name}",
            hsn_code=hsn,
            gst_rate_pct=gst,
            unit_price=up,
            cost_price=cp,
            current_stock=stock,
            reorder_level=rl,
            safety_stock=ss,
        )
        db.add(p)
        flagship_products.append(p)

    # Products for FreshMart Pune — Kothrud
    express_specs = [
        ("FMP-DRY-101", "Amul Taaza Toned Milk 1L", "Dairy", 74.00, 62.00, 62, 25, 12, sup_exp_1, "0401", 0.0),
        ("FMP-SNK-102", "Haldiram Khatta Meetha 1kg", "Biscuits & Snacks", 240.00, 185.00, 11, 20, 10, sup_exp_2, "2106", 12.0),  # Low stock
        ("FMP-BEV-103", "Nescafe Classic Coffee Jar 190g", "Beverages", 435.00, 350.00, 95, 30, 15, sup_exp_2, "2101", 18.0),
        ("FMP-OIL-104", "Saffola Gold Blended Oil 1L", "Edible Oils", 185.00, 154.00, 0, 18, 8, sup_exp_1, "1517", 5.0),  # Out of stock
        ("FMP-HOM-105", "Vim Concentrated Dishwash Gel 750ml", "Home Care", 199.00, 148.00, 48, 15, 8, sup_exp_2, "3402", 18.0),
        ("FMP-GRC-106", "Aashirvaad Multigrain Atta 5kg", "Staples & Grains", 345.00, 286.00, 37, 20, 10, sup_exp_1, "1101", 5.0),
    ]
    express_products: list[Product] = []
    for sku, name, cat, up, cp, stock, rl, ss, sup, hsn, gst in express_specs:
        p = Product(
            store_id=store_express.id,
            supplier_id=sup.id,
            sku=sku,
            name=name,
            category=cat,
            description=f"{name} (HSN {hsn}, {int(gst)}% GST demo slab) stocked at {store_express.name}",
            hsn_code=hsn,
            gst_rate_pct=gst,
            unit_price=up,
            cost_price=cp,
            current_stock=stock,
            reorder_level=rl,
            safety_stock=ss,
        )
        db.add(p)
        express_products.append(p)

    # Products for Priya's Isolated Store (Patil Supermarket, Bengaluru)
    priya_specs = [
        ("PSM-GRC-001", "Sona Masoori Raw Rice Bag 10kg", "Staples & Grains", 620.00, 505.00, 54, 20, 10, sup_priya_1, "1006", 5.0),
        ("PSM-BEV-002", "Bru Filter Coffee Decoction Powder 500g", "Beverages", 280.00, 224.00, 14, 18, 8, sup_priya_1, "0901", 5.0),
        ("PSM-PAN-003", "MTR Gulab Jamun Mix Twin Pack", "Pantry & Spices", 190.00, 145.00, 82, 25, 12, sup_priya_1, "2106", 18.0),
        ("PSM-DRY-004", "Nandini Pure Cow Ghee Jar 500ml", "Dairy", 340.00, 282.00, 0, 15, 8, sup_priya_1, "0405", 12.0),
    ]
    priya_products: list[Product] = []
    for sku, name, cat, up, cp, stock, rl, ss, sup, hsn, gst in priya_specs:
        p = Product(
            store_id=store_priya.id,
            supplier_id=sup.id,
            sku=sku,
            name=name,
            category=cat,
            description=f"{name} (HSN {hsn}, {int(gst)}% GST demo slab) stocked at {store_priya.name}",
            hsn_code=hsn,
            gst_rate_pct=gst,
            unit_price=up,
            cost_price=cp,
            current_stock=stock,
            reorder_level=rl,
            safety_stock=ss,
        )
        db.add(p)
        priya_products.append(p)

    db.flush()

    # Opening stock movements & rule alerts
    for p in flagship_products + express_products + priya_products:
        if p.current_stock > 0:
            db.add(
                InventoryMovement(
                    store_id=p.store_id,
                    product_id=p.id,
                    movement_type="opening_stock",
                    quantity_change=p.current_stock,
                    stock_before=0,
                    stock_after=p.current_stock,
                    reference_type="seed",
                    notes="Initial opening stock balance (Indian Demo Dataset)",
                    created_by=rajesh.id if p.store_id != store_priya.id else priya.id,
                    created_at=now - timedelta(days=45),
                )
            )
        sync_rule_alerts_for_product(db, p)

    # 5. Purchase Orders across workflow statuses
    po_defs = [
        (store_flagship, sup_mahalaxmi, "PO-2026-1001", "Received", 22, [(flagship_products[0], 80, 80), (flagship_products[10], 40, 40)]),
        (store_flagship, sup_konkan, "PO-2026-1002", "Partially received", 8, [(flagship_products[2], 50, 30), (flagship_products[3], 40, 0)]),
        (store_flagship, sup_sahyadri, "PO-2026-1003", "Approved", 3, [(flagship_products[1], 50, 0), (flagship_products[4], 30, 0)]),
        (store_flagship, sup_konkan, "PO-2026-1004", "Pending", 1, [(flagship_products[3], 60, 0)]),
        (store_flagship, sup_deccan, "PO-2026-1005", "Draft", 0, [(flagship_products[8], 20, 0)]),
        (store_flagship, sup_deccan, "PO-2026-1006", "Rejected", 14, [(flagship_products[7], 15, 0)]),
        (store_express, sup_exp_1, "PO-2026-2001", "Approved", 2, [(express_products[3], 40, 0)]),
        (store_express, sup_exp_2, "PO-2026-2002", "Received", 10, [(express_products[2], 60, 60)]),
        (store_priya, sup_priya_1, "PO-2026-3001", "Pending", 2, [(priya_products[3], 35, 0)]),
    ]
    for st, sup, po_num, status_val, days_ago, item_specs in po_defs:
        total = round(sum(qty * prod.cost_price for prod, qty, _ in item_specs), 2)
        po = PurchaseOrder(
            store_id=st.id,
            supplier_id=sup.id,
            po_number=po_num,
            status=status_val,
            total_amount=total,
            notes=f"Seeded {status_val} purchase order with {sup.name}",
            expected_date=now + timedelta(days=sup.lead_time_days),
            created_by=st.owner_id,
            approved_by=st.owner_id if status_val in ("Approved", "Partially received", "Received") else None,
            approved_at=(now - timedelta(days=days_ago)) if status_val in ("Approved", "Partially received", "Received") else None,
            created_at=now - timedelta(days=days_ago),
        )
        db.add(po)
        db.flush()
        for prod, q_ord, q_rec in item_specs:
            db.add(
                PurchaseOrderItem(
                    purchase_order_id=po.id,
                    product_id=prod.id,
                    quantity_ordered=q_ord,
                    quantity_received=q_rec,
                    unit_cost=prod.cost_price,
                    line_total=round(q_ord * prod.cost_price, 2),
                )
            )
            if q_rec > 0:
                db.add(
                    InventoryMovement(
                        store_id=st.id,
                        product_id=prod.id,
                        movement_type="purchase_receive",
                        quantity_change=q_rec,
                        stock_before=max(0, prod.current_stock - q_rec),
                        stock_after=prod.current_stock,
                        reference_type="purchase_order",
                        reference_id=po.id,
                        notes=f"Received {q_rec} units from {po_num}",
                        created_by=st.owner_id,
                        created_at=now - timedelta(days=max(0, days_ago - 2)),
                    )
                )

    # 6. Historical Sales Transactions (last 45 days for rich analytics in INR)
    customers = [
        "Walk-in Grahak",
        "Sai Kirana & Daily Needs",
        "Green Basket Retail",
        "Anand Society Mart",
        "Ganesh Tiffin Centre",
        "Mehta Residence, Pune",
    ]
    for idx in range(28):
        days_back = 44 - int(idx * 1.5)
        tx_date = now - timedelta(days=max(0, days_back), hours=rng.randint(1, 10))
        chosen = rng.sample([p for p in flagship_products if p.current_stock > 0], k=rng.randint(2, 4))
        inv_num = f"INV-SGS-{1001 + idx}"
        sale = Sale(
            store_id=store_flagship.id,
            invoice_number=inv_num,
            customer_name=rng.choice(customers),
            transaction_date=tx_date,
            status="Completed",
            total_amount=0.0,
            notes="Seeded retail billing transaction (Sample GST incl.)",
            created_by=rajesh.id,
            created_at=tx_date,
        )
        db.add(sale)
        db.flush()
        total_amt = 0.0
        for p in chosen:
            qty = rng.randint(4, 16)
            line_tot = round(qty * p.unit_price, 2)
            total_amt += line_tot
            db.add(
                SaleItem(
                    sale_id=sale.id,
                    product_id=p.id,
                    quantity=qty,
                    returned_quantity=0,
                    unit_price=p.unit_price,
                    line_total=line_tot,
                )
            )
        sale.total_amount = round(total_amt, 2)

    # Express store sales
    express_customers = ["Walk-in Grahak", "Green Basket Retail", "Kothrud Stationery & Mart", "Sahyadri Canteen"]
    for idx in range(10):
        days_back = 27 - idx * 2
        tx_date = now - timedelta(days=max(0, days_back), hours=rng.randint(1, 8))
        chosen = rng.sample([p for p in express_products if p.current_stock > 0], k=2)
        sale = Sale(
            store_id=store_express.id,
            invoice_number=f"INV-FMP-{2001 + idx}",
            customer_name=rng.choice(express_customers),
            transaction_date=tx_date,
            status="Completed",
            total_amount=0.0,
            created_by=rajesh.id,
            created_at=tx_date,
        )
        db.add(sale)
        db.flush()
        tot = 0.0
        for p in chosen:
            qty = rng.randint(3, 12)
            lt = round(qty * p.unit_price, 2)
            tot += lt
            db.add(SaleItem(sale_id=sale.id, product_id=p.id, quantity=qty, returned_quantity=0, unit_price=p.unit_price, line_total=lt))
        sale.total_amount = round(tot, 2)

    # Priya's isolated sales (Bengaluru)
    for idx in range(5):
        tx_date = now - timedelta(days=12 - idx * 2)
        p = priya_products[idx % 3]
        qty = 6
        lt = round(qty * p.unit_price, 2)
        sale = Sale(
            store_id=store_priya.id,
            invoice_number=f"INV-PSM-{3001 + idx}",
            customer_name="Indiranagar Walk-in Grahak",
            transaction_date=tx_date,
            status="Completed",
            total_amount=lt,
            created_by=priya.id,
            created_at=tx_date,
        )
        db.add(sale)
        db.flush()
        db.add(SaleItem(sale_id=sale.id, product_id=p.id, quantity=qty, returned_quantity=0, unit_price=p.unit_price, line_total=lt))

    # 7. Seed 1 ML replenishment recommendation (distinct from rule_reorder alerts!)
    db.add(
        AlertAndRecommendation(
            store_id=store_flagship.id,
            product_id=flagship_products[3].id,  # Fortune Sunflower Oil 1L (stock=0)
            source_type="ml_dqn_integrated",
            alert_type="ml_replenishment",
            severity="info",
            title=f"ML Replenishment Recommendation: {flagship_products[3].name}",
            message="Integrated Forecast + DQN demo evaluation suggests ordering 250 units (lead time 2d, safety buffer 100) to prevent oil stockouts.",
            current_stock_snapshot=flagship_products[3].current_stock,
            reorder_level_snapshot=flagship_products[3].reorder_level,
            suggested_quantity=250,
            status="open",
            mode_label="DEMO_MODE",
        )
    )

    log_audit(
        db,
        user_id=admin.id,
        store_id=None,
        action="SYSTEM_INITIALIZED",
        entity_type="database",
        entity_id="seed",
        details="Initialized INVENTRA India database with fictional INR demo admin, 2 shopkeepers, 3 stores, Indian products, GST slabs, suppliers, POs, and sales.",
    )
    db.commit()
