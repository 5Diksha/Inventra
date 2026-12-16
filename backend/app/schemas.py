from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, EmailStr, Field, field_validator


# --- Auth & User ---
class RegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    email: EmailStr
    password: str = Field(..., min_length=8, max_length=128)
    phone: Optional[str] = Field(None, max_length=30)
    store_name: str = Field(..., min_length=2, max_length=120)
    store_code: Optional[str] = Field(None, max_length=40)
    store_city: Optional[str] = Field(None, max_length=80)
    store_state: Optional[str] = Field(None, max_length=80)
    store_pincode: Optional[str] = Field(None, max_length=12)
    store_gstin: Optional[str] = Field(None, max_length=25)

    @field_validator("password")
    @classmethod
    def validate_password_strength(cls, v: str) -> str:
        if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
            raise ValueError("Password must contain at least one letter and one number")
        return v


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1)


class UserOut(BaseModel):
    id: int
    full_name: str
    email: EmailStr
    role: str
    is_active: bool
    theme_preference: str
    active_store_id: Optional[int] = None
    phone: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: datetime
    user: UserOut


class UserUpdateRequest(BaseModel):
    full_name: Optional[str] = Field(None, min_length=2, max_length=120)
    phone: Optional[str] = Field(None, max_length=30)
    theme_preference: Optional[Literal["dark", "light"]] = None
    active_store_id: Optional[int] = None


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(..., min_length=1)
    new_password: str = Field(..., min_length=8, max_length=128)

    @field_validator("new_password")
    @classmethod
    def validate_new_pw(cls, v: str) -> str:
        if not any(c.isdigit() for c in v) or not any(c.isalpha() for c in v):
            raise ValueError("New password must contain at least one letter and one number")
        return v


class SessionOut(BaseModel):
    id: int
    jti: str
    user_agent: Optional[str]
    created_at: datetime
    expires_at: datetime
    revoked_at: Optional[datetime]
    is_current: bool = False


# --- Stores ---
class StoreCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    code: str = Field(..., min_length=2, max_length=40)
    address: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=80)
    state: Optional[str] = Field(None, max_length=80)
    pincode: Optional[str] = Field(None, max_length=12)
    gstin: Optional[str] = Field(None, max_length=25)
    phone: Optional[str] = Field(None, max_length=30)
    currency: str = Field("INR", min_length=3, max_length=10)
    allow_negative_stock: bool = False


class StoreUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    code: Optional[str] = Field(None, min_length=2, max_length=40)
    address: Optional[str] = Field(None, max_length=255)
    city: Optional[str] = Field(None, max_length=80)
    state: Optional[str] = Field(None, max_length=80)
    pincode: Optional[str] = Field(None, max_length=12)
    gstin: Optional[str] = Field(None, max_length=25)
    phone: Optional[str] = Field(None, max_length=30)
    currency: Optional[str] = Field(None, min_length=3, max_length=10)
    allow_negative_stock: Optional[bool] = None
    is_active: Optional[bool] = None


class StoreOut(BaseModel):
    id: int
    owner_id: int
    name: str
    code: str
    address: Optional[str]
    city: Optional[str]
    state: Optional[str] = None
    pincode: Optional[str] = None
    gstin: Optional[str] = None
    phone: Optional[str]
    currency: str
    allow_negative_stock: bool
    is_active: bool
    created_at: datetime
    product_count: int = 0
    total_stock_units: int = 0

    model_config = {"from_attributes": True}


# --- Suppliers ---
class SupplierCreate(BaseModel):
    store_id: int
    name: str = Field(..., min_length=2, max_length=140)
    contact_person: Optional[str] = Field(None, max_length=120)
    phone: Optional[str] = Field(None, max_length=40)
    email: Optional[EmailStr] = None
    address: Optional[str] = Field(None, max_length=255)
    state: Optional[str] = Field(None, max_length=80)
    pincode: Optional[str] = Field(None, max_length=12)
    gstin: Optional[str] = Field(None, max_length=25)
    lead_time_days: int = Field(3, ge=1, le=90)


class SupplierUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=140)
    contact_person: Optional[str] = Field(None, max_length=120)
    phone: Optional[str] = Field(None, max_length=40)
    email: Optional[EmailStr] = None
    address: Optional[str] = Field(None, max_length=255)
    state: Optional[str] = Field(None, max_length=80)
    pincode: Optional[str] = Field(None, max_length=12)
    gstin: Optional[str] = Field(None, max_length=25)
    lead_time_days: Optional[int] = Field(None, ge=1, le=90)
    is_active: Optional[bool] = None


