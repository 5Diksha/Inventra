from __future__ import annotations

import streamlit as st

from app.auth import hash_password, verify_password
from app.models import Store, User
from app.schemas import RegisterRequest
from app.services.audit import log_audit
from streamlit_ui.backend_bridge import call_backend


def _sign_in_user(db, email: str, password: str) -> None:
    user = db.query(User).filter(User.email == email.lower().strip()).first()
    if not user or not verify_password(password, user.password_hash):
        st.error("Invalid email or password.")
        return
    if not user.is_active:
        st.error("Your account has been deactivated by an administrator.")
        return
    log_audit(
        db,
        user_id=user.id,
        store_id=user.active_store_id,
        action="USER_LOGIN",
        entity_type="user",
        entity_id=user.id,
        details=f"Signed in via Streamlit UI ({user.email}, {user.role}).",
    )
    db.commit()
    st.session_state["user_id"] = user.id
    st.session_state["active_store_id"] = user.active_store_id
    st.rerun()


def render_auth_screen(db) -> None:
    st.markdown(
        "<h1 style='text-align:center;margin-top:-1.5rem;margin-bottom:1.1rem;font-weight:800;'>Welcome to Inventra</h1>",
        unsafe_allow_html=True,
    )
    _, center_col, _ = st.columns([0.15, 1.7, 0.15])

    with center_col:
        tab_login, tab_reg = st.tabs(["Sign In", "Create Shopkeeper Account"])

        with tab_login:
            with st.form("login_form"):
                email = st.text_input("Email Address", placeholder="shopkeeper@inventra.ai")
                password = st.text_input("Password", type="password", placeholder="Enter your password")
                submitted = st.form_submit_button("Sign In to INVENTRA", type="primary", use_container_width=True)
                if submitted:
                    _sign_in_user(db, email, password)

            st.markdown("##### Quick-Access Demo Accounts")
            d1, d2, d3 = st.columns(3)
            with d1:
                if st.button("Demo Shopkeeper 1\n(Pune Stores)", use_container_width=True, key="demo_shop1"):
                    _sign_in_user(db, "shopkeeper@inventra.ai", "Shop@2026")
            with d2:
                if st.button("Demo Shopkeeper 2\n(Bengaluru)", use_container_width=True, key="demo_shop2"):
                    _sign_in_user(db, "priya.retail@inventra.ai", "Retail@2026")
            with d3:
                if st.button("Demo Admin\n(Diksha Gole)", use_container_width=True, key="demo_admin"):
                    _sign_in_user(db, "admin@inventra.ai", "Admin@2026")

            st.caption(
                "Shopkeeper 1: `shopkeeper@inventra.ai` / `Shop@2026` · "
                "Shopkeeper 2: `priya.retail@inventra.ai` / `Retail@2026` · "
                "Admin (Diksha Gole): `admin@inventra.ai` / `Admin@2026`"
            )

        with tab_reg:
            st.caption("Your workspace and stores are strictly isolated from all other shopkeepers.")
            with st.form("register_form"):
                c1, c2 = st.columns(2)
                full_name = c1.text_input("Full Name *", placeholder="Rajesh Sharma")
                reg_email = c2.text_input("Email Address *", placeholder="rajesh@sharmastores.in")
                c3, c4 = st.columns(2)
                reg_pw = c3.text_input("Password * (8+ chars, letter + number)", type="password")
                phone = c4.text_input("Phone (+91, optional)", placeholder="+91 98220 51204")

                st.markdown("**Initial Store Setup (₹ INR)**")
                s1, s2 = st.columns([2, 1])
                store_name = s1.text_input("Store Name *", placeholder="Sharma General Stores")
                store_code = s2.text_input("Store Code", placeholder="STR-SGS-01")
                s3, s4, s5 = st.columns(3)
                store_city = s3.text_input("City", placeholder="Pune")
                store_state = s4.text_input("State", placeholder="Maharashtra")
                store_pincode = s5.text_input("PIN Code", placeholder="411030")
                store_gstin = st.text_input("Sample GSTIN (optional, fictional demo format)", placeholder="27AABCS1429B1Z5")

                reg_submit = st.form_submit_button("Create Store & Sign In", type="primary", use_container_width=True)
                if reg_submit:
                    def _do_register():
                        payload = RegisterRequest(
                            full_name=full_name,
                            email=reg_email,
                            password=reg_pw,
                            phone=phone or None,
                            store_name=store_name,
                            store_code=store_code or None,
                            store_city=store_city or None,
                            store_state=store_state or None,
                            store_pincode=store_pincode or None,
                            store_gstin=store_gstin or None,
                        )
                        existing = db.query(User).filter(User.email == payload.email.lower().strip()).first()
                        if existing:
                            raise ValueError("An account with this email already exists.")
                        user = User(
                            full_name=payload.full_name.strip(),
                            email=payload.email.lower().strip(),
                            password_hash=hash_password(payload.password),
                            role="shopkeeper",
                            is_active=True,
                            theme_preference="light",
                            phone=payload.phone,
                        )
                        db.add(user)
                        db.flush()
                        code_val = (payload.store_code or f"STR-{user.id:03d}").strip().upper()
                        store = Store(
                            owner_id=user.id,
                            name=payload.store_name.strip(),
                            code=code_val,
                            city=payload.store_city,
                            state=payload.store_state,
                            pincode=payload.store_pincode,
                            gstin=payload.store_gstin.strip().upper() if payload.store_gstin else None,
                            currency="INR",
                            allow_negative_stock=False,
                        )
                        db.add(store)
                        db.flush()
                        user.active_store_id = store.id
                        log_audit(
                            db,
                            user_id=user.id,
                            store_id=store.id,
                            action="USER_REGISTERED",
                            entity_type="user",
                            entity_id=user.id,
                            details=f"Registered shopkeeper '{user.email}' with store '{store.name}' ({store.code}).",
                        )
                        db.commit()
                        db.refresh(user)
                        return user, store

                    ok, res = call_backend(_do_register)
                    if not ok:
                        st.error(str(res))
                    else:
                        new_user, new_store = res
                        st.session_state["user_id"] = new_user.id
                        st.session_state["active_store_id"] = new_store.id
                        st.success(f"Store '{new_store.name}' created for {new_user.full_name}!")
                        st.rerun()
