from __future__ import annotations

import pandas as pd
import plotly.express as px
import plotly.graph_objects as go
import streamlit as st

from app.auth import hash_password, verify_password
from app.ml.dqn_service import dqn_service
from app.ml.research_constants import DQN_RECORDED_CONFIG, XGBOOST_RECORDED_METRICS
from app.ml.xgboost_service import xgboost_service
from app.models import Store, User
from app.routers.ml import (
    download_xgboost_sample_csv,
    dqn_status,
    get_product_dqn_state,
    integrated_confirm,
    integrated_run,
    list_dqn_history,
    list_forecast_history,
    research_performance,
    run_dqn_optimization,
    run_xgboost_forecast,
    xgboost_status,
)
from app.routers.products import list_products
from app.routers.suppliers import list_suppliers
from app.schemas import (
    DQNOptimizeRequest,
    ForecastRunRequest,
    IntegratedConfirmRequest,
    IntegratedOptimizeRequest,
)
from app.services.audit import log_audit
from app.services.csv_service import commit_csv_import, get_sample_csv, preview_csv_import
from app.services.report_service import export_report_csv, export_report_pdf, generate_report_data
from app.utils.formatting import format_datetime_in, format_inr
from streamlit_ui.backend_bridge import call_backend
from streamlit_ui.styles import PALETTES, render_kpi_row, render_page_header, style_plotly


def _render_mode_banner(mode: str, message: str) -> None:
    if mode == "ARTIFACT_MODEL":
        st.success(f"**LIVE MODEL ARTIFACT ACTIVE** — {message}")
    else:
        st.warning(f"**DEMO MODE (Honest Fallback)** — {message}")


def render_csv_import_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "CSV Bulk Import & Validation",
        f"Validate, preview, detect duplicates/errors, and transactionally import products or opening stock into {active_store.name}.",
        badge=active_store.code,
    )

    import_type_label = st.radio(
        "Import Dataset Type",
        ["Product Catalog CSV", "Opening Inventory Stocktake CSV"],
        horizontal=True,
        key="csv_imp_type_radio",
    )
    import_type = "products" if "Product" in import_type_label else "opening_inventory"

    sample_filename, sample_content = get_sample_csv(import_type)
    c1, c2 = st.columns([1.2, 2.2])
    c1.download_button(
        f"Download Sample ({sample_filename})",
        data=sample_content,
        file_name=sample_filename,
        mime="text/csv",
        use_container_width=True,
    )
    c2.info(
        "Existing products and stocktake entries are never silently overwritten. "
        "All rows are validated and previewed before a single database transaction commits."
    )

    uploaded = st.file_uploader(
        "Upload CSV file (.csv)",
        type=["csv"],
        key=f"csv_uploader_{import_type}",
    )

    if uploaded is not None and st.button("Preview & Validate CSV", type="primary"):
        raw_bytes = uploaded.getvalue()
        ok, prev = call_backend(
            preview_csv_import,
            db,
            store_id=active_store.id,
            import_type=import_type,
            file_bytes=raw_bytes,
            filename=uploaded.name,
        )
        if ok:
            st.session_state["csv_preview_data"] = prev
        else:
            st.error(str(prev))

    prev = st.session_state.get("csv_preview_data")
    if isinstance(prev, dict) and prev.get("import_type") == import_type:
        st.markdown("---")
        render_kpi_row(
            [
                ("File", str(prev["filename"]), f"Type: {import_type}"),
                ("Total Rows Parsed", str(prev["total_rows"]), "Rows scanned"),
                ("Valid Rows Ready", str(prev["valid_count"]), "Safe for commit"),
                ("Rejected Rows", str(prev["rejected_count"]), "Skipped with reason"),
            ]
        )
        if prev.get("missing_columns"):
            st.error(f"Missing required column(s): {', '.join(prev['missing_columns'])}")

        if prev.get("rejected_rows"):
            with st.expander(f"Inspect {len(prev['rejected_rows'])} Rejected Row(s)", expanded=True):
                st.dataframe(
                    pd.DataFrame(
                        [
                            {
                                "Row #": r["row_number"],
                                "Rejection Reason": r["reason"],
                                "Raw Values": str(r["raw"]),
                            }
                            for r in prev["rejected_rows"]
                        ]
                    ),
                    use_container_width=True,
                    hide_index=True,
                )

        if prev.get("valid_rows"):
            st.subheader("Validated Rows Ready to Import")
            st.dataframe(pd.DataFrame(prev["valid_rows"]), use_container_width=True, hide_index=True)
            if st.button(
                f"Confirm & Commit {prev['valid_count']} Valid Row(s)",
                type="primary",
                key="csv_commit_btn",
            ):
                ok_c, res = call_backend(
                    commit_csv_import,
                    db,
                    store_id=active_store.id,
                    user_id=current_user.id,
                    import_type=import_type,
                    valid_rows=prev["valid_rows"],
                )
                if ok_c:
                    st.session_state.pop("csv_preview_data", None)
                    st.success(res["message"])
                    st.rerun()
                else:
                    st.error(str(res))


