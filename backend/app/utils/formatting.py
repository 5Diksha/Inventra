from datetime import datetime


def format_inr(amount: float | int | None, *, include_symbol: bool = True, ascii_fallback: bool = False) -> str:
    """Format numeric currency in Indian Numbering System (lakhs/crores)."""
    val = float(amount or 0.0)
    neg = val < 0
    val = abs(val)
    formatted_num = f"{val:.2f}"
    whole, dec = formatted_num.split(".")

    if len(whole) <= 3:
        grouped = whole
    else:
        last3 = whole[-3:]
        rest = whole[:-3]
        parts = []
        while len(rest) > 2:
            parts.append(rest[-2:])
            rest = rest[:-2]
        if rest:
            parts.append(rest)
        grouped = ",".join(reversed(parts)) + "," + last3

    sign = "-" if neg else ""
    if not include_symbol:
        return f"{sign}{grouped}.{dec}"
    prefix = "INR " if ascii_fallback else "₹"
    return f"{sign}{prefix}{grouped}.{dec}"


def format_date_in(value: datetime | str | None) -> str:
    """Format dates strictly as DD-MM-YYYY."""
    if not value:
        return "—"
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return value
    else:
        dt = value
    return dt.strftime("%d-%m-%Y")


def format_datetime_in(value: datetime | str | None) -> str:
    """Format timestamps strictly as DD-MM-YYYY HH:MM."""
    if not value:
        return "—"
    if isinstance(value, str):
        try:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return value
    else:
        dt = value
    return dt.strftime("%d-%m-%Y %H:%M")
