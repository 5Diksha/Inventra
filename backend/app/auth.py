from datetime import datetime, timedelta, timezone
import uuid
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session
from .config import settings
from .database import get_db
from .models import Store, User, UserSession, utcnow

ph = PasswordHasher()
security_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    return ph.hash(password)


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return ph.verify(password_hash, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_access_token(user: User, db: Session, request: Request | None = None) -> tuple[str, UserSession]:
    jti = uuid.uuid4().hex
    now = datetime.now(timezone.utc)
    expires = now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    payload = {
        "sub": str(user.id),
        "role": user.role,
        "jti": jti,
        "iat": int(now.timestamp()),
        "exp": int(expires.timestamp()),
    }
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm=settings.ALGORITHM)
    user_agent = request.headers.get("user-agent", "unknown")[:250] if request else "test-client"
    session = UserSession(
        user_id=user.id,
        jti=jti,
        user_agent=user_agent,
        expires_at=expires.replace(tzinfo=None),
    )
    db.add(session)
    db.commit()
    db.refresh(session)
    return token, session


def get_current_user_and_jti(
    credentials: HTTPAuthorizationCredentials | None = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> tuple[User, str]:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication credentials required")
    token = credentials.credentials
    try:
        payload = jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        user_id = int(payload.get("sub", 0))
        jti = payload.get("jti")
        if not user_id or not jti:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session token")
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired, please log in again")
    except jwt.PyJWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication token")

    session = db.query(UserSession).filter(UserSession.jti == jti, UserSession.user_id == user_id).first()
    if not session or session.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has been revoked")
    if session.expires_at < utcnow():
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session expired")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User account not found")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Account is deactivated. Contact administrator.")
    return user, jti


def get_current_user(user_and_jti: tuple[User, str] = Depends(get_current_user_and_jti)) -> User:
    return user_and_jti[0]


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Administrator privileges required")
    return current_user


def require_shopkeeper_or_admin(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role not in ("shopkeeper", "admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied")
    return current_user


def verify_store_access(db: Session, store_id: int, current_user: User, allow_admin_read: bool = False) -> Store:
    """Enforces strict store-level ownership isolation for shopkeepers."""
    store = db.query(Store).filter(Store.id == store_id).first()
    if not store:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Store not found")
    if current_user.role == "admin":
        if allow_admin_read:
            return store
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admins cannot modify shopkeeper operational records directly")
    if store.owner_id != current_user.id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission to access this store")
    return store


def resolve_user_store(db: Session, current_user: User, store_id: int | None = None, allow_admin_read: bool = False) -> Store:
    if store_id is not None:
        return verify_store_access(db, store_id, current_user, allow_admin_read=allow_admin_read)
    if current_user.role == "admin":
        if allow_admin_read:
            store = db.query(Store).first()
            if not store:
                raise HTTPException(status_code=404, detail="No stores exist on platform")
            return store
        raise HTTPException(status_code=403, detail="Please specify a shopkeeper account context")
    if current_user.active_store_id:
        store = db.query(Store).filter(Store.id == current_user.active_store_id, Store.owner_id == current_user.id).first()
        if store:
            return store
    store = db.query(Store).filter(Store.owner_id == current_user.id).order_by(Store.id.asc()).first()
    if not store:
        raise HTTPException(status_code=404, detail="No store found for your account. Please create a store first.")
    return store