def render_reports_page(db, current_user: User, active_store: Store) -> None:
    render_page_header(
        "Operational Reports & Exports",
        f"Generate audited database reports formatted in ₹ INR and DD-MM-YYYY for {active_store.name}, with real CSV and PDF downloads.",
        badge=active_store.code,
    )

    _, prod_res = call_backend(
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
    prods = prod_res.items if prod_res and hasattr(prod_res, "items") else []
    categories = sorted({p.category for p in prods if p.category})

    report_options = {
        "Inventory Summary Report": "inventory",
        "Sales Transactions Report": "sales",
        "Purchase Orders Report": "purchases",
        "Low-Stock & Reorder Report": "low_stock",
        "Product Performance Report": "product_performance",
        "Supplier Spend & Lead-Time Report": "supplier",
        "Inventory Valuation Report": "valuation",
    }

    f1, f2, f3, f4 = st.columns([1.6, 1.0, 1.0, 1.0])
    rep_label = f1.selectbox("Report Type", list(report_options.keys()), key="rep_type_sel")
    rep_type = report_options[rep_label]

    cat_sel = f2.selectbox("Category Filter", ["all"] + categories, key="rep_cat_sel")
    prod_opts = [None] + prods
    prod_sel = f3.selectbox(
        "Product Filter",
        prod_opts,
        format_func=lambda p: "All Products" if p is None else f"{p.name} ({p.sku})",
        key="rep_prod_sel",
    )
    use_dates = f4.checkbox("Filter Date Range", value=False, key="rep_use_dates")

    date_from = None
    date_to = None
    if use_dates:
        d1, d2 = st.columns(2)
        dt_from = d1.date_input("From Date", key="rep_dt_from")
        dt_to = d2.date_input("To Date", key="rep_dt_to")
        date_from = dt_from.strftime("%Y-%m-%d")
        date_to = dt_to.strftime("%Y-%m-%d")

    ok, rep = call_backend(
        generate_report_data,
        db,
        store=active_store,
        report_type=rep_type,
        date_from=date_from,
        date_to=date_to,
        product_id=prod_sel.id if prod_sel else None,
        category=None if cat_sel == "all" else cat_sel,
    )
    if not ok or not isinstance(rep, dict):
        st.error(f"Could not generate report: {rep}")
        return

    summary = rep.get("summary", {})
    if summary:
        items_to_show = []
        for k, v in list(summary.items())[:4]:
            label = k.replace("_", " ").title()
            if isinstance(v, (int, float)) and any(tok in k for tok in ("value", "revenue", "cost", "spend", "profit", "amount")):
                val_str = format_inr(v)
            else:
                val_str = str(v)
            items_to_show.append((label, val_str, f"Store: {active_store.code}"))
        render_kpi_row(items_to_show)
        st.markdown("<div style='height:0.6rem'></div>", unsafe_allow_html=True)

    csv_bytes = export_report_csv(rep)
    pdf_bytes = export_report_pdf(rep)
    dl1, dl2, _ = st.columns([1.2, 1.2, 2.0])
    dl1.download_button(
        "Export CSV",
        data=csv_bytes,
        file_name=f"inventra_{rep_type}_{active_store.code}.csv",
        mime="text/csv",
        use_container_width=True,
    )
    dl2.download_button(
        "Export PDF",
        data=pdf_bytes,
        file_name=f"inventra_{rep_type}_{active_store.code}.pdf",
        mime="application/pdf",
        use_container_width=True,
    )

    rows = rep.get("rows", [])
    if rows:
        st.dataframe(pd.DataFrame(rows), use_container_width=True, hide_index=True)
    else:
        st.info("No records matched the selected report filters.")


def render_forecasting_page(
    db, current_user: User, active_store: Store | None, palette_key: str
) -> None:
    render_page_header(
        "XGBoost Demand Forecasting",
        "Predict short-horizon unit demand using the research XGBoost regressor with strict feature-schema validation and honest fallback labelling.",
        badge="Research Module 1",
    )

    ok_st, status_data = call_backend(xgboost_status, _current_user=current_user)
    if not ok_st or not isinstance(status_data, dict):
        st.error(str(status_data))
        return

    _render_mode_banner(status_data["mode"], status_data["status_message"])

    m = XGBOOST_RECORDED_METRICS
    render_kpi_row(
        [
            ("Recorded MAE (Research)", f"{m['mae']:.4f}", "Experimental test benchmark"),
            ("Recorded RMSE (Research)", f"{m['rmse']:.4f}", "Experimental test benchmark"),
            ("Recorded WAPE (Research)", f"{m['wape_pct']:.4f}%", "Weighted Abs. % Error"),
            ("Artifact Status", status_data["mode"], "Separate from live POS DB"),
        ]
    )
    st.caption(m["notes"])

    prods = []
    if active_store is not None:
        _, prod_res = call_backend(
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
        prods = prod_res.items if prod_res and hasattr(prod_res, "items") else []

    tab_run, tab_schema, tab_hist = st.tabs(
        ["Run Demand Forecast", "Upload & Validate Feature CSV", "Forecast Run History"]
    )

    with tab_run:
        with st.form("xgb_run_form"):
            c1, c2, c3 = st.columns([1.6, 1.4, 1.0])
            prod_opts = [None] + prods
            sel_prod = c1.selectbox(
                "Target SKU (Optional)",
                prod_opts,
                format_func=lambda p: "Research Benchmark SKU-R01" if p is None else f"{p.name} ({p.sku})",
            )
            dataset_src = c2.selectbox(
                "Input Data Mode",
                ["Research Dataset Schema (Compatible)", "Operational Store Sales History (Decoupled)"],
            )
            horizon = c3.slider("Forecast Horizon (Days)", min_value=7, max_value=30, value=14)
            run_btn = st.form_submit_button("Generate Demand Forecast", type="primary")

        if run_btn:
            use_research = dataset_src.startswith("Research")
            payload = ForecastRunRequest(
                store_id=active_store.id if active_store else None,
                product_id=sel_prod.id if sel_prod else None,
                product_label="Research Benchmark SKU-R01" if sel_prod is None else None,
                horizon_days=horizon,
                use_research_sample=use_research,
            )
            ok_r, fc = call_backend(run_xgboost_forecast, payload=payload, current_user=current_user, db=db)
            if ok_r:
                st.session_state["last_xgb_forecast"] = fc
            else:
                st.error(str(fc))

        fc = st.session_state.get("last_xgb_forecast")
        if isinstance(fc, dict):
            if fc.get("schema_compatible"):
                st.info(fc["compatibility_message"])
            else:
                st.warning(fc["compatibility_message"])

            summ = fc["summary"]
            render_kpi_row(
                [
                    ("Execution Mode", fc["mode"], f"Run #{fc.get('run_id', '—')}"),
                    ("Mean Daily Demand", f"{summ['mean_predicted_demand']:.2f} units", f"Horizon: {fc['horizon_days']}d"),
                    ("Total Horizon Demand", f"{summ['total_predicted_demand']:.2f} units", fc["product_label"]),
                    ("Peak Daily Demand", f"{summ['peak_predicted_demand']:.2f} units", "Upper envelope plotted"),
                ]
            )

            df_fc = pd.DataFrame(fc["series"])
            pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
            fig = go.Figure()
            fig.add_trace(
                go.Scatter(
                    x=df_fc["date"],
                    y=df_fc["upper_bound"],
                    mode="lines",
                    line=dict(width=0),
                    showlegend=False,
                    hoverinfo="skip",
                )
            )
            fig.add_trace(
                go.Scatter(
                    x=df_fc["date"],
                    y=df_fc["lower_bound"],
                    mode="lines",
                    line=dict(width=0),
                    fill="tonexty",
                    fillcolor="rgba(179, 130, 83, 0.18)",
                    name="± MAE Band",
                )
            )
            fig.add_trace(
                go.Scatter(
                    x=df_fc["date"],
                    y=df_fc["actual_demand"],
                    mode="lines+markers",
                    name="Reference / Actual Demand",
                    line=dict(color=pal["gold"], width=2, dash="dot"),
                )
            )
            fig.add_trace(
                go.Scatter(
                    x=df_fc["date"],
                    y=df_fc["predicted_demand"],
                    mode="lines+markers",
                    name="Predicted Demand",
                    line=dict(color=pal["accent"], width=3),
                )
            )
            st.plotly_chart(
                style_plotly(fig, palette_key, f"Demand Forecast — {fc['product_label']}"),
                use_container_width=True,
            )
            st.dataframe(df_fc, use_container_width=True, hide_index=True)

    with tab_schema:
        st.markdown("##### Expected Research Model Input Schema")
        st.dataframe(pd.DataFrame(status_data["expected_schema"]), use_container_width=True, hide_index=True)

        resp = download_xgboost_sample_csv(_current_user=current_user)
        sample_xgb_csv = resp.body.decode("utf-8") if hasattr(resp, "body") else ""
        st.download_button(
            "Download Sample XGBoost Feature CSV",
            data=sample_xgb_csv,
            file_name="inventra_xgboost_sample_schema.csv",
            mime="text/csv",
        )
        up_xgb = st.file_uploader("Upload CSV to Validate Feature Schema", type=["csv"], key="xgb_schema_up")
        if up_xgb is not None and st.button("Validate Research Feature Schema"):
            val = xgboost_service.validate_csv_bytes(up_xgb.getvalue(), up_xgb.name)
            if val["compatible"]:
                st.success(f"Schema Compatible ({val['row_count']} rows): {val['explanation']}")
            else:
                st.error(val["explanation"])
                if val.get("missing_columns"):
                    st.write("Missing columns:", ", ".join(val["missing_columns"]))
                if val.get("type_errors"):
                    st.write("Type issues:", "; ".join(val["type_errors"]))

    with tab_hist:
        ok_h, hist = call_backend(
            list_forecast_history,
            store_id=active_store.id if active_store else None,
            current_user=current_user,
            db=db,
        )
        if ok_h and isinstance(hist, list) and hist:
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "Run ID": h["id"],
                            "Date": format_datetime_in(h["created_at"]),
                            "Product": h["product_label"],
                            "Horizon": f"{h['horizon_days']}d",
                            "Mode": h["mode_label"],
                            "Compatible": "Yes" if h["schema_compatible"] else "No",
                            "Notes": h["compatibility_message"],
                        }
                        for h in hist
                    ]
                ),
                use_container_width=True,
                hide_index=True,
            )
        else:
            st.info("No forecast runs logged yet.")


