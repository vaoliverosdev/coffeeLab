from typing import Literal
from uuid import UUID
from pydantic import AwareDatetime, BaseModel, Field


class StartCold(BaseModel):
    operation_id: UUID
    coffee_id: int = Field(gt=0)
    recipe_id: int = Field(gt=0)
    dose: float = Field(ge=0.1, le=1000)
    water: float = Field(ge=1, le=10000)
    minutes: int = Field(ge=15, le=2880)
    started_at: AwareDatetime
    style: Literal["Pronto para beber", "Concentrado"]
    filtration: Literal["Papel", "Metal", "Tecido"]
    dilution: float = Field(ge=0, le=10000)
    notify: bool = False
    interval_hours: Literal[0, 1, 2, 4] = 0
    quiet: bool = False
    zone: str = Field(default="UTC", max_length=80)


class FinishCold(BaseModel):
    finished_at: AwareDatetime
    filtered: float = Field(gt=0, le=10000)
    dilution: float = Field(ge=0, le=10000)
    rating: int | None = Field(None, ge=1, le=5)
    notes: str = Field("", max_length=1000)
