import os
import sys
from pathlib import Path

# Ensure isolated test SQLite database
TEST_DB = Path(__file__).resolve().parent / "test_inventra.db"
if TEST_DB.exists():
    TEST_DB.unlink()
os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB.as_posix()}"

BACKEND_ROOT = Path(__file__).resolve().parent.parent
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

import pytest
from fastapi.testclient import TestClient
from app.main import app


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c
    if TEST_DB.exists():
        try:
            TEST_DB.unlink()
        except OSError:
            pass


def _login(client: TestClient, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _headers(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def test_health_and_demo_logins(client: TestClient):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "healthy"

    admin_tok = _login(client, "admin@inventra.ai", "Admin@2026")
    shop_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    priya_tok = _login(client, "priya.retail@inventra.ai", "Retail@2026")
    assert admin_tok and shop_tok and priya_tok


def test_registration_logout_and_session_revocation(client: TestClient):
    reg = client.post(
        "/api/auth/register",
        json={
            "full_name": "Test Owner",
            "email": "testowner@inventra.ai",
            "password": "Password123",
            "store_name": "Sai Kirana Store",
            "store_code": "TOM-01",
            "store_city": "Pune",
            "store_state": "Maharashtra",
            "store_pincode": "411030",
        },
    )
    assert reg.status_code == 201, reg.text
    tok = reg.json()["access_token"]
    my_stores = client.get("/api/stores", headers=_headers(tok)).json()
    assert my_stores[0]["currency"] == "INR"

    me = client.get("/api/auth/me", headers=_headers(tok))
    assert me.status_code == 200
    assert me.json()["role"] == "shopkeeper"

    out = client.post("/api/auth/logout", headers=_headers(tok))
    assert out.status_code == 200

    # Revoked token must fail
    me_after = client.get("/api/auth/me", headers=_headers(tok))
    assert me_after.status_code == 401


def test_rbac_and_store_isolation(client: TestClient):
    admin_tok = _login(client, "admin@inventra.ai", "Admin@2026")
    marcus_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    priya_tok = _login(client, "priya.retail@inventra.ai", "Retail@2026")

    # Shopkeeper blocked from Admin dashboard
    r_forbidden = client.get("/api/admin/dashboard", headers=_headers(marcus_tok))
    assert r_forbidden.status_code == 403

    # Admin accesses dashboard and users list
    r_adm = client.get("/api/admin/dashboard", headers=_headers(admin_tok))
    assert r_adm.status_code == 200
    assert r_adm.json()["kpis"]["total_shopkeepers"] >= 2

    # Get Marcus's flagship store ID and Priya's store ID
    marcus_stores = client.get("/api/stores", headers=_headers(marcus_tok)).json()
    priya_stores = client.get("/api/stores", headers=_headers(priya_tok)).json()
    marcus_store_id = marcus_stores[0]["id"]
    priya_store_id = priya_stores[0]["id"]

    # Priya cannot read or mutate Marcus's store products, sales, or inventory
    assert client.get(f"/api/products?store_id={marcus_store_id}", headers=_headers(priya_tok)).status_code == 403
    assert client.get(f"/api/sales?store_id={marcus_store_id}", headers=_headers(priya_tok)).status_code == 403
    assert client.get(f"/api/inventory/overview?store_id={marcus_store_id}", headers=_headers(priya_tok)).status_code == 403
    assert client.get(f"/api/products?store_id={priya_store_id}", headers=_headers(marcus_tok)).status_code == 403


def test_product_crud_po_receive_and_sales_return_flow(client: TestClient):
    marcus_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    stores = client.get("/api/stores", headers=_headers(marcus_tok)).json()
    store_id = stores[0]["id"]
    suppliers = client.get(f"/api/suppliers?store_id={store_id}", headers=_headers(marcus_tok)).json()
    supplier_id = suppliers[0]["id"]

    # Create product with 10 opening stock
    p_res = client.post(
        "/api/products",
        headers=_headers(marcus_tok),
        json={
            "store_id": store_id,
            "supplier_id": supplier_id,
            "sku": "TST-SKU-900",
            "name": "Test Matcha Latte Kit",
            "category": "Beverages",
            "unit_price": 25.0,
            "cost_price": 12.0,
            "opening_stock": 10,
            "reorder_level": 15,
            "safety_stock": 5,
        },
    )
    assert p_res.status_code == 201, p_res.text
    product = p_res.json()
    pid = product["id"]
    assert product["current_stock"] == 10

    # Duplicate SKU in same store blocked
    dup_res = client.post(
        "/api/products",
        headers=_headers(marcus_tok),
        json={
            "store_id": store_id,
            "sku": "TST-SKU-900",
            "name": "Duplicate SKU",
            "category": "Beverages",
            "unit_price": 10.0,
            "cost_price": 5.0,
        },
    )
    assert dup_res.status_code == 400

    # Create PO for 20 units -> Approve -> Partial Receive 12 -> Final Receive 8 -> Over-receive blocked
    po_res = client.post(
        "/api/purchase-orders",
        headers=_headers(marcus_tok),
        json={
            "store_id": store_id,
            "supplier_id": supplier_id,
            "status": "Pending",
            "items": [{"product_id": pid, "quantity_ordered": 20, "unit_cost": 12.0}],
        },
    )
    assert po_res.status_code == 201, po_res.text
    po = po_res.json()
    po_id = po["id"]
    po_item_id = po["items"][0]["id"]

    assert client.post(f"/api/purchase-orders/{po_id}/approve", headers=_headers(marcus_tok), json={}).status_code == 200

    rec1 = client.post(
        f"/api/purchase-orders/{po_id}/receive",
        headers=_headers(marcus_tok),
        json={"items": [{"item_id": po_item_id, "receive_quantity": 12}]},
    )
    assert rec1.status_code == 200
    assert rec1.json()["status"] == "Partially received"

    rec2 = client.post(
        f"/api/purchase-orders/{po_id}/receive",
        headers=_headers(marcus_tok),
        json={"items": [{"item_id": po_item_id, "receive_quantity": 8}]},
    )
    assert rec2.status_code == 200
    assert rec2.json()["status"] == "Received"

    # Attempt duplicate receive -> blocked
    rec_dup = client.post(
        f"/api/purchase-orders/{po_id}/receive",
        headers=_headers(marcus_tok),
        json={"items": [{"item_id": po_item_id, "receive_quantity": 1}]},
    )
    assert rec_dup.status_code == 400

    # Stock should now be 10 + 20 = 30
    prods = client.get(f"/api/products?store_id={store_id}&search=TST-SKU-900", headers=_headers(marcus_tok)).json()["items"]
    assert prods[0]["current_stock"] == 30

    # Overselling blocked (31 > 30)
    oversale = client.post(
        "/api/sales",
        headers=_headers(marcus_tok),
        json={"store_id": store_id, "items": [{"product_id": pid, "quantity": 31}]},
    )
    assert oversale.status_code == 400

    # Valid sale of 6 units -> stock becomes 24
    sale_res = client.post(
        "/api/sales",
        headers=_headers(marcus_tok),
        json={"store_id": store_id, "customer_name": "Unit Test Buyer", "items": [{"product_id": pid, "quantity": 6}]},
    )
    assert sale_res.status_code == 201, sale_res.text
    sale = sale_res.json()
    sale_id = sale["id"]
    sale_item_id = sale["items"][0]["id"]

    # Partial return of 2 units -> stock becomes 26
    ret_res = client.post(
        f"/api/sales/{sale_id}/return",
        headers=_headers(marcus_tok),
        json={"items": [{"sale_item_id": sale_item_id, "return_quantity": 2}], "reason": "Damaged box"},
    )
    assert ret_res.status_code == 200
    assert ret_res.json()["status"] == "Partially returned"

    prods_after = client.get(f"/api/products?store_id={store_id}&search=TST-SKU-900", headers=_headers(marcus_tok)).json()["items"]
    assert prods_after[0]["current_stock"] == 26


def test_csv_import_and_reports_pdf_export(client: TestClient):
    marcus_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    store_id = client.get("/api/stores", headers=_headers(marcus_tok)).json()[0]["id"]

    # CSV preview with 1 valid row and 1 invalid row (duplicate existing SKU)
    csv_body = (
        "sku,name,category,unit_price,cost_price,reorder_level,safety_stock,opening_stock\n"
        "CSV-OK-001,Imported Cold Brew,Beverages,9.50,4.50,15,8,25\n"
        "SKU-BEV-001,Duplicate Existing,Beverages,12.00,7.00,10,5,10\n"
    ).encode("utf-8")

    prev = client.post(
        "/api/csv-import/preview",
        headers=_headers(marcus_tok),
        data={"store_id": str(store_id), "import_type": "products"},
        files={"file": ("products.csv", csv_body, "text/csv")},
    )
    assert prev.status_code == 200, prev.text
    pdata = prev.json()
    assert pdata["valid_count"] == 1
    assert pdata["rejected_count"] == 1

    commit = client.post(
        "/api/csv-import/commit",
        headers=_headers(marcus_tok),
        json={"store_id": store_id, "import_type": "products", "valid_rows": pdata["valid_rows"]},
    )
    assert commit.status_code == 200
    assert commit.json()["imported_count"] == 1

    # Report JSON, CSV, PDF
    rep_json = client.get(f"/api/reports?report_type=inventory&store_id={store_id}", headers=_headers(marcus_tok))
    assert rep_json.status_code == 200
    assert len(rep_json.json()["rows"]) > 0

    rep_csv = client.get(f"/api/reports/export/csv?report_type=inventory&store_id={store_id}", headers=_headers(marcus_tok))
    assert rep_csv.status_code == 200
    assert "CSV-OK-001" in rep_csv.text

    rep_pdf = client.get(f"/api/reports/export/pdf?report_type=valuation&store_id={store_id}", headers=_headers(marcus_tok))
    assert rep_pdf.status_code == 200
    assert rep_pdf.content.startswith(b"%PDF")


def test_ml_modules_research_metrics_and_integrated_confirm(client: TestClient):
    marcus_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    store_id = client.get("/api/stores", headers=_headers(marcus_tok)).json()[0]["id"]
    products = client.get(f"/api/products?store_id={store_id}", headers=_headers(marcus_tok)).json()["items"]
    pid = products[0]["id"]

    # XGBoost Status & Recorded Research Metrics
    xgb_stat = client.get("/api/ml/xgboost/status", headers=_headers(marcus_tok)).json()
    assert xgb_stat["mode"] == "DEMO_MODE"
    assert xgb_stat["recorded_research_metrics"]["mae"] == 74.1223
    assert xgb_stat["recorded_research_metrics"]["rmse"] == 89.1504
    assert xgb_stat["recorded_research_metrics"]["wape_pct"] == 23.9585

    # Incompatible CSV check
    bad_csv = b"col_a,col_b\n1,2\n"
    val_res = client.post(
        "/api/ml/xgboost/validate-schema",
        headers=_headers(marcus_tok),
        files={"file": ("bad.csv", bad_csv, "text/csv")},
    )
    assert val_res.status_code == 200
    assert val_res.json()["compatible"] is False
    assert len(val_res.json()["missing_columns"]) > 0

    # DQN status & evaluation
    dqn_stat = client.get("/api/ml/dqn/status", headers=_headers(marcus_tok)).json()
    assert dqn_stat["mode"] == "DEMO_MODE"
    assert dqn_stat["config"]["training_episodes"] == 200
    assert dqn_stat["config"]["best_checkpoint_episode"] == 120
    assert dqn_stat["config"]["available_actions"] == [0, 250, 500, 750, 1000, 1250, 1500]

    # Integrated 9-step run -> must NOT create PO automatically
    po_before = len(client.get(f"/api/purchase-orders?store_id={store_id}", headers=_headers(marcus_tok)).json())
    int_run = client.post(
        "/api/ml/integrated/run",
        headers=_headers(marcus_tok),
        json={"store_id": store_id, "product_id": pid, "horizon_days": 14, "use_research_dataset": True},
    )
    assert int_run.status_code == 200, int_run.text
    run_data = int_run.json()
    po_after_run = len(client.get(f"/api/purchase-orders?store_id={store_id}", headers=_headers(marcus_tok)).json())
    assert po_after_run == po_before

    # Explicit confirmation creates Draft PO
    conf = client.post(
        "/api/ml/integrated/confirm",
        headers=_headers(marcus_tok),
        json={
            "optimization_run_id": run_data["optimization_run_id"],
            "store_id": store_id,
            "product_id": pid,
            "order_quantity": max(250, run_data["dqn"]["recommended_action_qty"]),
            "create_draft_po": True,
        },
    )
    assert conf.status_code == 200, conf.text
    assert conf.json()["confirmed"] is True
    assert conf.json()["linked_po_id"] is not None

    # Research 37-day performance verification
    res_perf = client.get("/api/ml/research/performance", headers=_headers(marcus_tok)).json()
    assert res_perf["summary"]["dqn"]["total_cost"] == 27267.85
    assert res_perf["summary"]["dqn"]["stockouts"] == 531
    assert res_perf["summary"]["dqn"]["fulfilment_pct"] == 95.361
    assert res_perf["summary"]["forecast_baseline"]["total_cost"] == 43834.90
    assert res_perf["summary"]["no_replenishment_baseline"]["total_cost"] == 208981.60


def test_audit_additions_search_store_summary_po_edit_supplier_map_and_xgb_sample(client: TestClient):
    marcus_tok = _login(client, "shopkeeper@inventra.ai", "Shop@2026")
    priya_tok = _login(client, "priya.retail@inventra.ai", "Retail@2026")

    marcus_stores = client.get("/api/stores", headers=_headers(marcus_tok)).json()
    assert marcus_stores[0]["currency"] == "INR"
    assert marcus_stores[0]["gstin"] is not None
    store_id = marcus_stores[0]["id"]
    priya_store_id = client.get("/api/stores", headers=_headers(priya_tok)).json()[0]["id"]

    # 1. Global search isolated to owner's store
    srch = client.get(f"/api/analytics/search?q=SKU-BEV&store_id={store_id}", headers=_headers(marcus_tok))
    assert srch.status_code == 200
    assert any(r["kind"] == "Product" for r in srch.json())
    assert client.get(f"/api/analytics/search?q=SKU-BEV&store_id={store_id}", headers=_headers(priya_tok)).status_code == 403

    # 2. Store summary & cross-store protection
    summ = client.get(f"/api/stores/{store_id}/summary", headers=_headers(marcus_tok))
    assert summ.status_code == 200
    assert "total_cost_valuation" in summ.json()["metrics"]
    assert client.get(f"/api/stores/{priya_store_id}/summary", headers=_headers(marcus_tok)).status_code == 403

    # 3. Supplier product-mapping endpoint
    sups = client.get(f"/api/suppliers?store_id={store_id}", headers=_headers(marcus_tok)).json()
    prods = client.get(f"/api/products?store_id={store_id}", headers=_headers(marcus_tok)).json()["items"]
    sup_id = sups[0]["id"]
    map_res = client.put(
        f"/api/suppliers/{sup_id}/products",
        headers=_headers(marcus_tok),
        json={"product_ids": [prods[0]["id"], prods[1]["id"]]},
    )
    assert map_res.status_code == 200
    assert map_res.json()["mapped_count"] == 2

    # 4. Edit Draft PO and verify Approved PO blocks edits
    po_create = client.post(
        "/api/purchase-orders",
        headers=_headers(marcus_tok),
        json={
            "store_id": store_id,
            "supplier_id": sup_id,
            "status": "Draft",
            "items": [{"product_id": prods[0]["id"], "quantity_ordered": 10, "unit_cost": 5.0}],
        },
    )
    assert po_create.status_code == 201
    po_id = po_create.json()["id"]
    po_edit = client.put(
        f"/api/purchase-orders/{po_id}",
        headers=_headers(marcus_tok),
        json={
            "notes": "Updated draft PO note",
            "items": [{"product_id": prods[0]["id"], "quantity_ordered": 25, "unit_cost": 6.0}],
        },
    )
    assert po_edit.status_code == 200
    assert po_edit.json()["total_amount"] == 150.0

    # Approve then verify edit is rejected
    assert client.post(f"/api/purchase-orders/{po_id}/approve", headers=_headers(marcus_tok), json={}).status_code == 200
    assert client.put(
        f"/api/purchase-orders/{po_id}",
        headers=_headers(marcus_tok),
        json={"notes": "Illegal edit after approval"},
    ).status_code == 400

    # 5. Valid XGBoost sample CSV passes schema compatibility check
    sample_csv = client.get("/api/ml/xgboost/sample-csv", headers=_headers(marcus_tok))
    assert sample_csv.status_code == 200
    val_ok = client.post(
        "/api/ml/xgboost/validate-schema",
        headers=_headers(marcus_tok),
        files={"file": ("sample.csv", sample_csv.content, "text/csv")},
    )
    assert val_ok.status_code == 200
    assert val_ok.json()["compatible"] is True

    # 6. DQN product-state prefill endpoint
    ps = client.get(f"/api/ml/dqn/product-state/{prods[0]['id']}", headers=_headers(marcus_tok))
    assert ps.status_code == 200
    assert "available_stock" in ps.json()
    assert "pending_orders" in ps.json()

