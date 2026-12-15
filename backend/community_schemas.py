from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Kind = Literal["brew", "taste", "coffee", "recipe"]


class Message(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    body: str = Field(min_length=1, max_length=800)


class Post(Message):
    kind: Kind | None = None
    rating: int | None = Field(None, ge=1, le=5)
    source: int | None = Field(None, gt=0)
    photo: str | None = Field(None, max_length=800000)


class Flag(BaseModel):
    reason: Literal["Spam", "Assédio", "Conteúdo impróprio", "Privacidade", "Outro"]


class Device(BaseModel):
    endpoint: str = Field(max_length=3000)
    followers: bool = True
    interactions: bool = True
    enabled: bool = True
