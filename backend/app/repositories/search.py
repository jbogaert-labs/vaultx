"""Zoeken met LIKE."""


def contains(q: str) -> str:
    """Patroon voor "bevat q": % en _ in de zoektekst zijn gewone tekens."""
    return "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
