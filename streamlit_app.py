from __future__ import annotations

import streamlit as st

st.set_page_config(
    page_title="INVENTRA — Intelligent Inventory Optimization System",
    page_icon="📦",
    layout="wide",
    initial_sidebar_state="expanded",
)

from streamlit_ui.backend_bridge import (  # noqa: E402
    get_accessible_stores,
    get_db_session,
    init_inventra_db,
    load_active_user,
)
from streamlit_ui.pages_auth import render_auth_screen  # noqa: E402
from streamlit_ui.pages_dashboards import (  # noqa: E402
    render_admin_dashboard,
    render_shopkeeper_dashboard,
)
from streamlit_ui.pages_data_ml import (  # noqa: E402
    render_csv_import_page,
    render_dqn_page,
    render_forecasting_page,
    render_integrated_page,
    render_reports_page,
    render_research_page,
    render_settings_page,
)
from streamlit_ui.pages_operations import (  # noqa: E402
    render_alerts_page,
    render_inventory_page,
    render_products_page,
    render_purchase_orders_page,
    render_sales_page,
    render_stores_page,
    render_suppliers_page,
)
from streamlit_ui.styles import PALETTES, apply_earthy_theme  # noqa: E402


def _init_session_defaults() -> None:
    if "palette" not in st.session_state:
        st.session_state["palette"] = "beige-cream"


def main() -> None:
    _init_session_defaults()
    db_dialect = init_inventra_db()

    palette_key = st.session_state["palette"]
    apply_earthy_theme(palette_key)

    with get_db_session() as db:
        current_user = load_active_user(db, st.session_state.get("user_id"))

        with st.sidebar:
            st.markdown(
                """
                <div style="padding:0.4rem 0 0.7rem 0;">
                    <div style="font-size:1.35rem;font-weight:800;letter-spacing:0.04em;">INVENTRA</div>
                    <div style="font-size:0.78rem;opacity:0.78;">Intelligent Inventory Optimization System</div>
                </div>
                """,
                unsafe_allow_html=True,
            )

            pal_keys = list(PALETTES.keys())
            cur_p_idx = pal_keys.index(palette_key) if palette_key in pal_keys else 0
            chosen_label = st.selectbox(
                "Theme Palette",
                [PALETTES[k]["label"] for k in pal_keys],
                index=cur_p_idx,
                key="sidebar_palette_select",
            )
            chosen_key = next(k for k in pal_keys if PALETTES[k]["label"] == chosen_label)
            if chosen_key != palette_key:
                st.session_state["palette"] = chosen_key
                st.rerun()

            st.caption(f"Storage Engine: `{db_dialect}`")

            if current_user is None:
                st.markdown("---")
                st.info("Sign in or create a Shopkeeper account to access INVENTRA.")
            else:
                st.markdown("---")
                st.markdown(
                    f"**{current_user.full_name}**  \n"
                    f"`{current_user.role.upper()}` · {current_user.email}"
                )

                active_store = None
                if current_user.role == "shopkeeper":
                    stores = get_accessible_stores(db, current_user)
                    if stores:
                        store_ids = [s.id for s in stores]
                        store_labels = {s.id: f"{s.name} ({s.code})" for s in stores}
                        cur_sid = st.session_state.get("active_store_id") or current_user.active_store_id
                        if cur_sid not in store_ids:
                            cur_sid = store_ids[0]
                        st_idx = store_ids.index(cur_sid)
                        selected_sid = st.selectbox(
                            "Active Store",
                            store_ids,
                            index=st_idx,
                            format_func=lambda sid: store_labels[sid],
                            key="sidebar_active_store_sel",
                        )
                        if selected_sid != cur_sid:
                            current_user.active_store_id = selected_sid
                            db.commit()
                            st.session_state["active_store_id"] = selected_sid
                            st.rerun()
                        active_store = next(s for s in stores if s.id == selected_sid)
                        st.session_state["active_store_id"] = active_store.id

                st.markdown("---")
                if current_user.role == "admin":
                    nav_items = [
                        "Admin Dashboard",
                        "Demand Forecasting",
                        "DQN Optimizer",
                        "Research Performance",
                        "Settings",
                    ]
                else:
                    nav_items = [
                        "Dashboard",
                        "Stores",
                        "Products",
                        "Inventory",
                        "Suppliers",
                        "Purchase Orders",
                        "Sales & Returns",
                        "Alerts & Reorder",
                        "CSV Import",
                        "Reports & Export",
                        "Demand Forecasting",
                        "DQN Optimizer",
                        "Integrated Pipeline",
                        "Research Performance",
                        "Settings",
                    ]

                page = st.radio("Navigation", nav_items, key="nav_radio")

                st.markdown("---")
                if st.button("Sign Out", use_container_width=True, key="sidebar_logout"):
                    for k in list(st.session_state.keys()):
                        if k != "palette":
                            st.session_state.pop(k, None)
                    st.rerun()

        if current_user is None:
            render_auth_screen(db)
            return

        if current_user.role == "admin":
            if page == "Admin Dashboard":
                render_admin_dashboard(db, current_user, palette_key)
            elif page == "Demand Forecasting":
                render_forecasting_page(db, current_user, None, palette_key)
            elif page == "DQN Optimizer":
                render_dqn_page(db, current_user, None, palette_key)
            elif page == "Research Performance":
                render_research_page(current_user, palette_key)
            elif page == "Settings":
                render_settings_page(db, current_user, palette_key)
            return

        if active_store is None:
            st.warning("No active store found for your account yet. Please create one below.")
            render_stores_page(db, current_user, active_store)  # type: ignore[arg-type]
            return

        if page == "Dashboard":
            render_shopkeeper_dashboard(db, current_user, active_store, palette_key)
        elif page == "Stores":
            render_stores_page(db, current_user, active_store)
        elif page == "Products":
            render_products_page(db, current_user, active_store)
        elif page == "Inventory":
            render_inventory_page(db, current_user, active_store)
        elif page == "Suppliers":
            render_suppliers_page(db, current_user, active_store)
        elif page == "Purchase Orders":
            render_purchase_orders_page(db, current_user, active_store)
        elif page == "Sales & Returns":
            render_sales_page(db, current_user, active_store)
        elif page == "Alerts & Reorder":
            render_alerts_page(db, current_user, active_store)
        elif page == "CSV Import":
            render_csv_import_page(db, current_user, active_store)
        elif page == "Reports & Export":
            render_reports_page(db, current_user, active_store)
        elif page == "Demand Forecasting":
            render_forecasting_page(db, current_user, active_store, palette_key)
        elif page == "DQN Optimizer":
            render_dqn_page(db, current_user, active_store, palette_key)
        elif page == "Integrated Pipeline":
            render_integrated_page(db, current_user, active_store, palette_key)
        elif page == "Research Performance":
            render_research_page(current_user, palette_key)
        elif page == "Settings":
            render_settings_page(db, current_user, palette_key)


if __name__ == "__main__":
    main()
