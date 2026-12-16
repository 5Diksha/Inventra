from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy.orm import Session
from ..auth import (
    create_access_token,
    get_current_user,
    get_current_user_and_jti,
    hash_password,
    verify_password,
)
from ..database import get_db
from ..models import Store, User, UserSession, utcnow
from ..schemas import (
    LoginRequest,
    PasswordChangeRequest,
    RegisterRequest,
    SessionOut,
    TokenResponse,
    UserOut,
    UserUpdateRequest,
)
from ..services.audit import log_audit

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    existing = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if existing:
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    user = User(
        full_name=payload.full_name.strip(),
        email=payload.email.lower().strip(),
        password_hash=hash_password(payload.password),
        role="shopkeeper",
        is_active=True,
        theme_preference="dark",
        phone=payload.phone,
    )
    db.add(user)
    db.flush()

    store_code = (payload.store_code or f"STR-{user.id:03d}").strip().upper()
    store = Store(
        owner_id=user.id,
        name=payload.store_name.strip(),
        code=store_code,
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
        details=f"Registered new shopkeeper '{user.email}' with initial store '{store.name}' ({store.code}).",
    )
    db.commit()
    db.refresh(user)

    token, session = create_access_token(user, db, request)
    return TokenResponse(
        access_token=token,
        expires_at=session.expires_at,
        user=UserOut.model_validate(user),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.lower().strip()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been deactivated by an administrator.")

    token, session = create_access_token(user, db, request)
    log_audit(
        db,
        user_id=user.id,
        store_id=user.active_store_id,
        action="USER_LOGIN",
        entity_type="user_session",
        entity_id=session.id,
        details=f"Successful login by {user.email} ({user.role}).",
    )
    db.commit()
    return TokenResponse(
        access_token=token,
        expires_at=session.expires_at,
        user=UserOut.model_validate(user),
    )


@router.post("/logout")
def logout(
    user_and_jti: tuple[User, str] = Depends(get_current_user_and_jti),
    db: Session = Depends(get_db),
):
    user, jti = user_and_jti
    session = db.query(UserSession).filter(UserSession.jti == jti, UserSession.user_id == user.id).first()
    if session and session.revoked_at is None:
        session.revoked_at = utcnow()
        log_audit(
            db,
            user_id=user.id,
            store_id=user.active_store_id,
            action="USER_LOGOUT",
            entity_type="user_session",
            entity_id=session.id,
            details=f"Logged out current session for {user.email}.",
        )
        db.commit()
    return {"message": "Logged out successfully"}


@router.get("/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return UserOut.model_validate(current_user)


@router.put("/me", response_model=UserOut)
def update_me(
    payload: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.full_name is not None:
        current_user.full_name = payload.full_name.strip()
    if payload.phone is not None:
        current_user.phone = payload.phone.strip() or None
    if payload.theme_preference is not None:
        current_user.theme_preference = payload.theme_preference
    if payload.active_store_id is not None:
        store = db.query(Store).filter(Store.id == payload.active_store_id, Store.owner_id == current_user.id).first()
        if not store:
            raise HTTPException(status_code=403, detail="Cannot activate a store you do not own")
        current_user.active_store_id = store.id

    db.commit()
    db.refresh(current_user)
    return UserOut.model_validate(current_user)


@router.post("/change-password")
def change_password(
    payload: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    current_user.password_hash = hash_password(payload.new_password)
    log_audit(
        db,
        user_id=current_user.id,
        store_id=current_user.active_store_id,
        action="PASSWORD_CHANGED",
        entity_type="user",
        entity_id=current_user.id,
        details=f"Password updated by {current_user.email}.",
    )
    db.commit()
    return {"message": "Password changed successfully"}


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(
    user_and_jti: tuple[User, str] = Depends(get_current_user_and_jti),
    db: Session = Depends(get_db),
):
    user, current_jti = user_and_jti
    sessions = (
        db.query(UserSession)
        .filter(UserSession.user_id == user.id)
        .order_by(UserSession.created_at.desc())
        .limit(20)
        .all()
    )
    return [
        SessionOut(
            id=s.id,
            jti=s.jti,
            user_agent=s.user_agent,
            created_at=s.created_at,
            expires_at=s.expires_at,
            revoked_at=s.revoked_at,
            is_current=s.jti == current_jti,
        )
        for s in sessions
    ]


@router.post("/sessions/revoke-other")
def revoke_other_sessions(
    user_and_jti: tuple[User, str] = Depends(get_current_user_and_jti),
    db: Session = Depends(get_db),
):
    user, current_jti = user_and_jti
    now = utcnow()
    others = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user.id,
            UserSession.jti != current_jti,
            UserSession.revoked_at.is_(None),
        )
        .all()
    )
    for s in others:
        s.revoked_at = now
    db.commit()
    return {"revoked_count": len(others), "message": f"Revoked {len(others)} other session(s)."}
