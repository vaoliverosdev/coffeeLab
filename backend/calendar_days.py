"""Coffee Lab stores naive UTC timestamps. Only calendar boundaries are local."""
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo

SAO_PAULO = ZoneInfo("America/Sao_Paulo")


def brew_day(value: datetime) -> date:
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(SAO_PAULO).date()


def midnight_utc(day: date) -> datetime:
    local = datetime.combine(day, time.min, tzinfo=SAO_PAULO)
    return local.astimezone(timezone.utc).replace(tzinfo=None)
