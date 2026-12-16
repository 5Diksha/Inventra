from __future__ import annotations

import pandas as pd
import streamlit as st

from app.models import Store, User
from app.routers.alerts import confirm_recommendation, dismiss_alert, list_alerts
from app.routers.inventory import adjust_inventory, inventory_overview, list_movements
from app.routers.products import create_product, delete_product, list_products, update_product
from app.routers.purchase_orders import (
    approve_po,
    cancel_po,
    create_purchase_order,
    list_purchase_orders,
    receive_po,
    reject_po,
    submit_po,
)
from app.routers.sales import create_sale, list_sales, process_sale_return
from app.routers.stores import activate_store, create_store, delete_store, get_store_summary, list_stores, update_store
from app.routers.suppliers import (
    create_supplier,
    delete_supplier,
    get_supplier_details,
    list_suppliers,
    update_supplier,
    update_supplier_products,
)
from app.schemas import (
    InventoryAdjustmentRequest,
    POActionRequest,
    POCreate,
    POItemCreate,
    POReceiveItem,
    POReceiveRequest,
    ProductCreate,
    ProductUpdate,
    RecommendationConfirmRequest,
    SaleCreate,
    SaleItemCreate,
    SaleReturnItem,
    SaleReturnRequest,
    StoreCreate,
    StoreUpdate,
    SupplierCreate,
    SupplierProductMapRequest,
    SupplierUpdate,
)
from app.utils.formatting import format_date_in, format_datetime_in, format_inr
from streamlit_ui.backend_bridge import call_backend
from streamlit_ui.styles import render_kpi_row, render_page_header


def render_stores_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Multi-Store Management",
        "Create, edit, switch, and audit your tenant-isolated stores.",
        badge="Store Isolation Active",
    )

    ok, stores = call_backend(list_stores, current_user=current_user, db=db)
    if not ok:
        st.error(str(stores))
        return

    cols = st.columns(min(3, max(1, len(stores))))
    for idx, s in enumerate(stores):
        with cols[idx % len(cols)]:
            is_curr = s.id == active_store.id
            st.markdown(f"**{s.name}** `{s.code}` {'(Active)' if is_curr else ''}")
            st.caption(f"{', '.join(x for x in [s.address, s.city, s.state, s.pincode] if x) or 'No address'} · {s.phone or 'No phone'}")
            if s.gstin:
                st.caption(f"Sample GSTIN: `{s.gstin}` (Fictional)")
            st.write(f"Catalog SKUs: **{s.product_count}** · Units On Hand: **{s.total_stock_units}**")
            if not is_curr and st.button(f"Switch Active → {s.code}", key=f"sw_{s.id}"):
                activate_store(store_id=s.id, current_user=current_user, db=db)
                st.session_state["active_store_id"] = s.id
                st.rerun()
            if st.button(f"Metrics Summary ({s.code})", key=f"sum_{s.id}"):
                ok_sum, summary = call_backend(get_store_summary, store_id=s.id, current_user=current_user, db=db)
                if ok_sum:
                    m = summary["metrics"]
                    st.info(
                        f"Valuation: {format_inr(m['total_cost_valuation'])} | "
                        f"Sales Revenue: {format_inr(m['sales_revenue'])} | "
                        f"Low/OOS: {m['low_stock_count']}/{m['out_of_stock_count']} | "
                        f"Open POs: {m['pending_po_count']}"
                    )

    t1, t2, t3 = st.tabs(["Create Store", "Edit Store", "Delete Empty Store"])
    with t1:
        with st.form("create_store_form"):
            c1, c2 = st.columns(2)
            name = c1.text_input("Store Name *", placeholder="Patil Fresh Kirana")
            code = c2.text_input("Store Code *", placeholder="STR-PFK-01")
            c3, c4, c5 = st.columns(3)
            city = c3.text_input("City")
            state = c4.text_input("State")
            pincode = c5.text_input("PIN Code")
            c6, c7 = st.columns(2)
            phone = c6.text_input("Phone (+91)")
            gstin = c7.text_input("Sample GSTIN (Fictional)")
            address = st.text_input("Address")
            allow_neg = st.checkbox("Allow negative stock on sales")
            if st.form_submit_button("Create Store", type="primary"):
                ok_c, res = call_backend(
                    create_store,
                    payload=StoreCreate(
                        name=name,
                        code=code,
                        address=address or None,
                        city=city or None,
                        state=state or None,
                        pincode=pincode or None,
                        gstin=gstin or None,
                        phone=phone or None,
                        currency="INR",
                        allow_negative_stock=allow_neg,
                    ),
                    current_user=current_user,
                    db=db,
                )
                if ok_c:
                    st.success(f"Created store {res.name} ({res.code}).")
                    st.rerun()
                else:
                    st.error(str(res))

    with t2:
        target = st.selectbox("Select Store to Edit", stores, format_func=lambda x: f"{x.name} ({x.code})", key="edit_st_sel")
        with st.form("edit_store_form"):
            c1, c2 = st.columns(2)
            ename = c1.text_input("Store Name", value=target.name)
            ecode = c2.text_input("Store Code", value=target.code)
            c3, c4, c5 = st.columns(3)
            ecity = c3.text_input("City", value=target.city or "")
            estate = c4.text_input("State", value=target.state or "")
            epin = c5.text_input("PIN Code", value=target.pincode or "")
            c6, c7 = st.columns(2)
            ephone = c6.text_input("Phone", value=target.phone or "")
            egstin = c7.text_input("Sample GSTIN", value=target.gstin or "")
            eaddr = st.text_input("Address", value=target.address or "")
            eneg = st.checkbox("Allow negative stock", value=target.allow_negative_stock)
            if st.form_submit_button("Save Store Changes", type="primary"):
                ok_u, res = call_backend(
                    update_store,
                    store_id=target.id,
                    payload=StoreUpdate(
                        name=ename,
                        code=ecode,
                        address=eaddr or None,
                        city=ecity or None,
                        state=estate or None,
                        pincode=epin or None,
                        gstin=egstin or None,
                        phone=ephone or None,
                        allow_negative_stock=eneg,
                    ),
                    current_user=current_user,
                    db=db,
                )
                if ok_u:
                    st.success(f"Updated store {res.name}.")
                    st.rerun()
                else:
                    st.error(str(res))

    with t3:
        del_target = st.selectbox("Select Empty Store", stores, format_func=lambda x: f"{x.name} ({x.code})", key="del_st_sel")
        if st.button("Delete Selected Store"):
            ok_d, res = call_backend(delete_store, store_id=del_target.id, current_user=current_user, db=db)
            if ok_d:
                st.success(res["message"])
                st.rerun()
            else:
                st.error(str(res))


