from typing import Annotated

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile
from usage_limits import check_auth_rate_limit
from fastapi.responses import Response
from sqlalchemy import or_
from sqlalchemy.orm import Session

from backend.database import get_db
from backend.models import Coffee, StoredImage, User
from backend.security import get_current_user, get_token_from_header
from image_storage import prepare_upload, replace_image

router = APIRouter()


@router.post("/api/auth/me/avatar")
async def upload_avatar(
    request: Request,
    file: UploadFile = File(...),
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    u = await get_current_user(db, token=authorization)
    check_auth_rate_limit(db, request, "avatar", account=u.id, limit=12, minutes=10)
    u = await get_current_user(db, token=authorization)
    data = await prepare_upload(file, avatar=True)
    user = db.query(User).filter_by(id=u.id).with_for_update().one()
    url = replace_image(db, user, data)
    db.commit()
    return {"avatar_url": url}


@router.get("/api/images/{key}", response_class=Response)
async def get_image(
    key: str,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    user = await get_current_user(db, token=authorization)
    content = (
        db.query(StoredImage.content)
        .filter(
            StoredImage.key == key,
            or_(
                StoredImage.avatar_id == user.id,
                StoredImage.coffee_id.in_(db.query(Coffee.id).filter(Coffee.user_id == user.id)),
            ),
        )
        .scalar()
    )
    if content is None:
        raise HTTPException(404, "Imagem não encontrada.")
    return Response(
        content,
        media_type="image/webp",
        headers={"Cache-Control": "private, no-store", "Vary": "Authorization"},
    )
