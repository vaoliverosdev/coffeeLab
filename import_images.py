"""Import a trusted backup of static/uploads. Dry-run unless --apply is passed."""
import argparse
from pathlib import Path
import re

from fastapi import HTTPException
from backend.models import Coffee, User
from backend.database import SessionLocal
from image_storage import MAX_BYTES, encode_image, replace_image


def import_images(root: Path, apply: bool = False):
    root = root.resolve(strict=True)
    counts = dict(available=0, missing=0, invalid=0, imported=0)
    for model, column, folder, prefix in (
        (User, User.avatar_url, "avatars", "user"),
        (Coffee, Coffee.photo_url, "coffees", "coffee"),
    ):
        base = f"/static/uploads/{folder}/"
        with SessionLocal() as db:
            rows = db.query(model.id, column).filter(column.startswith(base)).all()
        for ident, url in rows:
            filename = url.removeprefix(base)
            if not re.fullmatch(rf"{prefix}_{ident}_[a-f0-9]{{16}}[.](jpg|png|webp)", filename):
                counts["invalid"] += 1
                continue
            path = (root / folder / filename).resolve()
            if not path.is_relative_to(root) or not path.is_file():
                counts["missing"] += 1
                continue
            try:
                with path.open("rb") as stream:
                    data = encode_image(stream.read(MAX_BYTES + 1), model is User)
            except (HTTPException, OSError):
                counts["invalid"] += 1
                continue
            counts["available"] += 1
            if apply:
                with SessionLocal.begin() as db:
                    obj = db.query(model).filter(model.id == ident, column == url).with_for_update().first()
                    if obj:
                        replace_image(db, obj, data)
                        counts["imported"] += 1
    return counts


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    print(import_images(args.root, args.apply))