def render_products_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Product Catalog",
        f"Manage SKUs, pricing, HSN/GST demo rates, supplier mapping, and thresholds for {active_store.name}.",
        badge=active_store.code,
    )

    _, sups = call_backend(list_suppliers, store_id=active_store.id, search=None, status_filter=None, current_user=current_user, db=db)
    sup_list = sups if isinstance(sups, list) else []

    f1, f2, f3, f4 = st.columns(4)
    search_q = f1.text_input("Search SKU / Name / Category", key="prod_search")
    status_q = f2.selectbox("Stock Status", ["all", "healthy", "low_stock", "out_of_stock"], key="prod_st")
    sort_col = f3.selectbox("Sort By", ["name", "sku", "category", "cost_price", "current_stock"], key="prod_sort")
    sort_dir = f4.selectbox("Direction", ["asc", "desc"], key="prod_dir")

    ok, res = call_backend(
        list_products,
        store_id=active_store.id,
        search=search_q or None,
        category=None,
        stock_status=None if status_q == "all" else status_q,
        supplier_id=None,
        sort_by=sort_col,
        sort_dir=sort_dir,
        page=1,
        page_size=200,
        current_user=current_user,
        db=db,
    )
    if not ok:
        st.error(str(res))
        return

    items = res.items
    if items:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "SKU": p.sku,
                        "Product Name": p.name,
                        "Category": p.category,
                        "HSN / GST": f"{p.hsn_code or '—'} / {p.gst_rate_pct:.0f}%",
                        "Supplier": p.supplier_name or "Unassigned",
                        "Cost": format_inr(p.cost_price),
                        "Retail MRP": format_inr(p.unit_price),
                        "Stock": p.current_stock,
                        "Reorder Lvl": p.reorder_level,
                        "Status": p.stock_status.replace("_", " ").title(),
                        "Valuation": format_inr(p.inventory_value),
                    }
                    for p in items
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )
    else:
        st.info("No products match the active filter.")

    t1, t2, t3 = st.tabs(["Add Product", "Edit Product", "Delete Product"])
    sup_choices = [("Unassigned", None)] + [(s.name, s.id) for s in sup_list]

    with t1:
        with st.form("add_product_form"):
            c1, c2, c3 = st.columns(3)
            sku = c1.text_input("SKU Code *", placeholder="SKU-NEW-101")
            name = c2.text_input("Product Name *", placeholder="Aashirvaad Atta 10kg")
            category = c3.text_input("Category *", placeholder="Staples & Grains")
            c4, c5, c6 = st.columns(3)
            cost_price = c4.number_input("Cost Price (₹) *", min_value=0.0, value=250.0, step=5.0)
            unit_price = c5.number_input("Retail Selling Price (₹) *", min_value=0.0, value=295.0, step=5.0)
            opening_stock = c6.number_input("Opening Stock", min_value=0, value=40, step=1)
            c7, c8, c9, c10 = st.columns(4)
            reorder_lvl = c7.number_input("Reorder Level", min_value=0, value=20, step=1)
            safety_stk = c8.number_input("Safety Stock", min_value=0, value=10, step=1)
            hsn = c9.text_input("HSN Code (Demo)", placeholder="1101")
            gst = c10.number_input("GST % (Demo)", min_value=0.0, max_value=28.0, value=5.0, step=1.0)
            sup_sel = st.selectbox("Supplier", sup_choices, format_func=lambda x: x[0], key="add_prod_sup")
            desc = st.text_area("Description (optional)", height=70)
            if st.form_submit_button("Add Product", type="primary"):
                ok_p, res_p = call_backend(
                    create_product,
                    payload=ProductCreate(
                        store_id=active_store.id,
                        supplier_id=sup_sel[1],
                        sku=sku,
                        name=name,
                        category=category,
                        description=desc or None,
                        hsn_code=hsn or None,
                        gst_rate_pct=gst,
                        unit_price=unit_price,
                        cost_price=cost_price,
                        opening_stock=int(opening_stock),
                        reorder_level=int(reorder_lvl),
                        safety_stock=int(safety_stk),
                    ),
                    current_user=current_user,
                    db=db,
                )
                if ok_p:
                    st.success(f"Product '{res_p.name}' ({res_p.sku}) added.")
                    st.rerun()
                else:
                    st.error(str(res_p))

    with t2:
        if items:
            ep = st.selectbox("Select Product to Edit", items, format_func=lambda x: f"{x.name} ({x.sku})", key="edit_prod_sel")
            with st.form("edit_prod_form"):
                c1, c2, c3 = st.columns(3)
                en = c1.text_input("Product Name", value=ep.name)
                esku = c2.text_input("SKU", value=ep.sku)
                ecat = c3.text_input("Category", value=ep.category)
                c4, c5, c6 = st.columns(3)
                ecp = c4.number_input("Cost Price (₹)", min_value=0.0, value=float(ep.cost_price), step=5.0)
                eup = c5.number_input("Retail Price (₹)", min_value=0.0, value=float(ep.unit_price), step=5.0)
                erl = c6.number_input("Reorder Level", min_value=0, value=int(ep.reorder_level), step=1)
                c7, c8, c9 = st.columns(3)
                ess = c7.number_input("Safety Stock", min_value=0, value=int(ep.safety_stock), step=1)
                ehsn = c8.text_input("HSN Code", value=ep.hsn_code or "")
                egst = c9.number_input("GST %", min_value=0.0, max_value=28.0, value=float(ep.gst_rate_pct), step=1.0)
                default_idx = next((i for i, (_, sid) in enumerate(sup_choices) if sid == ep.supplier_id), 0)
                esup = st.selectbox("Supplier", sup_choices, index=default_idx, format_func=lambda x: x[0], key="edit_prod_sup")
                if st.form_submit_button("Save Changes", type="primary"):
                    ok_up, res_up = call_backend(
                        update_product,
                        product_id=ep.id,
                        payload=ProductUpdate(
                            supplier_id=esup[1] if esup[1] is not None else 0,
                            sku=esku,
                            name=en,
                            category=ecat,
                            hsn_code=ehsn or None,
                            gst_rate_pct=egst,
                            cost_price=ecp,
                            unit_price=eup,
                            reorder_level=int(erl),
                            safety_stock=int(ess),
                        ),
                        current_user=current_user,
                        db=db,
                    )
                    if ok_up:
                        st.success(f"Updated '{res_up.name}'.")
                        st.rerun()
                    else:
                        st.error(str(res_up))

    with t3:
        if items:
            dp = st.selectbox("Select Product to Delete", items, format_func=lambda x: f"{x.name} ({x.sku})", key="del_prod_sel")
            if st.button("Delete Product", key="del_prod_btn"):
                ok_dp, res_dp = call_backend(delete_product, product_id=dp.id, current_user=current_user, db=db)
                if ok_dp:
                    st.success(res_dp["message"])
                    st.rerun()
                else:
                    st.error(str(res_dp))


