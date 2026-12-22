"""Huisstijl van deze installatie: accentkleur, achtergrond en logo, voor iedereen gelijk."""

import uuid
from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, Integer, LargeBinary, String, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, deferred, mapped_column

from app.models.base import Base, utcnow


class HouseStyle(Base):
    """Hoogstens één rij (id 1). Zonder rij, of met een lege kleur, ziet Vault-X eruit zoals standaard."""

    __tablename__ = "house_style"
    __table_args__ = (CheckConstraint("id = 1", name="single_row"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False, default=1)
    accent: Mapped[str | None] = mapped_column(String(7))
    # Uit = de foto blijft bewaard maar is niet te zien.
    background_on: Mapped[bool] = mapped_column(Boolean, default=True, server_default=text("true"))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class HouseStyleImage(Base):
    """Het logo of de achtergrond. In de database, zodat elke node dezelfde heeft en de back-up ze bevat.
    Een upload komt in stukken binnen (nginx laat standaard 1 MB per verzoek toe) en vervangt de vorige
    afbeelding pas als ze volledig en gecontroleerd is."""

    __tablename__ = "house_style_images"

    kind: Mapped[str] = mapped_column(String(16), primary_key=True)
    media_type: Mapped[str | None] = mapped_column(String(32))
    sha256: Mapped[str | None] = mapped_column(String(64))
    data: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))
    pending: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_by_user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
