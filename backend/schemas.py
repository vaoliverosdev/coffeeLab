from datetime import date, datetime
from typing import Any, List, Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from backend.credentials import validate_password_strength


class UserCreate(BaseModel):
    email: EmailStr
    password: str
    name: str = Field(..., min_length=2, max_length=120)

    @field_validator("password")
    @classmethod
    def password_is_strong(cls, value: str, info):
        return validate_password_strength(value, info.data.get("email"))


class UserLogin(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=256)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    email: EmailStr
    name: str
    bio: Optional[str]
    avatar_url: Optional[str]
    is_active: bool
    email_verified: bool
    google_connected: bool = False
    password_login_enabled: bool = True


class Token(BaseModel):
    access_token: str
    token_type: str
    user: UserResponse


class ProfileUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=120)
    bio: Optional[str] = Field(None, max_length=1000)


class PasswordChangeRequest(BaseModel):
    current_password: Optional[str] = Field(None, max_length=256)
    new_password: str

    @field_validator("new_password")
    @classmethod
    def password_is_strong(cls, value: str):
        return validate_password_strength(value)


class PasswordRecoveryRequest(BaseModel):
    email: EmailStr


class PasswordResetRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)
    password: str

    @field_validator("password")
    @classmethod
    def password_is_strong(cls, value: str):
        return validate_password_strength(value)


class EmailVerificationRequest(BaseModel):
    token: str = Field(..., min_length=16, max_length=256)


class GoogleLoginRequest(BaseModel):
    credential: str = Field(..., min_length=1, max_length=4096)


class AuthActionResponse(BaseModel):
    detail: str
    dev_verification_url: Optional[str] = None
    dev_reset_url: Optional[str] = None


class PasswordChanged(BaseModel):
    detail: str
    access_token: str


class NotificationItem(BaseModel):
    id: str
    type: str
    title: str
    message: str
    severity: str = "info"
    created_at: datetime
    action_url: Optional[str] = None


class CoffeeCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    roastery: str = Field(..., min_length=1, max_length=120)
    origin: str = Field(..., min_length=1, max_length=120)
    region: Optional[str] = Field(None, max_length=120)
    variety: Optional[str] = Field(None, max_length=120)
    process: Optional[str] = Field(None, max_length=80)
    altitude: Optional[str] = Field(None, max_length=80)
    roast_level: Optional[str] = Field(None, max_length=80)
    roast_date: Optional[date] = None
    sensory_notes: Optional[str] = Field(None, max_length=1000)
    sca_score: Optional[float] = Field(None, ge=0, le=100)


class CoffeeUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    roastery: Optional[str] = Field(None, min_length=1, max_length=120)
    origin: Optional[str] = Field(None, min_length=1, max_length=120)
    region: Optional[str] = Field(None, max_length=120)
    variety: Optional[str] = Field(None, max_length=120)
    process: Optional[str] = Field(None, max_length=80)
    altitude: Optional[str] = Field(None, max_length=80)
    roast_level: Optional[str] = Field(None, max_length=80)
    roast_date: Optional[date] = None
    sensory_notes: Optional[str] = Field(None, max_length=1000)
    sca_score: Optional[float] = Field(None, ge=0, le=100)
    is_favorite: Optional[bool] = None


class CoffeeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    name: str
    roastery: str
    origin: str
    region: Optional[str]
    variety: Optional[str]
    process: Optional[str]
    altitude: Optional[str]
    roast_level: Optional[str]
    roast_date: Optional[date]
    sensory_notes: Optional[str]
    sca_score: Optional[float]
    photo_url: Optional[str]
    is_favorite: bool


class StockUpdate(BaseModel):
    expected_updated_at: Optional[datetime] = None
    current_quantity: Optional[float] = Field(None, ge=0, le=100000)
    min_quantity: Optional[float] = Field(None, ge=0, le=100000)
    is_opened: Optional[bool] = None

    @field_validator("current_quantity", "min_quantity", "is_opened")
    @classmethod
    def reject_explicit_null(cls, value):
        if value is None:
            raise ValueError("Informe um valor ou omita o campo.")
        return value


class StockForecast(BaseModel):
    as_of: date
    observed_days: int
    active_days: int
    consumed_g: float
    daily_g: float | None
    next_week_g: float | None
    days_left: int | None
    days_to_minimum: int | None
    restock_soon: bool


class StockResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    coffee_id: int
    current_quantity: float
    min_quantity: float
    is_opened: bool
    updated_at: datetime
    coffee: CoffeeResponse


class StockOverview(StockResponse):
    forecast: StockForecast


class RecipeCreate(BaseModel):
    coffee_id: Optional[int] = None
    name: str = Field(..., min_length=1, max_length=120)
    method: str = Field(..., min_length=1, max_length=80)
    coffee_weight: float = Field(..., gt=0, le=1000)
    water_weight: float = Field(..., gt=0, le=10000)
    grind_size: Optional[str] = Field(None, max_length=120)
    water_temp: Optional[int] = Field(None, ge=0, le=100)
    description: Optional[str] = Field(None, max_length=1000)
    steps: Optional[List[str]] = Field(
        default_factory=list
    )  # Armazenado como uma lista de strings sequenciais

    @field_validator("steps")
    @classmethod
    def steps_are_reasonable(cls, value):
        if value is None:
            return value
        if len(value) > 20:
            raise ValueError("A receita pode ter no máximo 20 etapas.")
        if any(len(str(step)) > 500 for step in value):
            raise ValueError("Cada etapa da receita pode ter no máximo 500 caracteres.")
        return value


