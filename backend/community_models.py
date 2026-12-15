from datetime import datetime
from typing import Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Index, JSON, LargeBinary, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.config import utc_now
from backend.database import Base


class CommunityEntry(Base):
    __tablename__ = "community_entries"
    __table_args__ = (Index("ix_community_thread", "parent_id", "id"),
                      Index("ix_community_author", "author_id", "created_at"))
    id: Mapped[int] = mapped_column(primary_key=True)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    parent_id: Mapped[Optional[int]] = mapped_column(ForeignKey("community_entries.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(String(800))
    card: Mapped[Optional[dict]] = mapped_column(JSON)
    photo: Mapped[Optional[bytes]] = mapped_column(LargeBinary)
    hidden: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


class CommunityRelation(Base):
    __tablename__ = "community_relations"
    __table_args__ = (Index("ix_community_relations_lookup", "target", "kind"),)
    actor: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    target: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(10))


class CommunityMark(Base):
    __tablename__ = "community_marks"
    __table_args__ = (Index("ix_community_marks_lookup", "entry_id", "kind"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("community_entries.id", ondelete="CASCADE"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(10), primary_key=True)


class CommunityReport(Base):
    __tablename__ = "community_reports"
    __table_args__ = (Index("ix_community_reports_lookup", "resolved", "created_at"),)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    entry_id: Mapped[int] = mapped_column(ForeignKey("community_entries.id", ondelete="CASCADE"), primary_key=True)
    reason: Mapped[str] = mapped_column(String(40))
    resolved: Mapped[bool] = mapped_column(default=False)
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


class CommunityAlert(Base):
    __tablename__ = "community_alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    actor: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(10))
    entry: Mapped[Optional[int]] = mapped_column(ForeignKey("community_entries.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(default=utc_now)


class PushDevice(Base):
    __tablename__ = "push_devices"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    endpoint: Mapped[str] = mapped_column(Text)
    followers: Mapped[bool]
    interactions: Mapped[bool]
    last_sent: Mapped[Optional[datetime]]
