from backend.services.cold import active
from typing import Annotated, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import desc, or_
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Coffee, Stock, StoredImage
from backend.schemas import CoffeeCreate, CoffeeResponse, CoffeeUpdate
from backend.security import get_current_user, get_token_from_header
from image_storage import prepare_upload, replace_image

router = APIRouter()


@router.post("/api/coffees", response_model=CoffeeResponse)
async def create_coffee(
    coffee_in: CoffeeCreate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    c = Coffee(**coffee_in.model_dump(), user_id=u.id)
    db.add(c)
    db.flush()
    # Inicializa a ficha de estoque zerada
    stk = Stock(coffee_id=c.id, current_quantity=0.0, min_quantity=50.0)
    db.add(stk)
    db.commit()
    return c


@router.get("/api/coffees", response_model=List[CoffeeResponse])
async def list_coffees(
    search: Optional[str] = None,
    process: Optional[str] = None,
    roast_level: Optional[str] = None,
    sort_by: Optional[str] = "name",
    favorites_only: bool = False,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    q = db.query(Coffee).filter(Coffee.user_id == u.id)
    if favorites_only:
        q = q.filter(Coffee.is_favorite == True)
    if search:
        q = q.filter(
            or_(
                Coffee.name.ilike(f"%{search}%"),
                Coffee.roastery.ilike(f"%{search}%"),
                Coffee.sensory_notes.ilike(f"%{search}%"),
            )
        )
    if process:
        q = q.filter(Coffee.process == process)
    if roast_level:
        q = q.filter(Coffee.roast_level == roast_level)

    if sort_by == "sca_score":
        q = q.order_by(desc(Coffee.sca_score))
    elif sort_by == "roast_date":
        q = q.order_by(desc(Coffee.roast_date))
    else:
        q = q.order_by(Coffee.name)
    return q.all()


@router.put("/api/coffees/{coffee_id}", response_model=CoffeeResponse)
async def update_coffee(
    coffee_id: int,
    coffee_data: CoffeeUpdate,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    c = db.query(Coffee).filter(Coffee.id == coffee_id, Coffee.user_id == u.id).first()
    if not c:
        raise HTTPException(status_code=404, detail="Café não encontrado")
    for k, v in coffee_data.model_dump(exclude_unset=True).items():
        setattr(c, k, v)
    db.commit()
    db.refresh(c)
    return c


@router.delete("/api/coffees/{coffee_id}")
async def delete_coffee(
    coffee_id: int,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    c = db.query(Coffee).filter(Coffee.id == coffee_id, Coffee.user_id == u.id).with_for_update().first()
    if not c:
        raise HTTPException(status_code=404, detail="Café não encontrado")
    if active(db, u.id).filter_by(coffee_id=c.id).first():
        raise HTTPException(409, "Encerre a infusão de Cold Brew antes de excluir este registro.")
    db.query(StoredImage).filter_by(coffee_id=c.id).delete(synchronize_session=False)
    db.delete(c)
    db.commit()
    return {"detail": "Café removido com sucesso"}


@router.post("/api/coffees/{coffee_id}/photo")
async def upload_coffee_photo(
    coffee_id: int,
    file: UploadFile = File(...),
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    data = await prepare_upload(file, avatar=False)
    coffee = db.query(Coffee).filter_by(id=coffee_id, user_id=u.id).with_for_update().first()
    if not coffee:
        raise HTTPException(404, "Café não encontrado")
    url = replace_image(db, coffee, data)
    db.commit()
    return {"photo_url": url}
