from sqlalchemy.orm import Session
from ..models import AuditLog


def log_audit(
    db: Session,
    *,
    user_id: int | None,
    store_id: int | None,
    action: str,
    entity_type: str,
    entity_id: str | int | None,
    details: str,
) -> AuditLog:
    entry = AuditLog(
        user_id=user_id,
        store_id=store_id,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id) if entity_id is not None else None,
        details=details,
    )
    db.add(entry)
    return entry
