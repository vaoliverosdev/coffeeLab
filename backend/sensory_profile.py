"""Separate perceived attributes from explicit liking (brew ratings)."""

import re
from collections import Counter

from sqlalchemy.orm import Session

from backend.models import Coffee, Extraction, SensoryLog, Stock
from backend.schemas import SensoryUserProfileResponse

ATTRIBUTES = ("aroma", "acidity", "body", "sweetness", "aftertaste")


def notes(value):
    return {
        " ".join(part.split()).capitalize()
        for part in re.split(r"[,;\n]", value or "")
        if part.strip()
    }


def profile_for(db: Session, uid: int) -> SensoryUserProfileResponse:
    logs = db.query(SensoryLog).filter_by(user_id=uid).order_by(SensoryLog.id.desc()).all()
    counts = Counter()
    for log in logs:
        counts.update(sorted(notes(log.perceived_notes)))
    top = dict(counts.most_common(5))
    averages = {
        f"avg_{key}": round(sum(getattr(log, key + "_score") for log in logs) / len(logs), 1)
        if logs
        else 0
        for key in ATTRIBUTES
    }

    # Count each brew once, independently of how many diary entries it has.
    ratings = (
        db.query(Coffee.roast_level, Extraction.rating)
        .join(Extraction, Extraction.coffee_id == Coffee.id)
        .filter(Coffee.user_id == uid, Extraction.user_id == uid, Extraction.rating.isnot(None))
        .all()
    )
    by_roast = {}
    for roast, rating in ratings:
        if roast and roast.strip():
            by_roast.setdefault(roast.strip().capitalize(), []).append(rating)
    candidates = sorted(
        (sum(scores) / len(scores), len(scores), roast)
        for roast, scores in by_roast.items()
        if len(scores) >= 2
    )
    preferred = None
    samples = 0
    suggestions = []
    if (
        candidates
        and candidates[-1][0] >= 4
        and (len(candidates) == 1 or candidates[-1][0] > candidates[-2][0])
    ):
        score, samples, preferred = candidates[-1]
        suggestions.append(
            f"Torra {preferred.lower()} teve média de {score:.1f}/5 em {samples} preparos. ".replace(
                ".", ",", 1
            )
            + "Experimente outro grão dessa torra mantendo a receita."
        )

    best = None
    matches = []
    rank = (0, False, False)
    available = (
        db.query(Coffee)
        .join(Stock, Stock.coffee_id == Coffee.id)
        .filter(Coffee.user_id == uid, Stock.current_quantity > 0)
        .order_by(Coffee.id)
    )
    for coffee in available:
        label = notes(coffee.sensory_notes)
        overlap = [n for n in top if top[n] >= 2 and n in label]
        same = bool(preferred and (coffee.roast_level or "").strip().capitalize() == preferred)
        if not overlap and not same:
            continue
        weight = (sum(top[n] for n in overlap), same, bool(coffee.is_favorite))
        if weight > rank:
            best, matches, rank = coffee.name, overlap, weight
    if best:
        reason = "notas de " + ", ".join(matches) if matches else "torra " + preferred.lower()
        suggestions.append(
            f"Você tem {best} em estoque. Experimente esse café pela afinidade com seu perfil ({reason})."
        )
    elif not logs:
        suggestions.append("Registre uma degustação no diário para começar a mapear seu paladar.")
    elif top:
        note = next(iter(top))
        suggestions.append(
            f"Procure {note.lower()} na próxima xícara. Compare o aroma quente e após esfriar."
        )
    else:
        suggestions.append(
            "Anote os sabores percebidos, separados por vírgula, para encontrar padrões."
        )
    if not preferred:
        suggestions.append(
            "Dê estrelas aos preparos. Destacamos a torra com maior média, a partir de 4/5 e dois preparos por torra, sem empate."
        )

    return SensoryUserProfileResponse(
        total_evaluations=len(logs),
        **averages,
        top_notes=list(top),
        note_counts=top,
        preferred_roast=preferred,
        rated_brews=len(ratings),
        roast_samples=samples,
        recommended_coffee=best,
        matched_notes=matches,
        suggestions=suggestions,
    )
