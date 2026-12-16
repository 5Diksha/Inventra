from sqlalchemy.orm import Session
from ..models import AlertAndRecommendation, InventoryMovement, Product


def compute_stock_status(product: Product) -> str:
    if product.current_stock <= 0:
        return "out_of_stock"
    if product.current_stock <= product.reorder_level:
        return "low_stock"
    return "healthy"


def sync_rule_alerts_for_product(db: Session, product: Product) -> None:
    """
    Keeps rule-based reorder alerts synchronized with product stock.
    Clearly uses source_type='rule_reorder' to separate from ML recommendations.
    Never modifies stock or auto-creates purchase orders.
    """
    open_rule_alerts = (
        db.query(AlertAndRecommendation)
        .filter(
            AlertAndRecommendation.store_id == product.store_id,
            AlertAndRecommendation.product_id == product.id,
            AlertAndRecommendation.source_type == "rule_reorder",
            AlertAndRecommendation.status == "open",
        )
        .all()
    )

    if product.current_stock > product.reorder_level:
        for alert in open_rule_alerts:
            alert.status = "resolved"
        return

    is_out = product.current_stock <= 0
    alert_type = "out_of_stock" if is_out else "low_stock"
    severity = "critical" if is_out else "warning"
    suggested_qty = max((product.reorder_level * 2) - max(product.current_stock, 0), product.safety_stock, 10)
    title = (
        f"Out of Stock: {product.name} ({product.sku})"
        if is_out
        else f"Low Stock Alert: {product.name} ({product.sku})"
    )
    message = (
        f"Rule-based threshold alert: current stock ({product.current_stock}) is "
        f"{'depleted (<= 0)' if is_out else f'at or below reorder level ({product.reorder_level})'}. "
        f"Review and confirm replenishment if needed."
    )

    if open_rule_alerts:
        primary = open_rule_alerts[0]
        primary.alert_type = alert_type
        primary.severity = severity
        primary.title = title
        primary.message = message
        primary.current_stock_snapshot = product.current_stock
        primary.reorder_level_snapshot = product.reorder_level
        primary.suggested_quantity = suggested_qty
    else:
        db.add(
            AlertAndRecommendation(
                store_id=product.store_id,
                product_id=product.id,
                source_type="rule_reorder",
                alert_type=alert_type,
                severity=severity,
                title=title,
                message=message,
                current_stock_snapshot=product.current_stock,
                reorder_level_snapshot=product.reorder_level,
                suggested_quantity=suggested_qty,
                status="open",
                mode_label="RULE_BASED",
            )
        )


def apply_stock_movement(
    db: Session,
    *,
    product: Product,
    movement_type: str,
    quantity_change: int,
    reference_type: str | None = None,
    reference_id: int | None = None,
    notes: str | None = None,
    user_id: int | None = None,
) -> InventoryMovement:
    stock_before = product.current_stock
    stock_after = stock_before + quantity_change
    product.current_stock = stock_after

    movement = InventoryMovement(
        store_id=product.store_id,
        product_id=product.id,
        movement_type=movement_type,
        quantity_change=quantity_change,
        stock_before=stock_before,
        stock_after=stock_after,
        reference_type=reference_type,
        reference_id=reference_id,
        notes=notes,
        created_by=user_id,
    )
    db.add(movement)
    db.flush()
    sync_rule_alerts_for_product(db, product)
    return movement
