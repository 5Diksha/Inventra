import io
from datetime import datetime
from pathlib import Path
from fpdf import FPDF
import pandas as pd
from sqlalchemy.orm import Session
from ..models import Product, PurchaseOrder, PurchaseOrderItem, Sale, SaleItem, Store, Supplier
from ..utils.formatting import format_datetime_in, format_inr
from .inventory_service import compute_stock_status

MONETARY_REPORT_COLUMNS = {
    "Cost Price",
    "Unit Price",
    "Retail Price",
    "Cost Valuation",
    "Retail Valuation",
    "Potential Margin",
    "Total Amount",
    "Gross Revenue",
    "Est. Profit",
    "Total Spend",
}
MONETARY_SUMMARY_KEYS = {
    "total_cost_valuation",
    "total_retail_valuation",
    "potential_gross_margin",
    "total_revenue",
    "total_spend",
    "total_supplier_spend",
}


def generate_report_data(
    db: Session,
    *,
    store: Store,
    report_type: str,
    date_from: str | None = None,
    date_to: str | None = None,
    product_id: int | None = None,
    category: str | None = None,
) -> dict:
    dt_from = datetime.fromisoformat(date_from) if date_from else None
    dt_to = datetime.fromisoformat(date_to + "T23:59:59") if date_to and len(date_to) == 10 else (datetime.fromisoformat(date_to) if date_to else None)

    prod_q = db.query(Product).filter(Product.store_id == store.id)
    if product_id:
        prod_q = prod_q.filter(Product.id == product_id)
    if category:
        prod_q = prod_q.filter(Product.category == category)
    products = prod_q.order_by(Product.name.asc()).all()

    columns: list[str] = []
    rows: list[dict] = []
    summary: dict = {}

    if report_type == "inventory":
        columns = ["SKU", "Product", "Category", "Stock", "Reorder Level", "Safety Stock", "Status", "Cost Price", "Unit Price", "Cost Valuation"]
        total_val = 0.0
        for p in products:
            val = round(p.current_stock * p.cost_price, 2)
            total_val += val
            rows.append({
                "SKU": p.sku,
                "Product": p.name,
                "Category": p.category,
                "Stock": p.current_stock,
                "Reorder Level": p.reorder_level,
                "Safety Stock": p.safety_stock,
                "Status": compute_stock_status(p).replace("_", " ").title(),
                "Cost Price": round(p.cost_price, 2),
                "Unit Price": round(p.unit_price, 2),
                "Cost Valuation": val,
            })
        summary = {"total_skus": len(rows), "total_units": sum(r["Stock"] for r in rows), "total_cost_valuation": round(total_val, 2)}

    elif report_type == "low_stock":
        columns = ["SKU", "Product", "Category", "Current Stock", "Reorder Level", "Deficit", "Status", "Suggested Order"]
        for p in products:
            status = compute_stock_status(p)
            if status in ("low_stock", "out_of_stock"):
                deficit = max(p.reorder_level - p.current_stock, 0)
                rows.append({
                    "SKU": p.sku,
                    "Product": p.name,
                    "Category": p.category,
                    "Current Stock": p.current_stock,
                    "Reorder Level": p.reorder_level,
                    "Deficit": deficit,
                    "Status": status.replace("_", " ").title(),
                    "Suggested Order": max(p.reorder_level * 2 - max(p.current_stock, 0), p.safety_stock, 10),
                })
        summary = {
            "flagged_products": len(rows),
            "out_of_stock": sum(1 for r in rows if r["Current Stock"] <= 0),
            "low_stock": sum(1 for r in rows if r["Current Stock"] > 0),
        }

    elif report_type == "valuation":
        columns = ["SKU", "Product", "Category", "Stock", "Cost Price", "Retail Price", "Cost Valuation", "Retail Valuation", "Potential Margin"]
        tot_cost = 0.0
        tot_retail = 0.0
        for p in products:
            cv = round(p.current_stock * p.cost_price, 2)
            rv = round(p.current_stock * p.unit_price, 2)
            tot_cost += cv
            tot_retail += rv
            rows.append({
                "SKU": p.sku,
                "Product": p.name,
                "Category": p.category,
                "Stock": p.current_stock,
                "Cost Price": round(p.cost_price, 2),
                "Retail Price": round(p.unit_price, 2),
                "Cost Valuation": cv,
                "Retail Valuation": rv,
                "Potential Margin": round(rv - cv, 2),
            })
        summary = {
            "total_cost_valuation": round(tot_cost, 2),
            "total_retail_valuation": round(tot_retail, 2),
            "potential_gross_margin": round(tot_retail - tot_cost, 2),
        }

    elif report_type == "sales":
        columns = ["Invoice #", "Date", "Customer", "Status", "Items Count", "Net Units", "Total Amount"]
        sq = db.query(Sale).filter(Sale.store_id == store.id)
        if dt_from:
            sq = sq.filter(Sale.transaction_date >= dt_from)
        if dt_to:
            sq = sq.filter(Sale.transaction_date <= dt_to)
        sales = sq.order_by(Sale.transaction_date.desc()).all()
        prod_ids = {p.id for p in products} if (product_id or category) else None
        for s in sales:
            items = [it for it in s.items if (not prod_ids or it.product_id in prod_ids)]
            if prod_ids is not None and not items:
                continue
            net_units = sum(it.quantity - it.returned_quantity for it in items)
            amt = sum((it.quantity - it.returned_quantity) * it.unit_price for it in items)
            rows.append({
                "Invoice #": s.invoice_number,
                "Date": format_datetime_in(s.transaction_date),
                "Customer": s.customer_name or "Walk-in Grahak",
                "Status": s.status,
                "Items Count": len(items),
                "Net Units": net_units,
                "Total Amount": round(amt, 2),
            })
        summary = {
            "total_transactions": len(rows),
            "total_units_sold": sum(r["Net Units"] for r in rows),
            "total_revenue": round(sum(r["Total Amount"] for r in rows), 2),
        }

    elif report_type == "purchases":
        columns = ["PO #", "Created Date", "Supplier", "Status", "Ordered Qty", "Received Qty", "Total Amount"]
        pq = db.query(PurchaseOrder).filter(PurchaseOrder.store_id == store.id)
        if dt_from:
            pq = pq.filter(PurchaseOrder.created_at >= dt_from)
        if dt_to:
            pq = pq.filter(PurchaseOrder.created_at <= dt_to)
        orders = pq.order_by(PurchaseOrder.created_at.desc()).all()
        prod_ids = {p.id for p in products} if (product_id or category) else None
        for po in orders:
            items = [it for it in po.items if (not prod_ids or it.product_id in prod_ids)]
            if prod_ids is not None and not items:
                continue
            rows.append({
                "PO #": po.po_number,
                "Created Date": format_datetime_in(po.created_at),
                "Supplier": po.supplier.name if po.supplier else "N/A",
                "Status": po.status,
                "Ordered Qty": sum(it.quantity_ordered for it in items),
                "Received Qty": sum(it.quantity_received for it in items),
                "Total Amount": round(sum(it.line_total for it in items), 2),
            })
        summary = {
            "total_purchase_orders": len(rows),
            "total_ordered_units": sum(r["Ordered Qty"] for r in rows),
            "total_spend": round(sum(r["Total Amount"] for r in rows), 2),
        }

    elif report_type == "product_performance":
        columns = ["SKU", "Product", "Category", "Current Stock", "Units Sold", "Returned Units", "Net Units", "Gross Revenue", "Est. Profit"]
        sq = db.query(SaleItem).join(Sale, SaleItem.sale_id == Sale.id).filter(Sale.store_id == store.id)
        if dt_from:
            sq = sq.filter(Sale.transaction_date >= dt_from)
        if dt_to:
            sq = sq.filter(Sale.transaction_date <= dt_to)
        sale_items = sq.all()
        agg: dict[int, dict] = {}
        for it in sale_items:
            d = agg.setdefault(it.product_id, {"sold": 0, "ret": 0, "rev": 0.0})
            d["sold"] += it.quantity
            d["ret"] += it.returned_quantity
            d["rev"] += (it.quantity - it.returned_quantity) * it.unit_price
        for p in products:
            d = agg.get(p.id, {"sold": 0, "ret": 0, "rev": 0.0})
            net = d["sold"] - d["ret"]
            profit = d["rev"] - (net * p.cost_price)
            rows.append({
                "SKU": p.sku,
                "Product": p.name,
                "Category": p.category,
                "Current Stock": p.current_stock,
                "Units Sold": d["sold"],
                "Returned Units": d["ret"],
                "Net Units": net,
                "Gross Revenue": round(d["rev"], 2),
                "Est. Profit": round(profit, 2),
            })
        rows.sort(key=lambda r: r["Gross Revenue"], reverse=True)
        summary = {
            "products_evaluated": len(rows),
            "total_net_units": sum(r["Net Units"] for r in rows),
            "total_revenue": round(sum(r["Gross Revenue"] for r in rows), 2),
        }

    elif report_type == "supplier":
        columns = ["Supplier", "Contact Person", "Email", "Lead Time (Days)", "Linked Products", "Purchase Orders", "Total Spend"]
        suppliers = db.query(Supplier).filter(Supplier.store_id == store.id).order_by(Supplier.name.asc()).all()
        for sup in suppliers:
            pos = [po for po in sup.purchase_orders if (not dt_from or po.created_at >= dt_from) and (not dt_to or po.created_at <= dt_to)]
            spend = round(sum(po.total_amount for po in pos if po.status not in ("Rejected", "Cancelled")), 2)
            rows.append({
                "Supplier": sup.name,
                "Contact Person": sup.contact_person or "-",
                "Email": sup.email or "-",
                "Lead Time (Days)": sup.lead_time_days,
                "Linked Products": len(sup.products),
                "Purchase Orders": len(pos),
                "Total Spend": spend,
            })
        summary = {
            "total_suppliers": len(rows),
            "total_po_count": sum(r["Purchase Orders"] for r in rows),
            "total_supplier_spend": round(sum(r["Total Spend"] for r in rows), 2),
        }
    else:
        raise ValueError(f"Unknown report_type: {report_type}")

    return {
        "report_type": report_type,
        "store_name": store.name,
        "store_code": store.code,
        "currency": "INR",
        "generated_at": datetime.utcnow().isoformat(),
        "columns": columns,
        "rows": rows,
        "summary": summary,
    }


