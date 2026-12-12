"""Monthly aggregate of the Coffee Lab usage ledger, for database operators."""
import argparse
import json
from datetime import datetime
from sqlalchemy import func
from backend.database import SessionLocal
from backend.config import utc_now
from usage_limits import AIUsage


def report(db, month, user_id=None):
    start = datetime.strptime(month, "%Y-%m")
    end = datetime(start.year + int(start.month == 12), start.month % 12 + 1, 1)
    rows = db.query(AIUsage).filter(AIUsage.started >= start, AIUsage.started < end)
    if user_id is not None:
        rows = rows.filter(AIUsage.user_id == user_id)
    result = {}
    for status, attempts, users, tokens, credits, known in rows.with_entities(
        AIUsage.status, func.count(), func.count(func.distinct(AIUsage.user_id)),
        func.sum(AIUsage.tokens), func.sum(AIUsage.credits), func.count(AIUsage.credits)
    ).group_by(AIUsage.status):
        result[status] = dict(attempts=attempts, accounts=users, tokens=tokens or 0,
                              credits=str(credits or 0), unknown_cost=attempts - known)
    return dict(month_utc=month, by_status=result,
                credits=str(rows.with_entities(func.sum(AIUsage.credits)).scalar() or 0),
                unknown_cost=rows.filter(AIUsage.credits.is_(None)).count())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--month", default=utc_now().strftime("%Y-%m"), help="YYYY-MM (UTC)")
    parser.add_argument("--user-id", type=int)
    args = parser.parse_args()
    with SessionLocal() as db:
        print(json.dumps(report(db, args.month, args.user_id), indent=2))