def render_inventory_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Inventory Control & Stock Ledger",
        f"Track live stock balances, valuation, adjustments, and audited movements for {active_store.name}.",
        badge="Auditable Ledger",
    )

    f1, f2 = st.columns(2)
    search = f1.text_input("Filter SKUs", key="inv_search")
    st_filter = f2.selectbox("Stock Health", ["all", "healthy", "low_stock", "out_of_stock"], key="inv_st")

    ok, overview = call_backend(
        inventory_overview,
        store_id=active_store.id,
        search=search or None,
        stock_status=st_filter,
        current_user=current_user,
        db=db,
    )
    if not ok:
        st.error(str(overview))
        return

    s = overview["summary"]
    render_kpi_row(
        [
            ("Total Units On Hand", f"{s['total_units']}", f"Across {s['total_skus']} SKUs"),
            ("Cost Valuation", format_inr(s["total_cost_valuation"]), f"Retail: {format_inr(s['total_retail_valuation'])}"),
            ("Low-Stock SKUs", f"{s['low_stock_count']}", "At or below reorder level"),
            ("Out-of-Stock SKUs", f"{s['out_of_stock_count']}", "Zero available stock"),
        ]
    )

    items = overview["items"]
    if items:
        st.markdown("<div style='height:0.65rem'></div>", unsafe_allow_html=True)
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "SKU": it["sku"],
                        "Product": it["name"],
                        "Category": it["category"],
                        "Current Stock": it["current_stock"],
                        "Reorder / Safety": f"RL {it['reorder_level']} · SS {it['safety_stock']}",
                        "Cost Valuation": format_inr(it["cost_valuation"]),
                        "Status": it["stock_status"].replace("_", " ").title(),
                    }
                    for it in items
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )

        with st.expander("Record Stock Adjustment / Opening Stock"):
            with st.form("adj_inv_form"):
                c1, c2, c3 = st.columns(3)
                prod_sel = c1.selectbox("Product", items, format_func=lambda x: f"{x['name']} ({x['sku']}) [Stock: {x['current_stock']}]")
                adj_type = c2.selectbox("Adjustment Type", ["adjustment_add", "adjustment_reduce", "opening_stock"])
                qty = c3.number_input("Quantity", min_value=1, value=10, step=1)
                notes = st.text_input("Notes / Reference", placeholder="Physical stock count reconciliation")
                if st.form_submit_button("Apply Stock Movement", type="primary"):
                    ok_a, res_a = call_backend(
                        adjust_inventory,
                        payload=InventoryAdjustmentRequest(
                            store_id=active_store.id,
                            product_id=prod_sel["id"],
                            adjustment_type=adj_type,
                            quantity=int(qty),
                            notes=notes or None,
                        ),
                        current_user=current_user,
                        db=db,
                    )
                    if ok_a:
                        st.success(f"Updated stock for {prod_sel['sku']} (New Stock: {res_a['current_stock']}).")
                        st.rerun()
                    else:
                        st.error(str(res_a))

    st.subheader("Auditable Stock Movement History")
    _, movs = call_backend(
        list_movements,
        store_id=active_store.id,
        product_id=None,
        movement_type=None,
        limit=150,
        current_user=current_user,
        db=db,
    )
    if isinstance(movs, list) and movs:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "Date": format_datetime_in(m.created_at),
                        "SKU": m.sku,
                        "Product": m.product_name,
                        "Type": m.movement_type.replace("_", " ").title(),
                        "Before": m.stock_before,
                        "Delta": f"+{m.quantity_change}" if m.quantity_change >= 0 else str(m.quantity_change),
                        "After": m.stock_after,
                        "Notes": m.notes or "—",
                    }
                    for m in movs
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )


def render_suppliers_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Supplier Directory & SKU Mapping",
        f"Manage vendors, Indian GSTIN/contact info, lead times, and purchase history for {active_store.name}.",
        badge=active_store.code,
    )
    ok, sups = call_backend(list_suppliers, store_id=active_store.id, search=None, status_filter=None, current_user=current_user, db=db)
    if not ok:
        st.error(str(sups))
        return

    if sups:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "Supplier": s.name,
                        "Contact": s.contact_person or "—",
                        "Phone": s.phone or "—",
                        "Email": s.email or "—",
                        "Lead Time": f"{s.lead_time_days}d",
                        "Sample GSTIN": s.gstin or "—",
                        "SKUs": s.product_count,
                        "POs": s.purchase_order_count,
                        "Total Spend": format_inr(s.total_purchased_amount),
                    }
                    for s in sups
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )

    t1, t2, t3 = st.tabs(["Add Supplier", "Map Products to Supplier", "Supplier Details / Delete"])
    with t1:
        with st.form("add_sup_form"):
            c1, c2 = st.columns(2)
            sname = c1.text_input("Supplier Name *", placeholder="Mahalaxmi FMCG Distributors")
            scontact = c2.text_input("Contact Person", placeholder="Suresh Kulkarni")
            c3, c4, c5 = st.columns(3)
            sphone = c3.text_input("Phone (+91)", placeholder="+91 98230 11223")
            semail = c4.text_input("Email", placeholder="orders@mahalaxmifmcg.in")
            slt = c5.number_input("Lead Time (days)", min_value=1, max_value=90, value=3)
            c6, c7, c8 = st.columns(3)
            sstate = c6.text_input("State", value="Maharashtra")
            spin = c7.text_input("PIN Code", value="411037")
            sgstin = c8.text_input("Sample GSTIN (Fictional)")
            if st.form_submit_button("Add Supplier", type="primary"):
                ok_s, res_s = call_backend(
                    create_supplier,
                    payload=SupplierCreate(
                        store_id=active_store.id,
                        name=sname,
                        contact_person=scontact or None,
                        phone=sphone or None,
                        email=semail or None,
                        state=sstate or None,
                        pincode=spin or None,
                        gstin=sgstin or None,
                        lead_time_days=int(slt),
                    ),
                    current_user=current_user,
                    db=db,
                )
                if ok_s:
                    st.success(f"Added supplier '{res_s.name}'.")
                    st.rerun()
                else:
                    st.error(str(res_s))

    with t2:
        if sups:
            _, prod_page = call_backend(
                list_products,
                store_id=active_store.id,
                search=None,
                category=None,
                stock_status=None,
                supplier_id=None,
                sort_by="name",
                sort_dir="asc",
                page=1,
                page_size=200,
                current_user=current_user,
                db=db,
            )
            store_prods = prod_page.items if hasattr(prod_page, "items") else []
            msel = st.selectbox("Select Supplier", sups, format_func=lambda x: x.name, key="map_sup_sel")
            current_ids = [p.id for p in store_prods if p.supplier_id == msel.id]
            selected = st.multiselect(
                "Assigned SKUs",
                store_prods,
                default=[p for p in store_prods if p.id in current_ids],
                format_func=lambda p: f"{p.name} ({p.sku})",
            )
            if st.button("Save SKU Mapping", type="primary"):
                ok_m, res_m = call_backend(
                    update_supplier_products,
                    supplier_id=msel.id,
                    payload=SupplierProductMapRequest(product_ids=[p.id for p in selected]),
                    current_user=current_user,
                    db=db,
                )
                if ok_m:
                    st.success(res_m["message"])
                    st.rerun()
                else:
                    st.error(str(res_m))

    with t3:
        if sups:
            dsel = st.selectbox("Select Supplier", sups, format_func=lambda x: x.name, key="det_sup_sel")
            c1, c2 = st.columns(2)
            if c1.button("Inspect Purchase History"):
                ok_det, det = call_backend(get_supplier_details, supplier_id=dsel.id, current_user=current_user, db=db)
                if ok_det:
                    st.write(f"Mapped Products: **{len(det['products'])}** | POs: **{len(det['purchase_history'])}**")
                    if det["purchase_history"]:
                        st.dataframe(
                            pd.DataFrame(
                                [
                                    {
                                        "PO #": po["po_number"],
                                        "Status": po["status"],
                                        "Total": format_inr(po["total_amount"]),
                                        "Created": format_datetime_in(po["created_at"]),
                                    }
                                    for po in det["purchase_history"]
                                ]
                            ),
                            use_container_width=True,
                            hide_index=True,
                        )
            if c2.button("Delete Supplier"):
                ok_del, res_del = call_backend(delete_supplier, supplier_id=dsel.id, current_user=current_user, db=db)
                if ok_del:
                    st.success(res_del["message"])
                    st.rerun()
                else:
                    st.error(str(res_del))


