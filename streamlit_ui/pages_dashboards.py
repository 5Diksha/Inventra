from __future__ import annotations

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from app.models import Store, User
from app.routers.admin import admin_dashboard, list_users, update_user_access
from app.routers.analytics import shopkeeper_dashboard
from app.schemas import ShopkeeperStatusUpdate
from app.utils.formatting import format_date_in, format_datetime_in, format_inr
from streamlit_ui.backend_bridge import call_backend
from streamlit_ui.styles import PALETTES, render_kpi_row, render_page_header, style_plotly


def render_admin_dashboard(db, current_user: User, palette_key: str) -> None:
    render_page_header(
        "Platform Administration Console",
        "Monitor shopkeeper onboarding, multi-store operations, platform inventory metrics, access permissions, and ML readiness.",
        badge="Admin RBAC Protected",
    )

    ok, data = call_backend(admin_dashboard, _admin=current_user, db=db)
    if not ok or not isinstance(data, dict):
        st.error(f"Could not load Admin Dashboard: {data}")
        return

    kpis = data["kpis"]
    render_kpi_row(
        [
            ("Registered Shopkeepers", f"{kpis['total_shopkeepers']}", f"{kpis['active_shopkeepers']} active accounts"),
            ("Total Stores", f"{kpis['total_stores']}", "Tenant-isolated stores"),
            ("Platform Products", f"{kpis['total_products']}", f"{kpis['total_inventory_units']} total units"),
            ("Inventory Movements", f"{kpis['total_inventory_records']}", "Audited ledger records"),
        ]
    )
    st.markdown("<div style='height:0.65rem'></div>", unsafe_allow_html=True)
    render_kpi_row(
        [
            ("Sales Transactions", f"{kpis['total_sales_transactions']}", f"Revenue: {format_inr(kpis['total_sales_revenue'])}"),
            ("Purchase Orders", f"{kpis['total_purchase_orders']}", "Across all stores"),
            ("XGBoost Module", data["model_overview"]["xgboost_mode"], "MAE 74.1223 (Research)"),
            ("DQN Agent", data["model_overview"]["dqn_mode"], "Best Checkpoint Ep. 120"),
        ]
    )

    st.markdown("---")
    pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
    c1, c2 = st.columns(2)
    with c1:
        st_rows = data["store_activity"]
        if st_rows:
            df_st = pd.DataFrame(st_rows)
            fig = px.bar(
                df_st,
                x="store_name",
                y="sales_revenue",
                color_discrete_sequence=[pal["chart_series"][0]],
                labels={"store_name": "Store", "sales_revenue": "Revenue (₹)"},
            )
            st.plotly_chart(style_plotly(fig, palette_key, "Sales Revenue by Store (₹)"), use_container_width=True)
        else:
            st.info("No stores registered yet.")

    with c2:
        cat_rows = data["inventory_statistics"]
        if cat_rows:
            df_cat = pd.DataFrame(cat_rows)
            fig2 = px.pie(
                df_cat,
                names="category",
                values="valuation",
                hole=0.52,
                color_discrete_sequence=pal["chart_series"],
            )
            st.plotly_chart(style_plotly(fig2, palette_key, "Platform Inventory Valuation by Category (₹)"), use_container_width=True)
        else:
            st.info("No category valuation records yet.")

    st.subheader("Shopkeeper Management & Access Permissions")
    f1, f2, f3 = st.columns([2, 1, 1])
    search_u = f1.text_input("Search shopkeeper name or email", key="admin_u_search")
    status_f = f2.selectbox("Status Filter", ["all", "active", "inactive"], key="admin_u_status")
    role_f = f3.selectbox("Role Filter", ["all", "shopkeeper", "admin"], key="admin_u_role")

    ok_u, users_list = call_backend(
        list_users,
        search=search_u or None,
        status_filter=status_f,
        role_filter=role_f,
        _admin=current_user,
        db=db,
    )
    if ok_u and users_list:
        df_u = pd.DataFrame(
            [
                {
                    "ID": u["id"],
                    "Full Name": u["full_name"],
                    "Email": u["email"],
                    "Role": u["role"].upper(),
                    "Status": "Active" if u["is_active"] else "Inactive",
                    "Stores": u["store_count"],
                    "SKUs": u["product_count"],
                    "Joined": format_date_in(u["created_at"]),
                }
                for u in users_list
            ]
        )
        st.dataframe(df_u, use_container_width=True, hide_index=True)

        shop_targets = [u for u in users_list if u["id"] != current_user.id]
        if shop_targets:
            with st.expander("Activate / Deactivate Account"):
                sel = st.selectbox(
                    "Select Account",
                    shop_targets,
                    format_func=lambda u: f"{u['full_name']} ({u['email']}) — {'Active' if u['is_active'] else 'Inactive'}",
                )
                b1, b2 = st.columns(2)
                if b1.button("Activate Account", disabled=sel["is_active"], use_container_width=True):
                    ok_act, res = call_backend(
                        update_user_access,
                        user_id=sel["id"],
                        payload=ShopkeeperStatusUpdate(is_active=True, role=None),
                        admin=current_user,
                        db=db,
                    )
                    if ok_act:
                        st.success(res["message"])
                        st.rerun()
                    else:
                        st.error(str(res))
                if b2.button("Deactivate Account", disabled=not sel["is_active"], use_container_width=True):
                    ok_deact, res = call_backend(
                        update_user_access,
                        user_id=sel["id"],
                        payload=ShopkeeperStatusUpdate(is_active=False, role=None),
                        admin=current_user,
                        db=db,
                    )
                    if ok_deact:
                        st.warning(res["message"])
                        st.rerun()
                    else:
                        st.error(str(res))

    t1, t2 = st.tabs(["Store Activity Breakdown", "Platform Audit History"])
    with t1:
        if data["store_activity"]:
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "Store": s["store_name"],
                            "Code": s["store_code"],
                            "City": s["city"] or "—",
                            "Owner": s["owner_name"],
                            "SKUs": s["product_count"],
                            "Stock Units": s["stock_units"],
                            "Sales": s["sales_count"],
                            "Revenue": format_inr(s["sales_revenue"]),
                            "POs": s["po_count"],
                        }
                        for s in data["store_activity"]
                    ]
                ),
                use_container_width=True,
                hide_index=True,
            )
    with t2:
        if data["activity_history"]:
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "Timestamp": format_datetime_in(a["created_at"]),
                            "Action": a["action"],
                            "Actor": a["actor_email"],
                            "Details": a["details"],
                        }
                        for a in data["activity_history"]
                    ]
                ),
                use_container_width=True,
                hide_index=True,
            )


