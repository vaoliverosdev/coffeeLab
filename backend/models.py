from datetime import date, datetime
from typing import Any, List, Optional

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.config import utc_now
from backend.database import Base


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    session_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    bio: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    avatar_url: Mapped[Optional[str]] = mapped_column(String(510), nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    email_verified: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    email_verification_token_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    email_verification_expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime, nullable=True
    )
    password_reset_token_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    password_reset_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    google_sub: Mapped[Optional[str]] = mapped_column(
        String(255), unique=True, index=True, nullable=True
    )
    password_login_enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    coffees: Mapped[List["Coffee"]] = relationship(
        "Coffee", back_populates="user", cascade="all, delete-orphan"
    )
    recipes: Mapped[List["Recipe"]] = relationship(
        "Recipe", back_populates="user", cascade="all, delete-orphan"
    )

    @property
    def google_connected(self) -> bool:
        return bool(self.google_sub)


class Coffee(Base):
    __tablename__ = "cafes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    roastery: Mapped[str] = mapped_column(String(255), nullable=False)
    origin: Mapped[str] = mapped_column(String(255), nullable=False)
    region: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    variety: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    process: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    altitude: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    roast_level: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    roast_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True)
    sensory_notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    sca_score: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    photo_url: Mapped[Optional[str]] = mapped_column(String(510), nullable=True)
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False)

    user: Mapped["User"] = relationship("User", back_populates="coffees")
    stock: Mapped[Optional["Stock"]] = relationship(
        "Stock", back_populates="coffee", cascade="all, delete-orphan", uselist=False
    )
    recipes: Mapped[List["Recipe"]] = relationship("Recipe", back_populates="coffee")


class Stock(Base):
    __tablename__ = "stock"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    coffee_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("cafes.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    current_quantity: Mapped[float] = mapped_column(Float, default=0.0)
    min_quantity: Mapped[float] = mapped_column(Float, default=50.0)
    is_opened: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now, onupdate=utc_now)

    coffee: Mapped["Coffee"] = relationship("Coffee", back_populates="stock")
    movements: Mapped[List["StockMovement"]] = relationship(
        "StockMovement", back_populates="stock", cascade="all, delete-orphan"
    )


class StockAudit(Base):
    __tablename__ = "stock_audits"
    __table_args__ = (UniqueConstraint("user_id", "purchase_key", name="uq_purchase_key"),)

    movement_id: Mapped[int] = mapped_column(
        ForeignKey("stock_movements.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    purchase_key: Mapped[Optional[str]] = mapped_column(String(36))
    extraction_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("extractions.id", ondelete="SET NULL")
    )
    before_g: Mapped[float] = mapped_column(Float)
    after_g: Mapped[float] = mapped_column(Float)
    opened: Mapped[bool] = mapped_column(Boolean)


class StockMovement(Base):
    __tablename__ = "stock_movements"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    stock_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("stock.id", ondelete="CASCADE"), nullable=False
    )
    quantity_changed: Mapped[float] = mapped_column(Float, nullable=False)
    action_type: Mapped[str] = mapped_column(String(50), nullable=False)
    notes: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

    stock: Mapped["Stock"] = relationship("Stock", back_populates="movements")


class Recipe(Base):
    __tablename__ = "recipes"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    coffee_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("cafes.id", ondelete="SET NULL"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    method: Mapped[str] = mapped_column(String(100), nullable=False)  # V60, Aeropress, Chemex, etc
    coffee_weight: Mapped[float] = mapped_column(Float, nullable=False)  # g
    water_weight: Mapped[float] = mapped_column(Float, nullable=False)  # g
    grind_size: Mapped[Optional[str]] = mapped_column(
        String(100), nullable=True
    )  # Fina, Média, 24 cliques
    water_temp: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)  # °C
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    steps: Mapped[Optional[Any]] = mapped_column(
        JSON, default=list
    )  # Lista de instruções estruturadas
    is_favorite: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

    user: Mapped["User"] = relationship("User", back_populates="recipes")
    coffee: Mapped[Optional["Coffee"]] = relationship("Coffee", back_populates="recipes")