def render_purchase_orders_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Purchase Order Workflow",
        f"Create, submit, approve, reject, cancel, and receive supplier shipments for {active_store.name}.",
        badge="No Duplicate Additions",
    )

    _, pos = call_backend(
        list_purchase_orders,
        store_id=active_store.id,
        status_filter=None,
        supplier_id=None,
        search=None,
        date_from=None,
        date_to=None,
        current_user=current_user,
        db=db,
    )
    orders = pos if isinstance(pos, list) else []

    if orders:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "PO Number": po.po_number,
                        "Supplier": po.supplier_name or "N/A",
                        "Status": po.status,
                        "Lines": len(po.items),
                        "Ordered / Rec": f"{sum(i.quantity_ordered for i in po.items)} / {sum(i.quantity_received for i in po.items)}",
                        "Order Total": format_inr(po.total_amount),
                        "Created": format_datetime_in(po.created_at),
                    }
                    for po in orders
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )

    t1, t2 = st.tabs(["Manage / Receive Existing PO", "Create New Purchase Order"])
    with t1:
        if not orders:
            st.info("No purchase orders recorded yet.")
        else:
            sel_po = st.selectbox("Select Purchase Order", orders, format_func=lambda p: f"{p.po_number} · {p.supplier_name} · {p.status} ({format_inr(p.total_amount)})")
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "SKU": it.sku,
                            "Product": it.product_name,
                            "Ordered": it.quantity_ordered,
                            "Received": it.quantity_received,
                            "Remaining": max(0, it.quantity_ordered - it.quantity_received),
                            "Unit Cost": format_inr(it.unit_cost),
                            "Line Total": format_inr(it.line_total),
                        }
                        for it in sel_po.items
                    ]
                ),
                use_container_width=True,
                hide_index=True,
            )

            b1, b2, b3, b4 = st.columns(4)
            if sel_po.status == "Draft" and b1.button("Submit for Approval", use_container_width=True):
                ok_act, res_act = call_backend(submit_po, po_id=sel_po.id, current_user=current_user, db=db)
                st.success(f"{res_act.po_number} submitted.") if ok_act else st.error(str(res_act))
                if ok_act:
                    st.rerun()
            if sel_po.status in ("Draft", "Pending") and b2.button("Approve PO", type="primary", use_container_width=True):
                ok_act, res_act = call_backend(approve_po, po_id=sel_po.id, payload=POActionRequest(notes=None), current_user=current_user, db=db)
                st.success(f"{res_act.po_number} approved.") if ok_act else st.error(str(res_act))
                if ok_act:
                    st.rerun()
            if sel_po.status in ("Draft", "Pending") and b3.button("Reject PO", use_container_width=True):
                ok_act, res_act = call_backend(reject_po, po_id=sel_po.id, payload=POActionRequest(notes=None), current_user=current_user, db=db)
                st.warning(f"{res_act.po_number} rejected.") if ok_act else st.error(str(res_act))
                if ok_act:
                    st.rerun()
            if sel_po.status in ("Draft", "Pending", "Approved") and b4.button("Cancel PO", use_container_width=True):
                ok_act, res_act = call_backend(cancel_po, po_id=sel_po.id, payload=POActionRequest(notes=None), current_user=current_user, db=db)
                st.warning(f"{res_act.po_number} cancelled.") if ok_act else st.error(str(res_act))
                if ok_act:
                    st.rerun()

            if sel_po.status in ("Approved", "Partially received"):
                pending_items = [it for it in sel_po.items if it.quantity_ordered - it.quantity_received > 0]
                if pending_items:
                    with st.form(f"rec_form_{sel_po.id}"):
                        st.markdown("**Receive Delivery Quantities (Updates Stock Atomically)**")
                        rec_vals: dict[int, int] = {}
                        for it in pending_items:
                            rem = it.quantity_ordered - it.quantity_received
                            rec_vals[it.id] = int(
                                st.number_input(f"{it.product_name} ({it.sku}) — Remaining: {rem}", min_value=0, max_value=rem, value=rem, step=1)
                            )
                        rec_note = st.text_input("Receiving Note", placeholder="Challan verified")
                        if st.form_submit_button("Confirm Receipt & Update Stock", type="primary"):
                            rec_payload = [POReceiveItem(item_id=iid, receive_quantity=q) for iid, q in rec_vals.items() if q > 0]
                            if not rec_payload:
                                st.warning("Enter at least 1 unit to receive.")
                            else:
                                ok_r, res_r = call_backend(
                                    receive_po,
                                    po_id=sel_po.id,
                                    payload=POReceiveRequest(items=rec_payload, notes=rec_note or None),
                                    current_user=current_user,
                                    db=db,
                                )
                                if ok_r:
                                    st.success(f"Stock updated! New PO status: {res_r.status}")
                                    st.rerun()
                                else:
                                    st.error(str(res_r))

    with t2:
        _, sup_list = call_backend(list_suppliers, store_id=active_store.id, search=None, status_filter="active", current_user=current_user, db=db)
        _, prod_page = call_backend(
            list_products, store_id=active_store.id, search=None, category=None, stock_status=None, supplier_id=None,
            sort_by="name", sort_dir="asc", page=1, page_size=200, current_user=current_user, db=db,
        )
        prods = prod_page.items if hasattr(prod_page, "items") else []
        if not sup_list or not prods:
            st.warning("Ensure you have at least 1 active supplier and 1 product first.")
        else:
            with st.form("create_po_form"):
                c1, c2 = st.columns(2)
                po_sup = c1.selectbox("Supplier *", sup_list, format_func=lambda s: s.name)
                po_stat = c2.selectbox("Initial Status", ["Pending", "Draft"])
                sel_prods = st.multiselect("Select Products *", prods, format_func=lambda p: f"{p.name} ({p.sku}) · Cost {format_inr(p.cost_price)}")
                line_qtys: dict[int, int] = {}
                for sp in sel_prods:
                    line_qtys[sp.id] = int(st.number_input(f"Order Quantity for {sp.sku}", min_value=1, value=25, step=5, key=f"poq_{sp.id}"))
                po_note = st.text_input("Notes")
                if st.form_submit_button("Create Purchase Order", type="primary"):
                    if not sel_prods:
                        st.error("Select at least one product.")
                    else:
                        items_in = [POItemCreate(product_id=pid, quantity_ordered=q, unit_cost=None) for pid, q in line_qtys.items()]
                        ok_cp, res_cp = call_backend(
                            create_purchase_order,
                            payload=POCreate(store_id=active_store.id, supplier_id=po_sup.id, status=po_stat, notes=po_note or None, items=items_in),
                            current_user=current_user,
                            db=db,
                        )
                        if ok_cp:
                            st.success(f"Created PO {res_cp.po_number} totaling {format_inr(res_cp.total_amount)}.")
                            st.rerun()
                        else:
                            st.error(str(res_cp))