class RecipeUpdate(BaseModel):
    coffee_id: Optional[int] = None
    name: Optional[str] = Field(None, min_length=1, max_length=120)
    method: Optional[str] = Field(None, min_length=1, max_length=80)
    coffee_weight: Optional[float] = Field(None, gt=0, le=1000)
    water_weight: Optional[float] = Field(None, gt=0, le=10000)
    grind_size: Optional[str] = Field(None, max_length=120)
    water_temp: Optional[int] = Field(None, ge=0, le=100)
    description: Optional[str] = Field(None, max_length=1000)
    steps: Optional[List[str]] = None
    is_favorite: Optional[bool] = None

    @field_validator("steps")
    @classmethod
    def steps_are_reasonable(cls, value):
        if value is None:
            return value
        if len(value) > 20:
            raise ValueError("A receita pode ter no máximo 20 etapas.")
        if any(len(str(step)) > 500 for step in value):
            raise ValueError("Cada etapa da receita pode ter no máximo 500 caracteres.")
        return value


class RecipeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    coffee_id: Optional[int]
    name: str
    method: str
    coffee_weight: float
    water_weight: float
    grind_size: Optional[str]
    water_temp: Optional[int]
    description: Optional[str]
    steps: Optional[Any]
    is_favorite: bool
    created_at: datetime
    coffee: Optional[CoffeeResponse] = None


class MotorCalculationRequest(BaseModel):
    coffee_weight: Optional[float] = Field(None, gt=0, le=1000)
    water_weight: Optional[float] = Field(None, gt=0, le=10000)
    ratio: Optional[float] = Field(None, gt=0, le=100)  # Ex: 16.0 para proporção 1:16


class MotorCalculationResponse(BaseModel):
    coffee_weight: float
    water_weight: float
    ratio: float
    suggested_grind_note: Optional[str] = None


class ExtractionCreate(BaseModel):
    # Only recipe parameters are accepted. Ownership and inventory come from the database.
    recipe_at_start: RecipeCreate | None = None
    actual_water: float | None = Field(None, gt=0, le=10000, allow_inf_nan=False)
    finished_at: datetime | None = None
    brew_dose: float | None = Field(None, ge=0.1, le=1000, allow_inf_nan=False)
    repeat_of: Optional[int] = Field(None, gt=0)
    repeat_dose: Optional[float] = Field(None, gt=0, allow_inf_nan=False)
    operation_id: Optional[UUID] = None
    recipe_id: Optional[int] = None
    coffee_id: Optional[int] = None
    total_time: int = Field(..., gt=0, le=48 * 3600)
    rating: Optional[int] = Field(None, ge=1, le=5)
    notes: Optional[str] = Field(None, max_length=1000)


class ExtractionResponse(BaseModel):
    cold_result: dict | None = None
    planned_water: float | None = None
    actual_water: float | None = None
    has_snapshot: bool = False
    coffee_weight: float | None = None
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    recipe_id: Optional[int]
    coffee_id: Optional[int]
    total_time: int
    extraction_date: datetime
    rating: Optional[int]
    notes: Optional[str]
    coffee: Optional[CoffeeResponse] = None
    recipe: Optional[RecipeResponse] = None


    @classmethod
    def from_brew(cls, row, **extra):
        snapshot = row.snapshot
        result = cls.model_validate(row)
        if snapshot:
            if snapshot.recipe_data:
                result.recipe = RecipeResponse.model_validate(snapshot.recipe_data)
                result.cold_result = snapshot.recipe_data.get('cold_result')
            result.coffee_weight = snapshot.dose
            result.planned_water = snapshot.planned_water
            result.actual_water = snapshot.actual_water
            result.has_snapshot = True
        return result.model_copy(update=extra)


class SensoryLogCreate(BaseModel):
    brew_rating: int | None = Field(None, ge=1, le=5, strict=True)
    coffee_id: Optional[int] = None
    extraction_id: Optional[int] = None
    aroma_score: int = Field(5, ge=1, le=10)
    acidity_score: int = Field(5, ge=1, le=10)
    body_score: int = Field(5, ge=1, le=10)
    sweetness_score: int = Field(5, ge=1, le=10)
    aftertaste_score: int = Field(5, ge=1, le=10)
    perceived_notes: Optional[str] = Field(None, max_length=1000)
    unperceived_notes: Optional[str] = Field(None, max_length=1000)
    comments: Optional[str] = Field(None, max_length=1000)


class SensoryLogResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    coffee_id: Optional[int]
    extraction_id: Optional[int]
    aroma_score: int
    acidity_score: int
    body_score: int
    sweetness_score: int
    aftertaste_score: int
    perceived_notes: Optional[str]
    unperceived_notes: Optional[str]
    comments: Optional[str]
    created_at: datetime
    coffee: Optional[CoffeeResponse] = None


class SensoryUserProfileResponse(BaseModel):
    total_evaluations: int
    avg_aroma: float
    avg_acidity: float
    avg_body: float
    avg_sweetness: float
    avg_aftertaste: float
    top_notes: List[str]
    preferred_roast: Optional[str] = None
    note_counts: dict[str, int]
    rated_brews: int
    roast_samples: int
    recommended_coffee: str | None
    matched_notes: list[str]
    suggestions: List[str]


class BeverageCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(None, max_length=1000)
    is_cold: bool = False
    ingredients: Optional[str] = Field(None, max_length=1000)
    espresso_shots: int = Field(1, ge=0, le=12)
    total_volume_ml: Optional[int] = Field(None, ge=0, le=5000)


class BeverageResponse(BeverageCreate):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int


class ExtractionResult(ExtractionResponse):
    stock_deducted: float
