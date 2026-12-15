from datetime import timedelta
from typing import Annotated, List

from fastapi import APIRouter, Depends, Response
from sqlalchemy import desc, func
from sqlalchemy.orm import Session

from backend.services.cold import active
from backend.models import ColdBatch
from backend.calendar_days import brew_day, midnight_utc
from backend.config import utc_now
from backend.database import get_db
from backend.forecast import stock_forecasts
from backend.models import (
    Beverage,
    Coffee,
    CommunityReport,
    Extraction,
    Recipe,
    SensoryLog,
    User,
)
from backend.models import CommunityAlert as Alert
from backend.models import CommunityEntry as Entry, BaristaProfile as Profile
from backend.services.community import accessible, entries, moderator
from backend.schemas import NotificationItem
from backend.security import get_current_user, get_token_from_header

router = APIRouter()


@router.get("/api/notifications", response_model=List[NotificationItem])
async def get_notifications(
    response: Response,
    authorization: Annotated[str | None, Depends(get_token_from_header)] = None,
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    u = await get_current_user(db, token=authorization)
    now = utc_now()
    notifications: list[NotificationItem] = []

    for batch in active(db, u.id).filter(ColdBatch.due_at <= now):
        notifications.append(NotificationItem(
            id="cold-" + batch.key, type="cold", title="Hora de filtrar o Cold Brew",
            message=batch.plan["coffee"] + " · A infusão atingiu o tempo planejado.",
            created_at=batch.due_at, action_url="#/dashboard",
        ))

    for item, forecast, cycle in stock_forecasts(db, u.id, now):
        min_qty = max(float(item.min_quantity or 0), 0)
        current_qty = float(item.current_quantity or 0)
        coffee_name = item.coffee.name if item.coffee else "Café"
        if min_qty <= 0:
            continue
        critical_limit = min(min_qty, max(15.0, min_qty * 0.35))
        if current_qty <= critical_limit:
            notifications.append(
                NotificationItem(
                    id=f"stock-critical-{item.id}-{cycle}",
                    type="stock_critical",
                    title="Estoque crítico",
                    message=f"{coffee_name} está com {current_qty:g}g. Reabasteça antes do próximo preparo.",
                    severity="critical",
                    created_at=item.updated_at or now,
                    action_url="#/stock",
                )
            )
        elif current_qty <= min_qty:
            notifications.append(
                NotificationItem(
                    id=f"stock-low-{item.id}-{cycle}",
                    type="stock_low",
                    title="Estoque baixo",
                    message=f"{coffee_name} atingiu o limite configurado ({current_qty:g}g de {min_qty:g}g).",
                    severity="warning",
                    created_at=item.updated_at or now,
                    action_url="#/stock",
                )
            )

        elif forecast.restock_soon:
            days = forecast.days_to_minimum
            period = "1 dia" if days == 1 else f"{days} dias"
            notifications.append(
                NotificationItem(
                    id=f"stock-forecast-{item.id}-{cycle}",
                    type="stock_forecast",
                    title="Planeje a reposição",
                    message=f"{coffee_name} pode atingir o mínimo de {min_qty:g} g em cerca de {period}. Saldo: {current_qty:g} g.",
                    severity="warning",
                    created_at=now,
                    action_url="#/stock",
                )
            )

    counts = {
        "coffees": db.query(Coffee).filter(Coffee.user_id == u.id).count(),
        "recipes": db.query(Recipe).filter(Recipe.user_id == u.id).count(),
        "extractions": db.query(Extraction).filter(Extraction.user_id == u.id).count(),
        "sensory": db.query(SensoryLog).filter(SensoryLog.user_id == u.id).count(),
        "beverages": db.query(Beverage).filter(Beverage.user_id == u.id).count(),
    }
    achievement_rules = [
        (
            "first-coffee",
            counts["coffees"] >= 1,
            "Primeiro café cadastrado",
            "Sua biblioteca de cafés especiais começou.",
            "#/coffees",
        ),
        (
            "five-recipes",
            counts["recipes"] >= 5,
            "Livro de receitas crescendo",
            "Você já tem 5 receitas cadastradas no Coffee Lab.",
            "#/recipes",
        ),
        (
            "ten-extractions",
            counts["extractions"] >= 10,
            "Ritual consistente",
            "Você registrou 10 extrações. As estatísticas já estão ganhando corpo.",
            "#/stats",
        ),
        (
            "five-sensory",
            counts["sensory"] >= 5,
            "Paladar em treino",
            "Você já registrou 5 degustações no diário sensorial.",
            "#/sensory",
        ),
        (
            "first-beverage",
            counts["beverages"] >= 1,
            "Primeira bebida autoral",
            "Seu caderno de bebidas já tem a primeira criação.",
            "#/beverages",
        ),
    ]
    for key, unlocked, title, message, action_url in achievement_rules:
        if unlocked:
            notifications.append(
                NotificationItem(
                    id=f"achievement-{key}",
                    type="achievement",
                    title=title,
                    message=message,
                    severity="success",
                    created_at=now,
                    action_url=action_url,
                )
            )

    recent_recipes = (
        db.query(Recipe)
        .filter(Recipe.user_id == u.id, Recipe.created_at >= now - timedelta(days=7))
        .order_by(desc(Recipe.created_at))
        .limit(3)
        .all()
    )
    for recipe in recent_recipes:
        notifications.append(
            NotificationItem(
                id=f"new-recipe-{recipe.id}",
                type="new_recipe",
                title="Nova receita disponível",
                message=f"{recipe.name} foi adicionada ao seu livro de receitas.",
                severity="info",
                created_at=recipe.created_at,
                action_url="#/recipes",
            )
        )

    if moderator(u):
        count, latest = (
            db.query(func.count(CommunityReport.entry_id), func.max(CommunityReport.created_at))
            .filter(CommunityReport.resolved.is_(False))
            .one()
        )
        if count:
            notifications.append(
                NotificationItem(
                    id=f"moderation-{latest.isoformat()}",
                    type="moderation",
                    title="Moderação da comunidade",
                    message="Há uma denúncia pendente."
                    if count == 1
                    else f"Há {count} denúncias pendentes.",
                    severity="warning",
                    created_at=latest,
                    action_url="#/community",
                )
            )

    today = brew_day(now)
    monday = midnight_utc(today - timedelta(days=today.weekday()))
    month = midnight_utc(today.replace(day=1))
    times = db.query(Extraction.extraction_date).filter(
        Extraction.user_id == u.id, Extraction.extraction_date >= monday,
        Extraction.extraction_date <= now,
    )
    days = len({brew_day(value) for (value,) in times})
    tastes = (
        db.query(SensoryLog)
        .filter(SensoryLog.user_id == u.id, SensoryLog.created_at >= month)
        .count()
    )
    for start, label, goal, current, unit in [
        (monday, "semana", 3, days, "dias de preparo"),
        (month, "mês", 5, tastes, "degustações"),
    ]:
        done = current >= goal
        notifications.append(
            NotificationItem(
                id=f"challenge-{label}-{start.date()}-{done}",
                type="challenge",
                title=("Desafio concluído" if done else "Desafio disponível") + " · " + label,
                message=f"{min(goal, current)}/{goal} {unit}",
                created_at=start,
                action_url="#/profile",
            )
        )
    if db.scalar(db.query(Profile.visible).filter_by(user_id=u.id).statement):
        visible = entries(db, u.id).with_entities(Entry.id)
        events = (
            db.query(Alert, Profile.handle, Entry.parent_id)
            .join(Profile, Profile.user_id == Alert.actor)
            .join(User, User.id == Alert.actor)
            .outerjoin(Entry, Entry.id == Alert.entry)
            .filter(
                Alert.owner == u.id,
                *accessible(u.id),
                (Alert.entry.is_(None) | Alert.entry.in_(visible.statement)),
                (Entry.parent_id.is_(None) | Entry.parent_id.in_(visible.statement)),
            )
            .order_by(Alert.id.desc())
            .limit(50)
        )
        for event, handle, parent in events:
            text = {
                "like": "curtiu sua publicação",
                "comment": "comentou na sua publicação",
                "follow": "começou a seguir você",
            }[event.kind]
            notifications.append(
                NotificationItem(
                    id=f"social-{event.id}-{event.created_at.isoformat()}",
                    type=event.kind,
                    title="Novo seguidor" if event.kind == "follow" else "Sua comunidade",
                    message=f"@{handle} {text}.",
                    created_at=event.created_at,
                    action_url=f"#/community?post={parent or event.entry}"
                    if event.entry
                    else f"#/discover?q={handle}",
                )
            )
    severity_order = {"critical": 0, "warning": 1, "success": 2, "info": 3}
    notifications.sort(
        key=lambda item: (severity_order.get(item.severity, 9), -item.created_at.timestamp())
    )
    return notifications