def export_report_csv(report: dict) -> bytes:
    csv_rows = []
    for r in report["rows"]:
        formatted_row = {}
        for col in report["columns"]:
            val = r.get(col, "")
            if col in MONETARY_REPORT_COLUMNS and isinstance(val, (int, float)):
                formatted_row[col] = format_inr(val)
            else:
                formatted_row[col] = val
        csv_rows.append(formatted_row)
    df = pd.DataFrame(csv_rows, columns=report["columns"])
    buf = io.StringIO()
    df.to_csv(buf, index=False)
    return buf.getvalue().encode("utf-8-sig")


def _configure_pdf_fonts(pdf: FPDF) -> tuple[str, bool]:
    """Load Unicode font supporting INR symbol when available on host OS."""
    reg_candidates = [Path("C:/Windows/Fonts/segoeui.ttf"), Path("C:/Windows/Fonts/arial.ttf")]
    bold_candidates = [Path("C:/Windows/Fonts/segoeuib.ttf"), Path("C:/Windows/Fonts/arialbd.ttf")]
    reg = next((p for p in reg_candidates if p.exists()), None)
    bold = next((p for p in bold_candidates if p.exists()), None)
    if reg:
        try:
            pdf.add_font("InventraUnicode", "", str(reg))
            if bold:
                pdf.add_font("InventraUnicode", "B", str(bold))
            else:
                pdf.add_font("InventraUnicode", "B", str(reg))
            return "InventraUnicode", False
        except Exception:
            pass
    return "Helvetica", True