def render_sales_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Sales & Returns Management",
        f"Record customer invoices with automatic stock deduction and partial/full return restoration for {active_store.name}.",
        badge="Strict Stock Protection" if not active_store.allow_negative_stock else "Negative Stock Allowed",
    )

    _, sales = call_backend(
        list_sales,
        store_id=active_store.id,
        search=None,
        status_filter=None,
        product_id=None,
        date_from=None,
        date_to=None,
        current_user=current_user,
        db=db,
    )
    sale_rows = sales if isinstance(sales, list) else []

    if sale_rows:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "Invoice #": s.invoice_number,
                        "Customer": s.customer_name or "Walk-in Grahak",
                        "Date": format_datetime_in(s.transaction_date),
                        "Items": len(s.items),
                        "Net Units": sum(i.quantity - i.returned_quantity for i in s.items),
                        "Returned Units": sum(i.returned_quantity for i in s.items),
                        "Net Revenue": format_inr(sum((i.quantity - i.returned_quantity) * i.unit_price for i in s.items)),
                        "Status": s.status,
                    }
                    for s in sale_rows
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )

    t1, t2 = st.tabs(["Record New Sale", "Process Return"])
    with t1:
        _, prod_page = call_backend(
            list_products, store_id=active_store.id, search=None, category=None, stock_status=None, supplier_id=None,
            sort_by="name", sort_dir="asc", page=1, page_size=200, current_user=current_user, db=db,
        )
        prods = prod_page.items if hasattr(prod_page, "items") else []
        if prods:
            with st.form("create_sale_form"):
                c1, c2 = st.columns(2)
                cust = c1.text_input("Customer Name", value="Walk-in Grahak")
                snote = c2.text_input("Notes (optional)")
                picked = st.multiselect("Products *", prods, format_func=lambda p: f"{p.name} ({p.sku}) · Stock: {p.current_stock} · MRP {format_inr(p.unit_price)}")
                qtys: dict[int, int] = {}
                for p in picked:
                    qtys[p.id] = int(st.number_input(f"Quantity for {p.sku} (Avail: {p.current_stock})", min_value=1, value=1, step=1, key=f"sq_{p.id}"))
                if st.form_submit_button("Complete Sale & Deduct Stock", type="primary"):
                    if not picked:
                        st.error("Select at least one SKU.")
                    else:
                        ok_s, res_s = call_backend(
                            create_sale,
                            payload=SaleCreate(
                                store_id=active_store.id,
                                customer_name=cust or "Walk-in Grahak",
                                notes=snote or None,
                                items=[SaleItemCreate(product_id=pid, quantity=q, unit_price=None) for pid, q in qtys.items()],
                            ),
                            current_user=current_user,
                            db=db,
                        )
                        if ok_s:
                            st.success(f"Recorded sale {res_s.invoice_number} ({format_inr(res_s.total_amount)}).")
                            st.rerun()
                        else:
                            st.error(str(res_s))

    with t2:
        returnable_sales = [s for s in sale_rows if s.status != "Returned"]
        if not returnable_sales:
            st.info("No open invoices with returnable items.")
        else:
            rsel = st.selectbox("Select Invoice", returnable_sales, format_func=lambda s: f"{s.invoice_number} · {s.customer_name} ({format_inr(s.total_amount)})")
            with st.form(f"ret_form_{rsel.id}"):
                ret_vals: dict[int, int] = {}
                for it in rsel.items:
                    rem = it.quantity - it.returned_quantity
                    if rem > 0:
                        ret_vals[it.id] = int(
                            st.number_input(f"Return qty — {it.product_name} ({it.sku}, returnable: {rem})", min_value=0, max_value=rem, value=0, step=1)
                        )
                reason = st.text_input("Return Reason", placeholder="Customer returned undamaged pack")
                if st.form_submit_button("Process Return & Restore Stock", type="primary"):
                    payload_items = [SaleReturnItem(sale_item_id=iid, return_quantity=q) for iid, q in ret_vals.items() if q > 0]
                    if not payload_items:
                        st.warning("Enter at least 1 unit to return.")
                    else:
                        ok_r, res_r = call_backend(
                            process_sale_return,
                            sale_id=rsel.id,
                            payload=SaleReturnRequest(items=payload_items, reason=reason or None),
                            current_user=current_user,
                            db=db,
                        )
                        if ok_r:
                            st.success(f"Return processed for {res_r.invoice_number}. New status: {res_r.status}.")
                            st.rerun()
                        else:
                            st.error(str(res_r))


