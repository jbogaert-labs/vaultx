"""Mislukte pogingen, gedeeld door elke node, zie app.services.login_attempts."""

from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Identity, Index, String, func
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class FailedAttempt(Base):
    """Eén mislukte poging. ``key`` is een SHA-256 (van een adres of een gebruikersnaam): genoeg om te
    tellen, en een wachtwoord dat iemand per ongeluk als naam intikte, staat hier zo niet leesbaar."""

    __tablename__ = "failed_attempts"
    __table_args__ = (Index("ix_failed_attempts_scope_key_at", "scope", "key", "at"),)

    id: Mapped[int] = mapped_column(BigInteger, Identity(), primary_key=True)
    scope: Mapped[str] = mapped_column(String(20))
    key: Mapped[str] = mapped_column(String(64))
    at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp(), index=True
    )