def export_report_pdf(report: dict) -> bytes:
    pdf = FPDF(orientation="L", unit="mm", format="A4")
    pdf.set_auto_page_break(auto=True, margin=14)
    pdf.add_page()
    font_name, ascii_fallback = _configure_pdf_fonts(pdf)

    # Header bar
    pdf.set_fill_color(19, 27, 58)
    pdf.rect(0, 0, 297, 26, style="F")
    pdf.set_text_color(255, 255, 255)
    pdf.set_font(font_name, "B", 15)
    pdf.set_xy(10, 6)
    pdf.cell(0, 8, f"INVENTRA - {report['report_type'].replace('_', ' ').title()} Report", new_x="LMARGIN", new_y="NEXT")
    pdf.set_font(font_name, "", 9)
    pdf.set_xy(10, 15)
    generated_label = format_datetime_in(report["generated_at"])
    pdf.cell(
        0,
        6,
        f"Store: {report['store_name']} ({report['store_code']})  |  Currency: INR  |  Generated: {generated_label}",
    )

    pdf.set_xy(10, 31)
    pdf.set_text_color(30, 41, 59)
    pdf.set_font(font_name, "B", 10)
    summary_parts = []
    for k, v in report["summary"].items():
        if k in MONETARY_SUMMARY_KEYS and isinstance(v, (int, float)):
            val_str = format_inr(v, ascii_fallback=ascii_fallback)
        else:
            val_str = str(v)
        summary_parts.append(f"{k.replace('_', ' ').title()}: {val_str}")
    pdf.multi_cell(0, 6, "Summary: " + "   |   ".join(summary_parts))
    pdf.ln(3)

    cols = report["columns"]
    rows = report["rows"]
    if not cols:
        pdf.set_font(font_name, "", 10)
        pdf.cell(0, 8, "No columns configured.")
        return bytes(pdf.output())

    usable_w = 277.0
    weights = []
    for col in cols:
        sample_lens = [len(str(col))]
        for r in rows[:50]:
            v = r.get(col, "")
            if col in MONETARY_REPORT_COLUMNS and isinstance(v, (int, float)):
                v = format_inr(v, ascii_fallback=ascii_fallback)
            sample_lens.append(len(str(v)))
        weights.append(min(max(max(sample_lens), 9), 34))
    total_w = float(sum(weights)) or 1.0
    col_widths = [usable_w * (w / total_w) for w in weights]

    # Table Header
    pdf.set_fill_color(124, 58, 237)
    pdf.set_text_color(255, 255, 255)
    pdf.set_font(font_name, "B", 8)
    for col, cw in zip(cols, col_widths):
        max_chars = max(8, int(cw / 2.1))
        pdf.cell(cw, 8, str(col)[:max_chars], border=1, align="L", fill=True)
    pdf.ln()

    # Table Rows
    pdf.set_font(font_name, "", 8)
    for idx, row in enumerate(rows[:250]):
        if idx % 2 == 0:
            pdf.set_fill_color(245, 247, 252)
        else:
            pdf.set_fill_color(255, 255, 255)
        pdf.set_text_color(25, 33, 52)
        for col, cw in zip(cols, col_widths):
            max_chars = max(8, int(cw / 2.0))
            raw_v = row.get(col, "")
            if col in MONETARY_REPORT_COLUMNS and isinstance(raw_v, (int, float)):
                val = format_inr(raw_v, ascii_fallback=ascii_fallback)
            else:
                val = str(raw_v)
            val = val[:max_chars]
            if ascii_fallback:
                val = val.encode("latin-1", "replace").decode("latin-1")
            pdf.cell(cw, 7, val, border=1, align="L", fill=True)
        pdf.ln()

    if not rows:
        pdf.cell(usable_w, 10, "No matching database records found for selected filters.", border=1, align="C")

    return bytes(pdf.output())
