"""Private images stored transactionally with their owning account or coffee."""
from io import BytesIO
from secrets import token_hex

from anyio import CapacityLimiter, to_thread
from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps
from sqlalchemy.orm import Session

from backend.models import Coffee, StoredImage, User

MAX_BYTES = 5 * 1024 * 1024
MAX_PIXELS = 16_000_000
FORMATS = ("JPEG", "PNG", "WEBP")
_image_workers = CapacityLimiter(2)


def encode_image(content: bytes, avatar: bool) -> bytes:
    if not content or len(content) > MAX_BYTES:
        raise HTTPException(400, "Envie uma imagem de até 5 MB.")
    side = 512 if avatar else 1280
    limit = (128 if avatar else 512) * 1024
    try:
        with Image.open(BytesIO(content), formats=FORMATS) as source:
            if source.width * source.height > MAX_PIXELS:
                raise HTTPException(400, "Resolução acima de 16 megapixels.")
            if getattr(source, "is_animated", False):
                raise HTTPException(400, "Escolha uma imagem sem animação.")
            source.thumbnail((side, side), Image.Resampling.LANCZOS)
            ImageOps.exif_transpose(source, in_place=True)
            mode = "RGBA" if source.has_transparency_data else "RGB"
            photo = source.convert(mode)
            photo.info.clear()
            for quality in (84, 72, 60):
                output = BytesIO()
                photo.save(output, "WEBP", quality=quality)
                if output.tell() <= limit:
                    return output.getvalue()
                photo.thumbnail((int(side * .75),) * 2)
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise HTTPException(400, "Imagem inválida. Envie JPG, PNG ou WebP.") from exc
    raise HTTPException(400, "Use uma foto com resolução menor.")


async def prepare_upload(file: UploadFile, avatar: bool) -> bytes:
    if file.content_type and file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(400, "Envie uma imagem JPG, PNG ou WebP.")
    data = await file.read(MAX_BYTES + 1)
    return await to_thread.run_sync(encode_image, data, avatar, limiter=_image_workers)


def replace_image(db: Session, owner: User | Coffee, data: bytes) -> str:
    # Caller locks the parent row. Commit the new URL and bytes together.
    avatar = isinstance(owner, User)
    target = {"avatar_id" if avatar else "coffee_id": owner.id}
    db.query(StoredImage).filter_by(**target).delete(synchronize_session=False)
    key = token_hex(16)
    db.add(StoredImage(key=key, content=data, **target))
    url = f"/api/images/{key}"
    if avatar:
        owner.avatar_url = url
    else:
        owner.photo_url = url
    return url