def render_dqn_page(
    db, current_user: User, active_store: Store | None, palette_key: str
) -> None:
    render_page_header(
        "DQN Inventory Replenishment Agent",
        "Evaluate the 6-dimensional inventory state across 7 discrete order actions {0, 250, ..., 1500} using the PyTorch DQN architecture.",
        badge="Research Module 2",
    )

    ok_st, status_data = call_backend(dqn_status, _current_user=current_user)
    if not ok_st or not isinstance(status_data, dict):
        st.error(str(status_data))
        return

    _render_mode_banner(status_data["mode"], status_data["status_message"])

    cfg = DQN_RECORDED_CONFIG
    render_kpi_row(
        [
            ("Training Episodes", str(cfg["training_episodes"]), f"Seed {cfg['random_seed']} | Best Ep. {cfg['best_checkpoint_episode']}"),
            ("State / Action Space", f"{cfg['state_dim']}D / {cfg['action_dim']} Actions", "0 to 1,500 step 250"),
            ("Lead Time", f"{cfg['lead_time']} days", f"Safety Stock Target: {cfg['safety_stock']}"),
            ("Execution Mode", status_data["mode"], "Human confirmation required"),
        ]
    )

    prods = []
    if active_store is not None:
        _, prod_res = call_backend(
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
        prods = prod_res.items if prod_res and hasattr(prod_res, "items") else []

    if "dqn_form_defaults" not in st.session_state:
        st.session_state["dqn_form_defaults"] = {
            "product_id": None,
            "available_stock": 220,
            "pending_orders": 0,
            "forecasted_demand": 310.0,
            "demand_std": 45.0,
            "lead_time": 3,
            "safety_stock": 100,
        }

    if prods:
        c_sel, c_btn = st.columns([2.5, 1.2])
        chosen_p = c_sel.selectbox(
            "Optional: Pre-fill 6D State from Store SKU",
            [None] + prods,
            format_func=lambda p: "Custom Simulation State" if p is None else f"{p.name} ({p.sku}) — Stock: {p.current_stock}",
            key="dqn_sku_prefill",
        )
        if chosen_p is not None and c_btn.button("Load SKU State into Form", use_container_width=True):
            ok_ps, ps = call_backend(get_product_dqn_state, product_id=chosen_p.id, current_user=current_user, db=db)
            if ok_ps:
                st.session_state["dqn_form_defaults"] = {
                    "product_id": chosen_p.id,
                    "available_stock": int(ps["available_stock"]),
                    "pending_orders": int(ps["pending_orders"]),
                    "forecasted_demand": 310.0,
                    "demand_std": 45.0,
                    "lead_time": int(ps["lead_time"]),
                    "safety_stock": int(ps["safety_stock"]),
                }
                st.success(f"Loaded live inventory state for {ps['sku']}.")

    d = st.session_state["dqn_form_defaults"]
    tab_eval, tab_curve, tab_hist = st.tabs(
        ["Evaluate Replenishment Action", "200-Episode Training Curve", "DQN Run History"]
    )

    with tab_eval:
        with st.form("dqn_eval_form"):
            r1 = st.columns(3)
            av_stock = r1[0].number_input("1. Available Stock (units)", min_value=0, value=int(d["available_stock"]), step=10)
            pend_ord = r1[1].number_input("2. Pending Orders (units)", min_value=0, value=int(d["pending_orders"]), step=50)
            fc_dem = r1[2].number_input("3. Forecasted Daily Demand", min_value=1.0, value=float(d["forecasted_demand"]), step=10.0)
            r2 = st.columns(3)
            dem_std = r2[0].number_input("4. Demand Std Dev", min_value=0.0, value=float(d["demand_std"]), step=5.0)
            lt_days = r2[1].number_input("5. Lead Time (days)", min_value=1, max_value=30, value=int(d["lead_time"]), step=1)
            saf_stk = r2[2].number_input("6. Safety Stock Target", min_value=0, value=int(d["safety_stock"]), step=10)

            eval_btn = st.form_submit_button("Evaluate All 7 Discrete DQN Actions", type="primary")

        if eval_btn:
            payload = DQNOptimizeRequest(
                store_id=active_store.id if active_store else None,
                product_id=d.get("product_id"),
                available_stock=int(av_stock),
                pending_orders=int(pend_ord),
                forecasted_demand=float(fc_dem),
                demand_std=float(dem_std),
                lead_time=int(lt_days),
                safety_stock=int(saf_stk),
            )
            ok_o, res = call_backend(run_dqn_optimization, payload=payload, current_user=current_user, db=db)
            if ok_o:
                st.session_state["last_dqn_eval"] = res
            else:
                st.error(str(res))

        dqn_res = st.session_state.get("last_dqn_eval")
        if isinstance(dqn_res, dict):
            st.info(dqn_res["notice"])
            render_kpi_row(
                [
                    ("Recommended Action", f"{dqn_res['recommended_action_qty']} units", f"Mode: {dqn_res['mode']}"),
                    ("Est. Episode Cost", format_inr(dqn_res["estimated_total_cost"]), "Holding + Stockout + Ordering"),
                    ("Expected Fulfilment", f"{dqn_res['expected_fulfilment_pct']}%", f"Lead-time demand {dqn_res['state']['lead_time_demand_estimate']}"),
                    ("Inventory Position", f"{dqn_res['state']['inventory_position']} units", "On-hand + Pending"),
                ]
            )

            df_act = pd.DataFrame(dqn_res["action_evaluations"])
            pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
            c1, c2 = st.columns(2)
            with c1:
                fig_cost = go.Figure(
                    data=[
                        go.Bar(
                            x=[f"{qty}u" for qty in df_act["action_qty"]],
                            y=df_act["estimated_total_cost"],
                            marker_color=[
                                pal["accent"] if rec else pal["chart_series"][1]
                                for rec in df_act["is_recommended"]
                            ],
                        )
                    ]
                )
                st.plotly_chart(
                    style_plotly(fig_cost, palette_key, "Estimated Cost Across 7 Actions (Highlighted = Recommended)"),
                    use_container_width=True,
                )
            with c2:
                df_base = pd.DataFrame(dqn_res["baseline_comparison"])
                fig_b = px.bar(
                    df_base,
                    x="policy",
                    y="fulfilment_pct",
                    color_discrete_sequence=[pal["sage"]],
                    labels={"policy": "Policy", "fulfilment_pct": "Fulfilment (%)"},
                )
                st.plotly_chart(
                    style_plotly(fig_b, palette_key, "Policy Fulfilment Comparison (%)"),
                    use_container_width=True,
                )

            st.dataframe(df_act, use_container_width=True, hide_index=True)

    with tab_curve:
        df_tr = pd.DataFrame(status_data["training_curve"])
        pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
        fig_tr = go.Figure()
        fig_tr.add_trace(
            go.Scatter(
                x=df_tr["episode"],
                y=df_tr["episode_cost"],
                mode="lines+markers",
                name="Episode Inventory Cost",
                line=dict(color=pal["accent"], width=3),
            )
        )
        fig_tr.add_vline(x=120, line_dash="dash", line_color=pal["gold"], annotation_text="Best Checkpoint (Ep. 120)")
        st.plotly_chart(
            style_plotly(fig_tr, palette_key, "Recorded 200-Episode DQN Training Convergence"),
            use_container_width=True,
        )
        st.dataframe(df_tr, use_container_width=True, hide_index=True)

    with tab_hist:
        ok_h, hist = call_backend(
            list_dqn_history,
            run_kind="dqn_only",
            current_user=current_user,
            db=db,
        )
        if ok_h and isinstance(hist, list) and hist:
            st.dataframe(
                pd.DataFrame(
                    [
                        {
                            "Run ID": h["id"],
                            "Date": format_datetime_in(h["created_at"]),
                            "Target": h["product_label"],
                            "Mode": h["mode_label"],
                            "Action Qty": h["recommended_action_qty"],
                            "Est. Cost": format_inr(h["estimated_total_cost"]),
                            "Fulfilment": f"{h['expected_fulfilment_pct']}%",
                        }
                        for h in hist
                    ]
                ),
                use_container_width=True,
                hide_index=True,
            )
        else:
            st.info("No standalone DQN optimization runs logged yet.")


def render_integrated_page(
    db, current_user: User, active_store: Store, palette_key: str
) -> None:
    render_page_header(
        "Integrated Optimization Pipeline (XGBoost → DQN)",
        f"End-to-end 9-step forecasting + RL inventory replenishment workflow with explicit shopkeeper review & confirmation for {active_store.name}.",
        badge="Human-in-the-Loop",
    )

    _, prod_res = call_backend(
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
    prods = prod_res.items if prod_res and hasattr(prod_res, "items") else []
    _, sups = call_backend(list_suppliers, store_id=active_store.id, search=None, status_filter=None, current_user=current_user, db=db)
    sup_list = sups if isinstance(sups, list) else []

    if not prods:
        st.info("Add products to your store before running the integrated pipeline.")
        return

    with st.form("int_pipe_form"):
        c1, c2, c3 = st.columns([2, 1, 1.3])
        sel_p = c1.selectbox("Select Store SKU", prods, format_func=lambda p: f"{p.name} ({p.sku}) — Stock {p.current_stock}")
        hor = c2.slider("Forecast Horizon", 7, 30, 14)
        use_res = c3.checkbox("Use Validated Research Scale", value=True)
        run_int = st.form_submit_button("Execute 9-Step Integrated Optimization", type="primary")

    if run_int:
        payload = IntegratedOptimizeRequest(
            store_id=active_store.id,
            product_id=sel_p.id,
            horizon_days=hor,
            use_research_dataset=use_res,
        )
        ok_r, out = call_backend(integrated_run, payload=payload, current_user=current_user, db=db)
        if ok_r:
            st.session_state["last_integrated_run"] = out
        else:
            st.error(str(out))

    out = st.session_state.get("last_integrated_run")
    if isinstance(out, dict) and out["product"]["id"] in {p.id for p in prods}:
        _render_mode_banner(out["mode"], out["research_vs_operational_notice"])

        diag = out["diagnostics"]
        pinfo = out["product"]
        dqn_out = out["dqn"]
        fc_out = out["forecast"]

        render_kpi_row(
            [
                ("Recommended Order", f"{dqn_out['recommended_action_qty']} units", f"Run #{out['optimization_run_id']}"),
                ("Inventory Position", f"{diag['inventory_position']} units", f"On-hand {pinfo['current_stock']} + Pending {pinfo['pending_orders']}"),
                ("Coverage & Risk", f"{diag['coverage_days']} days", f"Stockout Risk: {diag['stockout_risk']}"),
                ("Expected Fulfilment", f"{dqn_out['expected_fulfilment_pct']}%", f"Est. Cost: {format_inr(dqn_out['estimated_total_cost'])}"),
            ]
        )

        st.info(diag["explanation"])

        with st.expander("Inspect 9-Step Pipeline Execution Trace", expanded=False):
            st.dataframe(pd.DataFrame(out["workflow_steps"]), use_container_width=True, hide_index=True)

        pal = PALETTES.get(palette_key, PALETTES["beige-cream"])
        c1, c2 = st.columns(2)
        with c1:
            df_fc = pd.DataFrame(fc_out["series"])
            fig_fc = go.Figure()
            fig_fc.add_trace(go.Scatter(x=df_fc["date"], y=df_fc["actual_demand"], name="Actual/Ref", line=dict(color=pal["gold"], dash="dot")))
            fig_fc.add_trace(go.Scatter(x=df_fc["date"], y=df_fc["predicted_demand"], name="XGBoost Forecast", line=dict(color=pal["accent"], width=3)))
            st.plotly_chart(style_plotly(fig_fc, palette_key, "Step 2: Demand Forecast Trajectory"), use_container_width=True)
        with c2:
            df_act = pd.DataFrame(dqn_out["action_evaluations"])
            fig_act = px.bar(
                df_act,
                x="action_qty",
                y="estimated_total_cost",
                color_discrete_sequence=[pal["terracotta"]],
                labels={"action_qty": "Order Qty Action", "estimated_total_cost": "Est. Cost (₹)"},
            )
            st.plotly_chart(style_plotly(fig_act, palette_key, "Step 5: DQN Action Cost Curve"), use_container_width=True)

        st.subheader("Step 8 & 9: Shopkeeper Review & Explicit Confirmation")
        st.caption("No purchase order is created and no operational stock is changed until you confirm below.")
        with st.form(f"confirm_int_form_{out['optimization_run_id']}"):
            cf1, cf2 = st.columns(2)
            conf_qty = cf1.number_input("Confirmed Order Quantity", min_value=0, value=int(dqn_out["recommended_action_qty"]), step=10)
            sup_opts = [None] + sup_list
            default_idx = 0
            if pinfo.get("supplier_id"):
                for idx, sp in enumerate(sup_opts):
                    if sp is not None and sp.id == pinfo["supplier_id"]:
                        default_idx = idx
                        break
            sel_sup = cf2.selectbox(
                "Supplier for Draft PO",
                sup_opts,
                index=default_idx,
                format_func=lambda s: "Auto-select store primary supplier" if s is None else f"{s.name} ({s.lead_time_days}d lead)",
            )
            create_po = st.checkbox("Create Draft Purchase Order upon confirmation", value=True)
            notes = st.text_input("Confirmation Notes", value="Reviewed via INVENTRA Integrated Pipeline (Streamlit)")
            if st.form_submit_button("Confirm Operational Action", type="primary"):
                ok_conf, conf_res = call_backend(
                    integrated_confirm,
                    payload=IntegratedConfirmRequest(
                        optimization_run_id=int(out["optimization_run_id"]),
                        store_id=active_store.id,
                        product_id=pinfo["id"],
                        order_quantity=int(conf_qty),
                        create_draft_po=create_po,
                        supplier_id=sel_sup.id if sel_sup else None,
                        notes=notes or None,
                    ),
                    current_user=current_user,
                    db=db,
                )
                if ok_conf:
                    st.success(conf_res["message"])
                    st.session_state.pop("last_integrated_run", None)
                else:
                    st.error(str(conf_res))


def render_research_page(current_user: User, palette_key: str) -> None:
    render_page_header(
        "Research Performance Evaluation (37-Day Simulation)",
        "Recorded academic simulation results comparing the trained DQN policy (Ep. 120) against Forecast and No-Replenishment baselines.",
        badge="Recorded Academic Benchmark",
    )

    ok, data = call_backend(research_performance, _current_user=current_user)
    if not ok or not isinstance(data, dict):
        st.error(str(data))
        return

    summ = data["summary"]
    st.info(summ["disclaimer"])

    dqn = summ["dqn"]
    fc = summ["forecast_baseline"]
    nr = summ["no_replenishment_baseline"]

    render_kpi_row(
        [
            ("DQN Total Cost", format_inr(dqn["total_cost"]), f"Forecast: {format_inr(fc['total_cost'])} | No-Rep: {format_inr(nr['total_cost'])}"),
            ("DQN Stockouts", f"{dqn['stockouts']} units", f"Forecast: {fc['stockouts']} | No-Rep: {nr['stockouts']}"),
            ("DQN Demand Fulfilment", f"{dqn['fulfilment_pct']}%", f"Forecast: {fc['fulfilment_pct']}% | No-Rep: {nr['fulfilment_pct']}%"),
            ("37-Day Quantity Stats", f"{dqn['total_ordered']:,} ordered", f"{dqn['quantity_received']:,} received · {dqn['pending_quantity']} pending · Avg Inv {dqn['average_inventory']}"),
        ]
    )

    st.markdown("---")
    df_cards = pd.DataFrame(data["comparison_cards"])
    df_traj = pd.DataFrame(data["trajectories_37_day"])
    pal = PALETTES.get(palette_key, PALETTES["beige-cream"])

    c1, c2 = st.columns(2)
    with c1:
        fig_cost = px.bar(
            df_cards,
            x="policy",
            y="total_cost",
            color="policy",
            color_discrete_sequence=[pal["accent"], pal["gold"], pal["terracotta"]],
            labels={"policy": "Policy", "total_cost": "37-Day Total Cost (₹)"},
        )
        fig_cost.update_layout(showlegend=False)
        st.plotly_chart(style_plotly(fig_cost, palette_key, "Total Inventory Cost Comparison"), use_container_width=True)

    with c2:
        fig_ful = px.bar(
            df_cards,
            x="policy",
            y="fulfilment_pct",
            color="policy",
            color_discrete_sequence=[pal["sage"], pal["gold"], pal["terracotta"]],
            labels={"policy": "Policy", "fulfilment_pct": "Demand Fulfilment (%)"},
        )
        fig_ful.update_layout(showlegend=False)
        st.plotly_chart(style_plotly(fig_ful, palette_key, "Demand Fulfilment Rate (%)"), use_container_width=True)

    c3, c4 = st.columns(2)
    with c3:
        fig_inv = go.Figure()
        fig_inv.add_trace(go.Scatter(x=df_traj["day"], y=df_traj["dqn_inventory"], name="DQN (Ep. 120)", line=dict(color=pal["accent"], width=3)))
        fig_inv.add_trace(go.Scatter(x=df_traj["day"], y=df_traj["forecast_inventory"], name="Forecast Baseline", line=dict(color=pal["gold"], width=2)))
        fig_inv.add_trace(go.Scatter(x=df_traj["day"], y=df_traj["no_replenishment_inventory"], name="No Replenishment", line=dict(color=pal["terracotta"], width=2, dash="dot")))
        st.plotly_chart(style_plotly(fig_inv, palette_key, "37-Day Daily Inventory Trajectory"), use_container_width=True)

    with c4:
        fig_ord = go.Figure()
        fig_ord.add_trace(go.Bar(x=df_traj["day"], y=df_traj["dqn_order_qty"], name="DQN Order Qty", marker_color=pal["accent"]))
        fig_ord.add_trace(go.Bar(x=df_traj["day"], y=df_traj["forecast_order_qty"], name="Forecast Baseline Order", marker_color=pal["gold"]))
        fig_ord.update_layout(barmode="group")
        st.plotly_chart(style_plotly(fig_ord, palette_key, "37-Day Daily Replenishment Orders"), use_container_width=True)

    st.subheader("Policy Benchmark Summary Table")
    st.dataframe(df_cards, use_container_width=True, hide_index=True)


def render_settings_page(db, current_user: User, palette_key: str) -> None:
    render_page_header(
        "Profile, Theme & Security Settings",
        "Customize your earthy INVENTRA matte palette, update personal profile information, or rotate your account password.",
        badge=current_user.role.upper(),
    )

    st.subheader("Earthy Matte-Glass Palette Selection")
    pal_keys = list(PALETTES.keys())
    cur_idx = pal_keys.index(palette_key) if palette_key in pal_keys else 0
    selected_label = st.radio(
        "Active Visual Theme",
        [PALETTES[k]["label"] for k in pal_keys],
        index=cur_idx,
        horizontal=True,
        key="settings_pal_radio",
    )
    new_key = next(k for k in pal_keys if PALETTES[k]["label"] == selected_label)
    if new_key != st.session_state.get("palette"):
        st.session_state["palette"] = new_key
        st.rerun()

    st.markdown("---")
    c1, c2 = st.columns(2)
    with c1:
        st.subheader("Profile Details")
        with st.form("profile_upd_form"):
            st.text_input("Email (Immutable)", value=current_user.email, disabled=True)
            full_name = st.text_input("Full Name", value=current_user.full_name)
            phone = st.text_input("Phone (+91)", value=current_user.phone or "")
            if st.form_submit_button("Save Profile", type="primary"):
                if len(full_name.strip()) < 2:
                    st.error("Full name must be at least 2 characters.")
                else:
                    current_user.full_name = full_name.strip()
                    current_user.phone = phone.strip() or None
                    log_audit(
                        db,
                        user_id=current_user.id,
                        store_id=current_user.active_store_id,
                        action="PROFILE_UPDATED",
                        entity_type="user",
                        entity_id=current_user.id,
                        details=f"Updated profile via Streamlit Settings ({current_user.email}).",
                    )
                    db.commit()
                    st.success("Profile updated.")
                    st.rerun()

    with c2:
        st.subheader("Update Password")
        with st.form("pw_upd_form"):
            cur_pw = st.text_input("Current Password", type="password")
            new_pw = st.text_input("New Password (8+ chars, letter + number)", type="password")
            conf_pw = st.text_input("Confirm New Password", type="password")
            if st.form_submit_button("Update Password", type="primary"):
                if not verify_password(cur_pw, current_user.password_hash):
                    st.error("Current password is incorrect.")
                elif new_pw != conf_pw:
                    st.error("New passwords do not match.")
                elif len(new_pw) < 8 or not any(ch.isalpha() for ch in new_pw) or not any(ch.isdigit() for ch in new_pw):
                    st.error("Password must be at least 8 characters and include a letter and number.")
                else:
                    current_user.password_hash = hash_password(new_pw)
                    log_audit(
                        db,
                        user_id=current_user.id,
                        store_id=current_user.active_store_id,
                        action="PASSWORD_CHANGED",
                        entity_type="user",
                        entity_id=current_user.id,
                        details="User rotated password via Streamlit Settings.",
                    )
                    db.commit()
                    st.success("Password updated successfully.")
