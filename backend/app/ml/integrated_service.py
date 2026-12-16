import json
from datetime import datetime, timedelta
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..models import (
    AlertAndRecommendation,
    OptimizationRun,
    Product,
    PurchaseOrder,
    PurchaseOrderItem,
    Sale,
    SaleItem,
    Supplier,
    utcnow,
)
from ..services.audit import log_audit
from .dqn_service import dqn_service
from .xgboost_service import xgboost_service


def run_integrated_optimization(
    db: Session,
    *,
    store_id: int,
    user_id: int,
    product: Product,
    horizon_days: int = 14,
    use_research_dataset: bool = True,
) -> dict:
    """
    Executes the 9-step integrated optimization pipeline (Section 17):
    1. Obtain compatible historical demand data (or inspect operational separation).
    2. Generate demand forecasts using XGBoost service.
    3. Pass valid forecast metrics to inventory decision environment.
    4. Read current operational inventory state (stock + pending POs).
    5. Generate replenishment decision via DQN service.
    6. Compute recommended order quantity + retail-scale context.
    7. Explain relevant inventory conditions.
    8. Persist unconfirmed OptimizationRun awaiting shopkeeper review/confirmation.
    """
    # Step 1: Operational sales series for context (kept strictly separate from research training weights)
    thirty_days_ago = utcnow() - timedelta(days=30)
    sale_rows = (
        db.query(
            func.date(Sale.transaction_date).label("dt"),
            func.sum(SaleItem.quantity - SaleItem.returned_quantity).label("qty"),
        )
        .join(SaleItem, SaleItem.sale_id == Sale.id)
        .filter(
            Sale.store_id == store_id,
            SaleItem.product_id == product.id,
            Sale.transaction_date >= thirty_days_ago,
        )
        .group_by(func.date(Sale.transaction_date))
        .order_by(func.date(Sale.transaction_date).asc())
        .all()
    )
    operational_series = [{"date": str(r.dt), "demand": float(r.qty or 0)} for r in sale_rows]

    # Step 2: Demand forecast
    forecast = xgboost_service.generate_forecast(
        product_label=f"{product.name} ({product.sku})",
        horizon_days=horizon_days,
        operational_daily_series=operational_series,
        use_research_sample=use_research_dataset,
    )

    # Step 3: Aggregate forecast signal for decision environment
    daily_preds = [p["predicted_demand"] for p in forecast["series"]]
    mean_daily_demand = float(sum(daily_preds) / max(len(daily_preds), 1))
    variance = sum((x - mean_daily_demand) ** 2 for x in daily_preds) / max(len(daily_preds), 1)
    demand_std = float(variance ** 0.5)

    # Step 4: Read current inventory state & pending PO quantities for this product
    open_po_items = (
        db.query(PurchaseOrderItem)
        .join(PurchaseOrder, PurchaseOrderItem.purchase_order_id == PurchaseOrder.id)
        .filter(
            PurchaseOrder.store_id == store_id,
            PurchaseOrderItem.product_id == product.id,
            PurchaseOrder.status.in_(["Pending", "Approved", "Partially received"]),
        )
        .all()
    )
    pending_units = sum(max(0, it.quantity_ordered - it.quantity_received) for it in open_po_items)
    lead_time = product.supplier.lead_time_days if product.supplier else 3

    # Step 5 & 6: DQN replenishment evaluation
    dqn_result = dqn_service.evaluate_state(
        available_stock=max(0, product.current_stock),
        pending_orders=pending_units,
        forecasted_demand=mean_daily_demand,
        demand_std=max(5.0, demand_std),
        lead_time=lead_time,
        safety_stock=max(product.safety_stock, 100) if use_research_dataset else max(product.safety_stock, 10),
    )

    recommended_qty = dqn_result["recommended_action_qty"]
    combined_mode = (
        "ARTIFACT_MODEL"
        if (forecast["artifacts_loaded"] and dqn_result["artifacts_loaded"])
        else "DEMO_MODE"
    )

    # Step 7: Explain inventory conditions
    inv_pos = product.current_stock + pending_units
    lead_demand = mean_daily_demand * lead_time
    coverage_days = round(inv_pos / mean_daily_demand, 1) if mean_daily_demand > 0 else 999.0
    stockout_risk = "High" if inv_pos < lead_demand + product.safety_stock else ("Moderate" if inv_pos < lead_demand * 1.5 + product.safety_stock else "Low")

    explanation_parts = [
        f"On-hand stock is {product.current_stock} units with {pending_units} pending units across active purchase orders (Inventory Position: {inv_pos}).",
        f"Forecasted daily demand averages {mean_daily_demand:.1f} units/day ({lead_demand:.1f} units over {lead_time}-day supplier lead time).",
        f"Estimated coverage is {coverage_days} days; stockout risk is assessed as {stockout_risk}.",
        f"Action selected from discrete DQN action space [0..1500]: {recommended_qty} units.",
        "Research models are NOT automatically retrained by shopkeeper transactions; operational confirmation is required before creating any purchase order.",
    ]
    explanation = " ".join(explanation_parts)

    # Step 8: Persist unconfirmed run (never auto-creates PO or changes operational stock)
    run = OptimizationRun(
        store_id=store_id,
        user_id=user_id,
        product_id=product.id,
        product_label=f"{product.name} ({product.sku})",
        run_kind="integrated",
        mode_label=combined_mode,
        state_vector_json=json.dumps(dqn_result["state_vector"]),
        recommended_action_qty=recommended_qty,
        estimated_total_cost=dqn_result["estimated_total_cost"],
        expected_fulfilment_pct=dqn_result["expected_fulfilment_pct"],
        explanation=explanation,
        confirmed=False,
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    return {
        "optimization_run_id": run.id,
        "mode": combined_mode,
        "research_vs_operational_notice": (
            "Operational database records and research model datasets remain decoupled unless explicitly validated. "
            "Models are not automatically retrained from shopkeeper transactions."
        ),
        "product": {
            "id": product.id,
            "sku": product.sku,
            "name": product.name,
            "category": product.category,
            "current_stock": product.current_stock,
            "pending_orders": pending_units,
            "reorder_level": product.reorder_level,
            "safety_stock": product.safety_stock,
            "supplier_id": product.supplier_id,
            "supplier_name": product.supplier.name if product.supplier else None,
            "lead_time_days": lead_time,
        },
        "workflow_steps": [
            {"step": 1, "title": "Historical Demand Acquisition", "status": "completed", "detail": f"Dataset mode: {'Research Evaluation Input' if use_research_dataset else 'Operational SKU History'} ({len(operational_series)} active operational days logged)."},
            {"step": 2, "title": "XGBoost Demand Forecast", "status": "completed", "detail": f"Generated {horizon_days}-day forecast ({forecast['mode']}), mean {mean_daily_demand:.1f} units/day."},
            {"step": 3, "title": "Environment Forecast Injection", "status": "completed", "detail": f"Passed mean={mean_daily_demand:.1f}, std={demand_std:.1f} to RL inventory environment."},
            {"step": 4, "title": "Operational Inventory State Read", "status": "completed", "detail": f"Stock={product.current_stock}, Pending={pending_units}, Lead Time={lead_time}d."},
            {"step": 5, "title": "DQN Replenishment Policy", "status": "completed", "detail": f"Evaluated 7 discrete actions in {dqn_result['mode']}."},
            {"step": 6, "title": "Recommended Order Quantity", "status": "completed", "detail": f"Recommended {recommended_qty} units (Est. Fulfilment: {dqn_result['expected_fulfilment_pct']}%)."},
            {"step": 7, "title": "Condition Diagnostics", "status": "completed", "detail": f"Stockout Risk: {stockout_risk} | Coverage: {coverage_days} days."},
            {"step": 8, "title": "Awaiting Shopkeeper Review", "status": "pending_confirmation", "detail": "No stock changed and no PO created until confirmed below."},
            {"step": 9, "title": "Operational Action Logging", "status": "pending_confirmation", "detail": "Confirmed decision will write to Alerts & Audit Log."},
        ],
        "forecast": forecast,
        "dqn": dqn_result,
        "diagnostics": {
            "inventory_position": inv_pos,
            "lead_time_demand": round(lead_demand, 2),
            "coverage_days": coverage_days,
            "stockout_risk": stockout_risk,
            "explanation": explanation,
        },
    }


def confirm_integrated_recommendation(
    db: Session,
    *,
    run: OptimizationRun,
    store_id: int,
    user_id: int,
    product: Product,
    order_quantity: int,
    create_draft_po: bool,
    supplier_id: int | None,
    notes: str | None,
) -> dict:
    linked_po = None
    if create_draft_po and order_quantity > 0:
        chosen_supplier_id = supplier_id or product.supplier_id
        if not chosen_supplier_id:
            first_sup = db.query(Supplier).filter(Supplier.store_id == store_id, Supplier.is_active == True).first()
            chosen_supplier_id = first_sup.id if first_sup else None
        if chosen_supplier_id:
            po_num = f"PO-ML-{datetime.utcnow().strftime('%Y%m%d%H%M%S')}-{run.id}"
            line_total = round(order_quantity * product.cost_price, 2)
            linked_po = PurchaseOrder(
                store_id=store_id,
                supplier_id=chosen_supplier_id,
                po_number=po_num,
                status="Draft",
                total_amount=line_total,
                notes=notes or f"Generated from confirmed ML Integrated Optimization #{run.id} ({run.mode_label})",
                created_by=user_id,
            )
            db.add(linked_po)
            db.flush()
            db.add(
                PurchaseOrderItem(
                    purchase_order_id=linked_po.id,
                    product_id=product.id,
                    quantity_ordered=order_quantity,
                    quantity_received=0,
                    unit_cost=product.cost_price,
                    line_total=line_total,
                )
            )

    alert_rec = AlertAndRecommendation(
        store_id=store_id,
        product_id=product.id,
        source_type="ml_dqn_integrated",
        alert_type="ml_replenishment",
        severity="info",
        title=f"Confirmed ML Replenishment: {product.name} ({product.sku})",
        message=notes or run.explanation,
        current_stock_snapshot=product.current_stock,
        reorder_level_snapshot=product.reorder_level,
        suggested_quantity=order_quantity,
        status="confirmed",
        linked_po_id=linked_po.id if linked_po else None,
        mode_label=run.mode_label,
        confirmed_by=user_id,
        confirmed_at=utcnow(),
    )
    db.add(alert_rec)

    run.confirmed = True
    run.linked_po_id = linked_po.id if linked_po else None

    log_audit(
        db,
        user_id=user_id,
        store_id=store_id,
        action="INTEGRATED_RECOMMENDATION_CONFIRMED",
        entity_type="optimization_run",
        entity_id=run.id,
        details=(
            f"Shopkeeper confirmed ML recommendation for {product.sku} ({order_quantity} units, {run.mode_label}). "
            + (f"Created Draft PO {linked_po.po_number}." if linked_po else "Recorded confirmation without PO creation.")
        ),
    )
    db.commit()

    return {
        "confirmed": True,
        "optimization_run_id": run.id,
        "order_quantity": order_quantity,
        "linked_po_id": linked_po.id if linked_po else None,
        "linked_po_number": linked_po.po_number if linked_po else None,
        "message": (
            f"Recommendation confirmed! Draft Purchase Order {linked_po.po_number} created for review."
            if linked_po
            else "Recommendation confirmation recorded in operational history and audit log."
        ),
    }