class SupplierProductMapRequest(BaseModel):
    product_ids: list[int]


class SupplierOut(BaseModel):
    id: int
    store_id: int
    name: str
    contact_person: Optional[str]
    phone: Optional[str]
    email: Optional[str]
    address: Optional[str]
    state: Optional[str] = None
    pincode: Optional[str] = None
    gstin: Optional[str] = None
    lead_time_days: int
    is_active: bool
    created_at: datetime
    product_count: int = 0
    purchase_order_count: int = 0
    total_purchased_amount: float = 0.0

    model_config = {"from_attributes": True}


# --- Products ---
class ProductCreate(BaseModel):
    store_id: int
    supplier_id: Optional[int] = None
    sku: str = Field(..., min_length=2, max_length=64)
    name: str = Field(..., min_length=2, max_length=160)
    category: str = Field(..., min_length=2, max_length=80)
    description: Optional[str] = None
    hsn_code: Optional[str] = Field(None, max_length=16)
    gst_rate_pct: float = Field(5.0, ge=0, le=28)
    unit_price: float = Field(..., ge=0)
    cost_price: float = Field(..., ge=0)
    opening_stock: int = Field(0, ge=0)
    reorder_level: int = Field(20, ge=0)
    safety_stock: int = Field(10, ge=0)


class ProductUpdate(BaseModel):
    supplier_id: Optional[int] = None
    sku: Optional[str] = Field(None, min_length=2, max_length=64)
    name: Optional[str] = Field(None, min_length=2, max_length=160)
    category: Optional[str] = Field(None, min_length=2, max_length=80)
    description: Optional[str] = None
    hsn_code: Optional[str] = Field(None, max_length=16)
    gst_rate_pct: Optional[float] = Field(None, ge=0, le=28)
    unit_price: Optional[float] = Field(None, ge=0)
    cost_price: Optional[float] = Field(None, ge=0)
    reorder_level: Optional[int] = Field(None, ge=0)
    safety_stock: Optional[int] = Field(None, ge=0)
    is_active: Optional[bool] = None


class ProductOut(BaseModel):
    id: int
    store_id: int
    supplier_id: Optional[int]
    supplier_name: Optional[str] = None
    sku: str
    name: str
    category: str
    description: Optional[str]
    hsn_code: Optional[str] = None
    gst_rate_pct: float = 5.0
    unit_price: float
    cost_price: float
    current_stock: int
    reorder_level: int
    safety_stock: int
    stock_status: str = "healthy"
    inventory_value: float = 0.0
    is_active: bool
    created_at: datetime
    updated_at: datetime


class ProductPaginatedOut(BaseModel):
    items: list[ProductOut]
    total: int
    page: int
    page_size: int
    categories: list[str]


# --- Inventory ---
class InventoryAdjustmentRequest(BaseModel):
    store_id: int
    product_id: int
    adjustment_type: Literal["opening_stock", "adjustment_add", "adjustment_reduce"]
    quantity: int = Field(..., gt=0)
    notes: Optional[str] = Field(None, max_length=255)


class InventoryMovementOut(BaseModel):
    id: int
    store_id: int
    product_id: int
    product_name: str
    sku: str
    movement_type: str
    quantity_change: int
    stock_before: int
    stock_after: int
    reference_type: Optional[str]
    reference_id: Optional[int]
    notes: Optional[str]
    created_at: datetime


# --- Purchase Orders ---
class POItemCreate(BaseModel):
    product_id: int
    quantity_ordered: int = Field(..., gt=0)
    unit_cost: Optional[float] = Field(None, ge=0)


class POCreate(BaseModel):
    store_id: int
    supplier_id: int
    status: Literal["Draft", "Pending"] = "Pending"
    notes: Optional[str] = None
    expected_date: Optional[datetime] = None
    items: list[POItemCreate] = Field(..., min_length=1)


class POUpdate(BaseModel):
    supplier_id: Optional[int] = None
    notes: Optional[str] = None
    expected_date: Optional[datetime] = None
    items: Optional[list[POItemCreate]] = Field(None, min_length=1)