def render_shopkeeper_dashboard(db, current_user: User, active_store: Store, palette_key: str) -> None:
    render_page_header(
        f"Store Intelligence — {active_store.name}",
        f"Operational analytics, stock health, sales velocity, valuation, and supplier spend for {active_store.code} ({active_store.city or 'India'}).",
        badge=f"{active_store.code} · INR",
    )

    # Initial unfiltered fetch to get categories, products, suppliers for filters
    ok_meta, meta_res = call_backend(
        shopkeeper_dashboard,
        store_id=active_store.id,
        date_from=None,
        date_to=None,
        product_id=None,
        category=None,
        supplier_id=None,
        current_user=current_user,
        db=db,
    )
    if not ok_meta or not isinstance(meta_res, dict):
        st.error(f"Unable to load analytics: {meta_res}")
        return

    opts = meta_res["filter_options"]
    with st.expander("Analytics Filters (Category, Product, Supplier, Date Range)", expanded=False):
        c1, c2, c3, c4, c5 = st.columns(5)
        cat_choice = c1.selectbox("Category", ["all"] + opts["categories"], key="dash_cat")
        prod_opts = [("All Products", None)] + [(f"{p['name']} ({p['sku']})", p["id"]) for p in opts["products"]]
        prod_choice = c2.selectbox("Product", prod_opts, format_func=lambda x: x[0], key="dash_prod")
        sup_opts = [("All Suppliers", None)] + [(s["name"], s["id"]) for s in opts["suppliers"]]
        sup_choice = c3.selectbox("Supplier", sup_opts, format_func=lambda x: x[0], key="dash_sup")
        d_from = c4.date_input("Date From", value=None, format="DD/MM/YYYY", key="dash_from")
        d_to = c5.date_input("Date To", value=None, format="DD/MM/YYYY", key="dash_to")

    ok, data = call_backend(
        shopkeeper_dashboard,
        store_id=active_store.id,
        date_from=d_from.isoformat() if d_from else None,
        date_to=d_to.isoformat() if d_to else None,
        product_id=prod_choice[1],
        category=None if cat_choice == "all" else cat_choice,
        supplier_id=sup_choice[1],
        current_user=current_user,
        db=db,
    )
    if not ok or not isinstance(data, dict):
        st.error(f"Dashboard query error: {data}")
        return

    kpis = data["kpis"]
    render_kpi_row(
        [
            ("Total Products", f"{kpis['total_products']}", "Catalog SKUs"),
            ("Inventory Valuation", format_inr(kpis["total_inventory_value"]), "At cost price"),
            ("Total Sales Revenue", format_inr(kpis["total_sales"]), f"{kpis['total_sales_count']} invoices"),
            ("Total Units Sold", f"{kpis['total_units_sold']}", "Net after returns"),
        ]
    )
    st.markdown("<div style='height:0.65rem'></div>", unsafe_allow_html=True)
    render_kpi_row(
        [
            ("Low-Stock SKUs", f"{kpis['low_stock_products']}", "At/below reorder level"),
            ("Out-of-Stock SKUs", f"{kpis['out_of_stock_products']}", "Zero units on hand"),
            ("Pending Purchase Orders", f"{kpis['pending_purchase_orders']}", "Open Draft/Pending/Approved"),
            ("Recent Ledger Events", f"{kpis['recent_activity_count']}", "Audited movements"),
        ]
    )

    st.markdown("---")
    charts = data["charts"]
    pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
    colors = pal["chart_series"]

    tab_sales, tab_stock, tab_po = st.tabs(
        ["Sales & Revenue Trends", "Stock Levels & Valuation", "Top Products, POs & Suppliers"]
    )

    with tab_sales:
        c1, c2 = st.columns(2)
        with c1:
            if charts["daily_sales_trends"]:
                df_d = pd.DataFrame(charts["daily_sales_trends"])
                df_d["date_in"] = df_d["date"].apply(format_date_in)
                fig = px.area(
                    df_d,
                    x="date_in",
                    y="revenue",
                    color_discrete_sequence=[colors[2]],
                    labels={"date_in": "Date", "revenue": "Revenue (₹)"},
                )
                st.plotly_chart(style_plotly(fig, palette_key, "Daily Sales Revenue Trend (₹)"), use_container_width=True)
            else:
                st.info("No daily sales recorded in this filter window.")

        with c2:
            if charts["monthly_sales_trends"]:
                df_m = pd.DataFrame(charts["monthly_sales_trends"])
                fig = px.bar(
                    df_m,
                    x="month",
                    y="revenue",
                    color_discrete_sequence=[colors[0]],
                    labels={"month": "Month", "revenue": "Revenue (₹)"},
                )
                st.plotly_chart(style_plotly(fig, palette_key, "Monthly Sales Trends (₹)"), use_container_width=True)
            else:
                st.info("No monthly sales trends available.")

        if charts["revenue_trends"]:
            df_r = pd.DataFrame(charts["revenue_trends"])
            df_r["date_in"] = df_r["date"].apply(format_date_in)
            fig_c = px.line(
                df_r,
                x="date_in",
                y="cumulative_revenue",
                markers=True,
                color_discrete_sequence=[colors[1]],
                labels={"date_in": "Date", "cumulative_revenue": "Cumulative Revenue (₹)"},
            )
            st.plotly_chart(style_plotly(fig_c, palette_key, "Cumulative Revenue Trajectory (₹)", height=290), use_container_width=True)

    with tab_stock:
        c1, c2 = st.columns(2)
        with c1:
            if charts["stock_by_product"]:
                df_s = pd.DataFrame(charts["stock_by_product"])
                fig = go.Figure()
                fig.add_trace(go.Bar(name="Current Stock", x=df_s["name"], y=df_s["current_stock"], marker_color=colors[0]))
                fig.add_trace(go.Bar(name="Reorder Level", x=df_s["name"], y=df_s["reorder_level"], marker_color=colors[2]))
                fig.update_layout(barmode="group")
                st.plotly_chart(style_plotly(fig, palette_key, "Current Stock vs Reorder Level"), use_container_width=True)
            else:
                st.info("No products match your filter.")

        with c2:
            if charts["stock_by_product"]:
                df_s = pd.DataFrame(charts["stock_by_product"])
                fig = px.bar(
                    df_s,
                    x="name",
                    y="cost_valuation",
                    color_discrete_sequence=[colors[3]],
                    labels={"name": "Product", "cost_valuation": "Cost Valuation (₹)"},
                )
                st.plotly_chart(style_plotly(fig, palette_key, "Inventory Valuation by Product (₹)"), use_container_width=True)

        if charts["category_distribution"]:
            df_cat = pd.DataFrame(charts["category_distribution"])
            fig_pie = px.pie(
                df_cat,
                names="category",
                values="valuation",
                hole=0.5,
                color_discrete_sequence=colors,
            )
            st.plotly_chart(style_plotly(fig_pie, palette_key, "Category-Wise Inventory Distribution (₹)", height=310), use_container_width=True)

    with tab_po:
        c1, c2 = st.columns(2)
        with c1:
            if charts["top_selling_products"]:
                df_top = pd.DataFrame(charts["top_selling_products"])
                fig = px.bar(
                    df_top,
                    y="name",
                    x="units_sold",
                    orientation="h",
                    color_discrete_sequence=[colors[0]],
                    labels={"name": "Product", "units_sold": "Units Sold"},
                )
                st.plotly_chart(style_plotly(fig, palette_key, "Top-Selling Products (Units)"), use_container_width=True)
            else:
                st.info("No product sales recorded yet.")

        with c2:
            if charts["purchase_order_status"]:
                df_po = pd.DataFrame(charts["purchase_order_status"])
                fig = px.pie(
                    df_po,
                    names="status",
                    values="count",
                    hole=0.45,
                    color_discrete_sequence=colors,
                )
                st.plotly_chart(style_plotly(fig, palette_key, "Purchase Order Status Breakdown"), use_container_width=True)
            else:
                st.info("No purchase orders yet.")

        if charts["supplier_analysis"]:
            df_sup = pd.DataFrame(charts["supplier_analysis"])
            fig_sup = px.bar(
                df_sup,
                x="name",
                y="total_spend",
                color_discrete_sequence=[colors[1]],
                labels={"name": "Supplier", "total_spend": "Total PO Spend (₹)"},
            )
            st.plotly_chart(style_plotly(fig_sup, palette_key, "Supplier Spend Analysis (₹)", height=290), use_container_width=True)

    st.subheader("Recent Inventory Activity Ledger")
    if data["recent_activity"]:
        st.dataframe(
            pd.DataFrame(
                [
                    {
                        "Date": format_datetime_in(m["created_at"]),
                        "SKU": m["sku"],
                        "Product": m["product_name"],
                        "Movement": m["movement_type"].replace("_", " ").title(),
                        "Change": f"+{m['quantity_change']}" if m["quantity_change"] >= 0 else str(m["quantity_change"]),
                        "Stock After": m["stock_after"],
                        "Notes": m["notes"] or "—",
                    }
                    for m in data["recent_activity"]
                ]
            ),
            use_container_width=True,
            hide_index=True,
        )
    else:
        st.info("No stock movements recorded yet for this store.")
