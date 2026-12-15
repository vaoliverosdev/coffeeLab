from backend.services.cold import active
from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Coffee, Recipe
from backend.schemas import (
    MotorCalculationRequest,
    MotorCalculationResponse,
    RecipeCreate,
    RecipeResponse,
    RecipeUpdate,
)
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.post("/api/recipes", response_model=RecipeResponse, status_code=status.HTTP_201_CREATED)
async def create_recipe(
    recipe_in: RecipeCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    if recipe_in.coffee_id:
        c = (
            db.query(Coffee)
            .filter(Coffee.id == recipe_in.coffee_id, Coffee.user_id == u.id)
            .first()
        )
        if not c:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    new_recipe = Recipe(**recipe_in.model_dump(), user_id=u.id)
    db.add(new_recipe)
    db.commit()
    db.refresh(new_recipe)
    return new_recipe


@router.get("/api/recipes", response_model=List[RecipeResponse])
async def list_recipes(
    search: Optional[str] = None,
    method: Optional[str] = None,
    favorites_only: bool = False,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    q = db.query(Recipe).filter(Recipe.user_id == u.id)
    if favorites_only:
        q = q.filter(Recipe.is_favorite == True)
    if method:
        q = q.filter(Recipe.method == method)
    if search:
        q = q.filter(
            or_(
                Recipe.name.ilike(f"%{search}%"),
                Recipe.description.ilike(f"%{search}%"),
                Recipe.grind_size.ilike(f"%{search}%"),
            )
        )
    return q.order_by(desc(Recipe.is_favorite), Recipe.name).all()


@router.put("/api/recipes/{recipe_id}", response_model=RecipeResponse)
async def update_recipe(
    recipe_id: int,
    recipe_data: RecipeUpdate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    rec = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).first()
    if not rec:
        raise HTTPException(status_code=404, detail="Receita não encontrada.")
    payload = recipe_data.model_dump(exclude_unset=True)
    if payload.get("coffee_id") is not None:
        c = (
            db.query(Coffee)
            .filter(Coffee.id == payload["coffee_id"], Coffee.user_id == u.id)
            .first()
        )
        if not c:
            raise HTTPException(status_code=400, detail="O café selecionado é inválido.")
    for k, v in payload.items():
        setattr(rec, k, v)
    db.commit()
    db.refresh(rec)
    return rec


@router.delete("/api/recipes/{recipe_id}")
async def delete_recipe(
    recipe_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    rec = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).with_for_update().first()
    if not rec:
        raise HTTPException(status_code=404, detail="Receita não encontrada.")
    if active(db, u.id).filter_by(recipe_id=rec.id).first():
        raise HTTPException(409, "Encerre a infusão de Cold Brew antes de excluir este registro.")
    db.delete(rec)
    db.commit()
    return {"detail": "Receita removida com sucesso"}


@router.post("/api/recipes/{recipe_id}/duplicate", response_model=RecipeResponse)
async def duplicate_recipe(
    recipe_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    origin = db.query(Recipe).filter(Recipe.id == recipe_id, Recipe.user_id == u.id).first()
    if not origin:
        raise HTTPException(status_code=404, detail="Receita original não encontrada.")
    clone = Recipe(
        user_id=u.id,
        coffee_id=None,
        name=f"{origin.name} (Cópia)",
        method=origin.method,
        coffee_weight=origin.coffee_weight,
        water_weight=origin.water_weight,
        grind_size=origin.grind_size,
        water_temp=origin.water_temp,
        description=origin.description,
        steps=origin.steps,
        is_favorite=False,
    )
    db.add(clone)
    db.commit()
    db.refresh(clone)
    return clone


@router.post("/api/motor/calculate", response_model=MotorCalculationResponse)
async def calculate_motor_ratio(
    req: MotorCalculationRequest,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    # Valida usuário apenas para garantir sessão segura
    await get_current_user(db, token=authorization)

    c_w = req.coffee_weight
    w_w = req.water_weight
    ratio = req.ratio

    if c_w and ratio:
        w_w = c_w * ratio
    elif w_w and ratio:
        c_w = w_w / ratio
    elif c_w and w_w:
        ratio = w_w / c_w
    else:
        raise HTTPException(
            status_code=400, detail="Forneça ao menos duas variáveis para calcular a terceira."
        )

    # Sugestão básica inteligente com base no volume físico
    note = "Moagem Padrão"
    if w_w > 500:
        note = (
            "Considere engrossar a moagem devido ao alto volume de água para evitar super-extração."
        )
    elif w_w < 150:
        note = "Considere afinar levemente a moagem para compensar o fluxo rápido em doses baixas."

    return {
        "coffee_weight": round(c_w, 1),
        "water_weight": round(w_w, 0),
        "ratio": round(ratio, 1),
        "suggested_grind_note": note,
    }