class Extraction(Base):
    __tablename__ = "extractions"
    __table_args__ = (Index("ix_extractions_user_date_id", "user_id", "extraction_date", "id"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    recipe_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("recipes.id", ondelete="SET NULL"), nullable=True
    )
    coffee_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("cafes.id", ondelete="SET NULL"), nullable=True
    )
    total_time: Mapped[int] = mapped_column(Integer, nullable=False)  # em segundos
    extraction_date: Mapped[datetime] = mapped_column(DateTime, default=utc_now)
    rating: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    notes: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Adicione estes relacionamentos para permitir carregar o nome do café e receita:
    coffee: Mapped[Optional["Coffee"]] = relationship("Coffee")
    recipe: Mapped[Optional["Recipe"]] = relationship("Recipe")


    snapshot: Mapped[Optional["BrewSnapshot"]] = relationship(
        uselist=False, cascade="all, delete-orphan"
    )


class BrewSnapshot(Base):
    __tablename__ = "brew_snapshots"

    extraction_id: Mapped[int] = mapped_column(
        ForeignKey("extractions.id", ondelete="CASCADE"), primary_key=True
    )
    recipe_data: Mapped[Optional[dict]] = mapped_column(JSON)
    recipe_name: Mapped[Optional[str]] = mapped_column(String(120))
    method: Mapped[Optional[str]] = mapped_column(String(100))
    dose: Mapped[Optional[float]] = mapped_column(Float)
    planned_water: Mapped[Optional[float]] = mapped_column(Float)
    actual_water: Mapped[Optional[float]] = mapped_column(Float)


class BrewFavorite(Base):
    __tablename__ = "brew_favorites"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    extraction_id: Mapped[int] = mapped_column(
        ForeignKey("extractions.id", ondelete="CASCADE"), primary_key=True
    )


class BrewComparison(Base):
    __tablename__ = "brew_comparisons"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    first_id: Mapped[int] = mapped_column(
        ForeignKey("extractions.id", ondelete="CASCADE"), primary_key=True
    )
    second_id: Mapped[int] = mapped_column(
        ForeignKey("extractions.id", ondelete="CASCADE"), primary_key=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)


class ExtractionReceipt(Base):
    __tablename__ = "extraction_receipts"

    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    operation_id: Mapped[str] = mapped_column(String(36), primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    extraction_id: Mapped[int] = mapped_column(ForeignKey("extractions.id", ondelete="CASCADE"))
    deducted: Mapped[float] = mapped_column(Float)


class SensoryLog(Base):
    __tablename__ = "sensory_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    coffee_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("cafes.id", ondelete="SET NULL"), nullable=True
    )
    extraction_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("extractions.id", ondelete="SET NULL"), nullable=True
    )

    aroma_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 a 10
    acidity_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 a 10
    body_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 a 10
    sweetness_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 a 10
    aftertaste_score: Mapped[int] = mapped_column(Integer, default=5)  # 1 a 10

    perceived_notes: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True
    )  # Ex: "Frutas vermelhas, Caramelo"
    unperceived_notes: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True
    )  # Notas da embalagem não sentidas
    comments: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utc_now)

    coffee: Mapped[Optional["Coffee"]] = relationship("Coffee")
    extraction: Mapped[Optional["Extraction"]] = relationship("Extraction")


class Beverage(Base):
    __tablename__ = "beverages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    name: Mapped[str] = mapped_column(String(255), index=True, nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    is_cold: Mapped[bool] = mapped_column(Boolean, default=False)
    ingredients: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    espresso_shots: Mapped[int] = mapped_column(Integer, default=1)
    total_volume_ml: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)


class StoredImage(Base):
    __tablename__ = "stored_images"
    __table_args__ = (
        CheckConstraint("(avatar_id IS NULL) <> (coffee_id IS NULL)", name="one_image_target"),
    )

    key: Mapped[str] = mapped_column(String(32), primary_key=True)
    avatar_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True
    )
    coffee_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("cafes.id", ondelete="CASCADE"), unique=True
    )
    content: Mapped[bytes] = mapped_column(LargeBinary)


class BaristaProfile(Base):
    __tablename__ = "barista_profiles"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    handle: Mapped[str] = mapped_column(String(24), unique=True)
    bio: Mapped[str] = mapped_column(String(240))
    methods: Mapped[str] = mapped_column(String(120))
    visible: Mapped[bool] = mapped_column(Boolean, default=False)
    cover: Mapped[Optional[bytes]] = mapped_column(LargeBinary)


class RecipeLink(Base):
    __tablename__ = "recipe_links"
    recipe_id: Mapped[int] = mapped_column(ForeignKey("recipes.id", ondelete="CASCADE"), primary_key=True)
    code: Mapped[str] = mapped_column(String(48), unique=True)
    snapshot: Mapped[dict] = mapped_column(JSON)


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