class POActionRequest(BaseModel):
    notes: Optional[str] = None


class POReceiveItem(BaseModel):
    item_id: int
    receive_quantity: int = Field(..., gt=0)


class POReceiveRequest(BaseModel):
    items: list[POReceiveItem] = Field(..., min_length=1)
    notes: Optional[str] = None


class POItemOut(BaseModel):
    id: int
    product_id: int
    product_name: str
    sku: str
    quantity_ordered: int
    quantity_received: int
    unit_cost: float
    line_total: float


class PurchaseOrderOut(BaseModel):
    id: int
    store_id: int
    supplier_id: Optional[int]
    supplier_name: Optional[str]
    po_number: str
    status: str
    total_amount: float
    notes: Optional[str]
    expected_date: Optional[datetime]
    created_at: datetime
    updated_at: datetime
    items: list[POItemOut]


# --- Sales & Returns ---
class SaleItemCreate(BaseModel):
    product_id: int
    quantity: int = Field(..., gt=0)
    unit_price: Optional[float] = Field(None, ge=0)


class SaleCreate(BaseModel):
    store_id: int
    customer_name: Optional[str] = Field(None, max_length=120)
    transaction_date: Optional[datetime] = None
    notes: Optional[str] = None
    items: list[SaleItemCreate] = Field(..., min_length=1)


class SaleReturnItem(BaseModel):
    sale_item_id: int
    return_quantity: int = Field(..., gt=0)


class SaleReturnRequest(BaseModel):
    items: list[SaleReturnItem] = Field(..., min_length=1)
    reason: Optional[str] = Field(None, max_length=255)


class SaleItemOut(BaseModel):
    id: int
    product_id: int
    product_name: str
    sku: str
    quantity: int
    returned_quantity: int
    unit_price: float
    line_total: float


class SaleOut(BaseModel):
    id: int
    store_id: int
    invoice_number: str
    customer_name: Optional[str]
    transaction_date: datetime
    status: str
    total_amount: float
    notes: Optional[str]
    created_at: datetime
    items: list[SaleItemOut]


# --- Alerts & Recommendations ---
class AlertOut(BaseModel):
    id: int
    store_id: int
    product_id: int
    product_name: str
    sku: str
    source_type: str
    alert_type: str
    severity: str
    title: str
    message: str
    current_stock_snapshot: int
    current_live_stock: int
    reorder_level_snapshot: int
    suggested_quantity: int
    status: str
    linked_po_id: Optional[int]
    mode_label: Optional[str]
    confirmed_at: Optional[datetime]
    created_at: datetime


class RecommendationConfirmRequest(BaseModel):
    create_purchase_order: bool = True
    override_quantity: Optional[int] = Field(None, gt=0)
    supplier_id: Optional[int] = None
    notes: Optional[str] = None


# --- Admin ---
class ShopkeeperStatusUpdate(BaseModel):
    is_active: Optional[bool] = None
    role: Optional[Literal["admin", "shopkeeper"]] = None


# --- CSV Import ---
class CSVCommitRequest(BaseModel):
    store_id: int
    import_type: Literal["products", "opening_inventory"]
    valid_rows: list[dict[str, Any]]


# --- ML Requests ---
class ForecastRunRequest(BaseModel):
    store_id: Optional[int] = None
    product_id: Optional[int] = None
    product_label: Optional[str] = None
    horizon_days: int = Field(14, ge=7, le=60)
    use_research_sample: bool = True


class DQNOptimizeRequest(BaseModel):
    store_id: Optional[int] = None
    product_id: Optional[int] = None
    available_stock: int = Field(..., ge=0)
    pending_orders: int = Field(0, ge=0)
    forecasted_demand: float = Field(..., ge=0)
    demand_std: float = Field(45.0, ge=0)
    lead_time: int = Field(3, ge=1, le=30)
    safety_stock: int = Field(100, ge=0)


class IntegratedOptimizeRequest(BaseModel):
    store_id: int
    product_id: Optional[int] = None
    horizon_days: int = Field(14, ge=7, le=37)
    use_research_dataset: bool = True


class IntegratedConfirmRequest(BaseModel):
    optimization_run_id: int
    store_id: int
    product_id: int
    order_quantity: int = Field(..., ge=0)
    create_draft_po: bool = True
    supplier_id: Optional[int] = None
    notes: Optional[str] = None
