import json
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, File, HTTPException, Query, Response, UploadFile
from sqlalchemy import func
from sqlalchemy.orm import Session
from ..auth import get_current_user, resolve_user_store, verify_store_access
from ..database import get_db
from ..ml.dqn_service import dqn_service
from ..ml.integrated_service import confirm_integrated_recommendation, run_integrated_optimization
from ..ml.research_constants import (
    DQN_RECORDED_CONFIG,
    EVALUATION_37_DAY_SUMMARY,
    XGBOOST_RECORDED_METRICS,
    build_recorded_37_day_trajectories,
)
from ..ml.xgboost_service import xgboost_service
from ..models import ForecastRun, OptimizationRun, Product, PurchaseOrder, PurchaseOrderItem, Sale, SaleItem, User, utcnow
from ..schemas import (
    DQNOptimizeRequest,
    ForecastRunRequest,
    IntegratedConfirmRequest,
    IntegratedOptimizeRequest,
)
from ..services.audit import log_audit

router = APIRouter(prefix="/api/ml", tags=["Predictive Analytics & RL Optimization"])


@router.get("/xgboost/status")
def xgboost_status(_current_user: User = Depends(get_current_user)):
    xgboost_service.refresh_artifacts()
    return xgboost_service.get_status()


@router.get("/xgboost/sample-csv")
def download_xgboost_sample_csv(_current_user: User = Depends(get_current_user)):
    lines = ["date,sku,demand,lag_1,lag_7,rolling_mean_7,day_of_week,is_weekend,unit_price"]
    base_dt = datetime(2026, 10, 1)
    for i in range(14):
        dt = base_dt + timedelta(days=i)
        dow = dt.weekday()
        is_wknd = 1 if dow >= 5 else 0
        dem = 290 + (i * 5) + (35 if is_wknd else 0)
        lines.append(f"{dt.strftime('%d-%m-%Y')},SKU-RESEARCH-01,{dem},{dem - 6},{dem - 12},{dem - 4:.2f},{dow},{is_wknd},295.00")
    return Response(
        content="\n".join(lines) + "\n",
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="inventra_xgboost_sample_schema.csv"'},
    )


@router.post("/xgboost/validate-schema")
async def validate_xgboost_schema(
    file: UploadFile = File(...),
    _current_user: User = Depends(get_current_user),
):
    raw = await file.read()
    return xgboost_service.validate_csv_bytes(raw, file.filename or "dataset.csv")