def render_alerts_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Low-Stock Alerts & Replenishment",
        f"Threshold-based alerts remain separated from ML-based replenishment recommendations for {active_store.name}. Confirmation is required before PO creation.",
        badge="Human-in-the-Loop",
    )

    f1, f2 = st.columns(2)
    src_f = f1.selectbox("Source", ["all", "rule_reorder", "ml_dqn_integrated"])
    st_f = f2.selectbox("Status", ["open", "all", "confirmed", "resolved", "dismissed"])

    ok, alerts = call_backend(
        list_alerts,
        store_id=active_store.id,
        source_type=src_f,
        status_filter=st_f,
        current_user=current_user,
        db=db,
    )
    if not ok:
        st.error(str(alerts))
        return

    rule_alerts = [a for a in alerts if a.source_type == "rule_reorder"]
    ml_alerts = [a for a in alerts if a.source_type == "ml_dqn_integrated"]
    _, sups = call_backend(list_suppliers, store_id=active_store.id, search=None, status_filter="active", current_user=current_user, db=db)
    sup_list = sups if isinstance(sups, list) else []

    def _render_alert_group(header_label: str, group_rows: list) -> None:
        st.subheader(f"{header_label} ({len(group_rows)})")
        if not group_rows:
            st.info("None in this filter view.")
            return
        for a in group_rows:
            with st.expander(f"[{a.status.upper()}] {a.title} · Suggested +{a.suggested_quantity} units", expanded=(a.status == "open")):
                st.write(a.message)
                st.caption(
                    f"SKU: `{a.sku}` · Live Stock: **{a.current_live_stock}** · Reorder Level: **{a.reorder_level_snapshot}** · Created: {format_datetime_in(a.created_at)}"
                )
                if a.status == "open":
                    c1, c2, c3 = st.columns([1.2, 1.5, 1])
                    qty = c1.number_input("Confirm Qty", min_value=1, value=max(1, a.suggested_quantity), step=10, key=f"aq_{a.id}")
                    sup_opt = c2.selectbox(
                        "Supplier for Draft PO",
                        [("Auto / Mapped Supplier", None)] + [(s.name, s.id) for s in sup_list],
                        format_func=lambda x: x[0],
                        key=f"as_{a.id}",
                    )
                    if c3.button("Confirm & Create Draft PO", type="primary", key=f"ac_{a.id}", use_container_width=True):
                        ok_c, res_c = call_backend(
                            confirm_recommendation,
                            alert_id=a.id,
                            payload=RecommendationConfirmRequest(
                                create_purchase_order=True,
                                override_quantity=int(qty),
                                supplier_id=sup_opt[1],
                            ),
                            current_user=current_user,
                            db=db,
                        )
                        if ok_c:
                            st.success(res_c["message"])
                            st.rerun()
                        else:
                            st.error(str(res_c))
                    if st.button("Dismiss Alert", key=f"ad_{a.id}"):
                        ok_d, _ = call_backend(dismiss_alert, alert_id=a.id, current_user=current_user, db=db)
                        if ok_d:
                            st.rerun()
                elif a.linked_po_id:
                    st.success(f"Confirmed and linked to Draft PO #{a.linked_po_id}.")

    _render_alert_group("Rule-Based Reorder & Out-of-Stock Alerts", rule_alerts)
    st.markdown("---")
    _render_alert_group("ML-Based DQN Replenishment Recommendations", ml_alerts)
