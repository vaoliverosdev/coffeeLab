from datetime import date
from backend.services.reports import summarize


def test_patterns_and_previous():
    today = date(2026, 1, 1)
    rows = [dict(id=i, day=today, rating=n, method=m, origin="Serra", process="Natural")
            for i, (n, m) in enumerate([(4, "V60"), (5, "Hario V60"), (None, "Espresso")])]
    rows.append(dict(rows[0], day=date(2025, 12, 31), rating=2))
    result = summarize(rows, [(today, [6, 5]), (today, [8, 7])], today, today, "year")
    assert result["previous"] == 2 and result["brews"] == 3
    assert result["series"][0]["scores"] == [7, 6]
    for key in ("methods", "origins", "processes"):
        assert result[key][0]["score"] == 4.5 and result[key][0]["n"] == 2