@router.post("/xgboost/forecast")
def run_xgboost_forecast(
    payload: ForecastRunRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product = None
    store_id = payload.store_id
    label = payload.product_label or "Research Benchmark SKU-R01"
    op_series = None

    if payload.product_id:
        product = db.query(Product).filter(Product.id == payload.product_id).first()
        if not product:
            raise HTTPException(status_code=404, detail="Product not found")
        verify_store_access(db, product.store_id, current_user, allow_admin_read=True)
        store_id = product.store_id
        label = f"{product.name} ({product.sku})"

        since = utcnow() - timedelta(days=45)
        rows = (
            db.query(
                func.date(Sale.transaction_date).label("dt"),
                func.sum(SaleItem.quantity - SaleItem.returned_quantity).label("qty"),
            )
            .join(SaleItem, SaleItem.sale_id == Sale.id)
            .filter(Sale.store_id == store_id, SaleItem.product_id == product.id, Sale.transaction_date >= since)
            .group_by(func.date(Sale.transaction_date))
            .order_by(func.date(Sale.transaction_date).asc())
            .all()
        )
        op_series = [{"date": str(r.dt), "demand": float(r.qty or 0)} for r in rows]
    elif store_id is not None:
        verify_store_access(db, store_id, current_user, allow_admin_read=True)

    result = xgboost_service.generate_forecast(
        product_label=label,
        horizon_days=payload.horizon_days,
        operational_daily_series=op_series,
        use_research_sample=payload.use_research_sample,
    )

    run = ForecastRun(
        store_id=store_id,
        user_id=current_user.id,
        product_id=product.id if product else None,
        product_label=label,
        horizon_days=payload.horizon_days,
        mode_label=result["mode"],
        schema_compatible=result["schema_compatible"],
        compatibility_message=result["compatibility_message"],
        forecast_payload_json=json.dumps(result["series"]),
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    result["run_id"] = run.id
    result["created_at"] = run.created_at
    return result


@router.get("/xgboost/history")
def list_forecast_history(
    store_id: int | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(ForecastRun)
    if current_user.role != "admin":
        q = q.filter(ForecastRun.user_id == current_user.id)
        if store_id:
            verify_store_access(db, store_id, current_user)
            q = q.filter((ForecastRun.store_id == store_id) | (ForecastRun.store_id.is_(None)))
    runs = q.order_by(ForecastRun.created_at.desc()).limit(25).all()
    return [
        {
            "id": r.id,
            "store_id": r.store_id,
            "product_id": r.product_id,
            "product_label": r.product_label,
            "horizon_days": r.horizon_days,
            "mode_label": r.mode_label,
            "schema_compatible": r.schema_compatible,
            "compatibility_message": r.compatibility_message,
            "series": json.loads(r.forecast_payload_json),
            "created_at": r.created_at,
        }
        for r in runs
    ]


@router.get("/dqn/status")
def dqn_status(_current_user: User = Depends(get_current_user)):
    dqn_service.refresh_artifacts()
    return dqn_service.get_status()


@router.get("/dqn/product-state/{product_id}")
def get_product_dqn_state(
    product_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product = db.query(Product).filter(Product.id == product_id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    verify_store_access(db, product.store_id, current_user, allow_admin_read=True)

    open_items = (
        db.query(PurchaseOrderItem)
        .join(PurchaseOrder, PurchaseOrderItem.purchase_order_id == PurchaseOrder.id)
        .filter(
            PurchaseOrder.store_id == product.store_id,
            PurchaseOrderItem.product_id == product.id,
            PurchaseOrder.status.in_(["Pending", "Approved", "Partially received"]),
        )
        .all()
    )
    pending_orders = sum(max(0, it.quantity_ordered - it.quantity_received) for it in open_items)
    lead_time = product.supplier.lead_time_days if product.supplier else 3
    return {
        "product_id": product.id,
        "sku": product.sku,
        "name": product.name,
        "available_stock": max(0, product.current_stock),
        "pending_orders": pending_orders,
        "lead_time": lead_time,
        "safety_stock": max(10, product.safety_stock),
    }


@router.post("/dqn/optimize")
def run_dqn_optimization(
    payload: DQNOptimizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    product_label = "Custom Inventory State Simulation"
    if payload.store_id is not None:
        verify_store_access(db, payload.store_id, current_user, allow_admin_read=True)
    if payload.product_id:
        p = db.query(Product).filter(Product.id == payload.product_id).first()
        if not p:
            raise HTTPException(status_code=404, detail="Product not found")
        verify_store_access(db, p.store_id, current_user, allow_admin_read=True)
        product_label = f"{p.name} ({p.sku})"

    res = dqn_service.evaluate_state(
        available_stock=payload.available_stock,
        pending_orders=payload.pending_orders,
        forecasted_demand=payload.forecasted_demand,
        demand_std=payload.demand_std,
        lead_time=payload.lead_time,
        safety_stock=payload.safety_stock,
    )

    explanation = (
        f"Evaluated 6-dim inventory state [stock={payload.available_stock}, pending={payload.pending_orders}, "
        f"demand={payload.forecasted_demand:.1f}, std={payload.demand_std:.1f}, lead={payload.lead_time}, safety={payload.safety_stock}]. "
        f"Selected action {res['recommended_action_qty']} units ({res['mode']})."
    )
    run = OptimizationRun(
        store_id=payload.store_id,
        user_id=current_user.id,
        product_id=payload.product_id,
        product_label=product_label,
        run_kind="dqn_only",
        mode_label=res["mode"],
        state_vector_json=json.dumps(res["state_vector"]),
        recommended_action_qty=res["recommended_action_qty"],
        estimated_total_cost=res["estimated_total_cost"],
        expected_fulfilment_pct=res["expected_fulfilment_pct"],
        explanation=explanation,
        confirmed=False,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    res["run_id"] = run.id
    res["created_at"] = run.created_at
    return res


@router.get("/dqn/history")
def list_dqn_history(
    run_kind: str | None = Query(None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    q = db.query(OptimizationRun)
    if current_user.role != "admin":
        q = q.filter(OptimizationRun.user_id == current_user.id)
    if run_kind and run_kind != "all":
        q = q.filter(OptimizationRun.run_kind == run_kind)
    rows = q.order_by(OptimizationRun.created_at.desc()).limit(30).all()
    return [
        {
            "id": r.id,
            "store_id": r.store_id,
            "product_id": r.product_id,
            "product_label": r.product_label,
            "run_kind": r.run_kind,
            "mode_label": r.mode_label,
            "state_vector": json.loads(r.state_vector_json),
            "recommended_action_qty": r.recommended_action_qty,
            "estimated_total_cost": r.estimated_total_cost,
            "expected_fulfilment_pct": r.expected_fulfilment_pct,
            "explanation": r.explanation,
            "confirmed": r.confirmed,
            "linked_po_id": r.linked_po_id,
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.post("/integrated/run")
def integrated_run(
    payload: IntegratedOptimizeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user, allow_admin_read=True)
    if payload.product_id:
        product = db.query(Product).filter(Product.id == payload.product_id, Product.store_id == store.id).first()
    else:
        product = db.query(Product).filter(Product.store_id == store.id).order_by(Product.current_stock.asc()).first()

    if not product:
        raise HTTPException(status_code=404, detail="No products found in selected store to optimize")

    return run_integrated_optimization(
        db,
        store_id=store.id,
        user_id=current_user.id,
        product=product,
        horizon_days=payload.horizon_days,
        use_research_dataset=payload.use_research_dataset,
    )


@router.post("/integrated/confirm")
def integrated_confirm(
    payload: IntegratedConfirmRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    store = verify_store_access(db, payload.store_id, current_user)
    run = db.query(OptimizationRun).filter(OptimizationRun.id == payload.optimization_run_id).first()
    if not run:
        raise HTTPException(status_code=404, detail="Optimization run not found")
    if run.store_id != store.id and current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Unauthorized access to optimization run")
    if run.confirmed:
        raise HTTPException(status_code=400, detail="This optimization recommendation has already been confirmed")

    product = db.query(Product).filter(Product.id == payload.product_id, Product.store_id == store.id).first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found in store")

    return confirm_integrated_recommendation(
        db,
        run=run,
        store_id=store.id,
        user_id=current_user.id,
        product=product,
        order_quantity=payload.order_quantity,
        create_draft_po=payload.create_draft_po,
        supplier_id=payload.supplier_id,
        notes=payload.notes,
    )


@router.get("/research/performance")
def research_performance(_current_user: User = Depends(get_current_user)):
    trajectories = build_recorded_37_day_trajectories()
    return {
        "summary": EVALUATION_37_DAY_SUMMARY,
        "xgboost_metrics": XGBOOST_RECORDED_METRICS,
        "dqn_config": DQN_RECORDED_CONFIG,
        "trajectories_37_day": trajectories,
        "comparison_cards": [
            {
                "policy": "DQN Agent (Ep. 120)",
                "total_cost": EVALUATION_37_DAY_SUMMARY["dqn"]["total_cost"],
                "stockouts": EVALUATION_37_DAY_SUMMARY["dqn"]["stockouts"],
                "fulfilment_pct": EVALUATION_37_DAY_SUMMARY["dqn"]["fulfilment_pct"],
            },
            {
                "policy": "Forecast Baseline",
                "total_cost": EVALUATION_37_DAY_SUMMARY["forecast_baseline"]["total_cost"],
                "stockouts": EVALUATION_37_DAY_SUMMARY["forecast_baseline"]["stockouts"],
                "fulfilment_pct": EVALUATION_37_DAY_SUMMARY["forecast_baseline"]["fulfilment_pct"],
            },
            {
                "policy": "No-Replenishment Baseline",
                "total_cost": EVALUATION_37_DAY_SUMMARY["no_replenishment_baseline"]["total_cost"],
                "stockouts": EVALUATION_37_DAY_SUMMARY["no_replenishment_baseline"]["stockouts"],
                "fulfilment_pct": EVALUATION_37_DAY_SUMMARY["no_replenishment_baseline"]["fulfilment_pct"],
            },
        ],
    }
