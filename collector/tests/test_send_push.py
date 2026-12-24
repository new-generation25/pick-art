"""찜한 전시가 끝나기 7일 전 알림 (specs/035 FR-014). DB 는 가짜. 실행(collector 폴더): python -m pytest tests/test_send_push.py -q"""
import os
import sys
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from tools import send_push  # noqa: E402

TODAY = date(2027, 1, 4)   # 월요일(주말 요약이 끼지 않게)


class Query:
    def __init__(self, rows):
        self.rows = rows

    def select(self, *_):
        return self

    def range(self, a, b):
        self.rows = self.rows[a:b + 1]
        return self

    def execute(self):
        return type("R", (), {"data": self.rows})


class Fake:
    def __init__(self, **tables):
        self.t = tables

    def table(self, name):
        return Query(list(self.t.get(name, [])))


def run(event=None, sent=(), today=TODAY, **profile):
    e = {"id": "e1", "title": "겨울 전시", "venue": "미술관", "region": "김해", "category": "전시", "status": "PUBLISHED",
         "event_date_start": "2026-12-01", "event_date_end": "2027-01-11", **(event or {})}
    sb = Fake(profiles=[{"id": "u", "region": None, "push_favorites": True, **profile}], push_subscriptions=[{"user_id": "u"}],
              push_sent=[{"user_id": "u", "kind": k, "ref": "e1"} for k in sent], favorites=[{"user_id": "u", "event_id": "e1", "events": e}])
    return [(k, p["title"], p["body"]) for _, k, _, p in send_push.plan(sb, today)]


def test_seven_days_before():
    assert run() == [("favorite_ending", "7일 뒤 끝나요 «겨울 전시»", "미술관 · 찜한 전시가 1월 11일에 끝나요")]


def test_missed_day_is_caught_up_with_the_true_number():
    assert run(today=date(2027, 1, 6))[0][1].startswith("5일 뒤")
    assert run(today=date(2027, 1, 7)) == []
    assert run(today=date(2027, 1, 3)) == []


def test_once_per_event():
    assert run(sent=["favorite_ending"]) == []
    assert len(run(sent=["favorite_eve"])) == 1


def test_only_running_published_exhibitions():
    for bad in ({"category": "공연"}, {"status": "HIDDEN"}, {"event_date_start": "2027-01-06"}, {"event_date_end": None}, {"event_date_start": "미정"}):
        assert run(bad) == [], bad


def test_member_who_turned_favorites_off():
    assert run(push_favorites=False) == []


def test_eve_still_works():
    assert run({"event_date_start": "2027-01-05", "event_date_end": "2027-01-05", "category": "공연"})[0][0] == "favorite_eve"
