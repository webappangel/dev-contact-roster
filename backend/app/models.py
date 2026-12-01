from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base


def utcnow():
    return datetime.now(timezone.utc)


class Contact(Base):
    """One developer who chose to be listed. Only username + Gmail are kept as personal data."""

    __tablename__ = "contacts"
    __table_args__ = (UniqueConstraint("platform", "username_key", name="uq_platform_username"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    username: Mapped[str | None] = mapped_column(String(80))
    username_key: Mapped[str | None] = mapped_column(String(80), index=True)
    gmail: Mapped[str | None] = mapped_column(String(120))
    gmail_key: Mapped[str | None] = mapped_column(String(120), unique=True)
    platform: Mapped[str] = mapped_column(String(32), index=True)
    profile_url: Mapped[str | None] = mapped_column(String(300))
    source: Mapped[str] = mapped_column(String(16))  # signup | import
    consent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    discovery_date: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Run(Base):
    """Search / import history shown on the dashboard."""

    __tablename__ = "runs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    kind: Mapped[str] = mapped_column(String(24))  # signup | import | scheduled | optout
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    added: Mapped[int] = mapped_column(Integer, default=0)
    duplicates: Mapped[int] = mapped_column(Integer, default=0)
    rejected: Mapped[int] = mapped_column(Integer, default=0)
    removed: Mapped[int] = mapped_column(Integer, default=0)
    note: Mapped[str | None] = mapped_column(String(300))
