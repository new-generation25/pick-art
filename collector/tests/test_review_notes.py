import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "tools"))
import review_notes  # noqa: E402


def row(i, notes, **content):
    return {"id": i, "status": "REVIEW", "source": "인스타그램", "source_url": f"https://www.instagram.com/p/{i}/",
            "content": {"title": f"글 {i}", "ai_suggestion": {"account": "acc", "role": "official"}, "admin_notes": notes, **content}}


def test_collect_keeps_only_rows_with_notes_and_sorts_by_latest():
    rows = [
        row("a", [{"at": "2026-11-27T01:00:00Z", "text": "날짜가 포스터에만 있음", "bucket": "human", "reason": "no_date"}]),
        row("b", []),
        row("c", [{"at": "2026-11-27T03:00:00Z", "text": " 후기 글 ", "bucket": "candidate", "reason": "official_complete"},
                  {"at": "2026-11-27T02:00:00Z", "text": "  "}, "깨진 값"]),
        {"id": "d", "status": "COLLECTED", "source": "기관", "source_url": "https://x", "content": None},
    ]
    out = review_notes.collect(rows)
    assert [x["id"] for x in out] == ["c", "a"]
    assert out[0]["notes"] == [{"at": "2026-11-27T03:00:00Z", "text": "후기 글", "bucket": "candidate", "reason": "official_complete"}]
    assert out[1]["account"] == "acc" and out[1]["notes"][0]["reason"] == "no_date"


# 읽음 표시 (운영자 2026-11-28 «이전에 읽었던 내용 이후로 읽을 수 있도록 읽은건들을 표시해»)
def _items():
    return review_notes.collect([
        row("a", [{"at": "2026-11-28T01:00:00Z", "by": "socialceos", "text": "날짜 있는데 왜 없다고 해?"},
                  {"at": "2026-11-28T01:10:00Z", "by": "세션: 코멘트 처리", "text": "[처리] 날짜 넣음"}]),
        row("b", [{"at": "2026-11-28T02:00:00Z", "by": "pick.art", "text": "텍스트도 봐야지"}]),
        row("c", [{"at": "2026-11-27T11:44:00Z", "by": "세션: 전수 검토 11/27", "text": "[검토] 장소가 잘림"}]),
    ])


def test_unread_lists_operator_comments_without_read_mark_and_skips_session_records():
    out = review_notes.unread(_items(), {})
    assert sorted(x["id"] for x in out) == ["a", "b"]
    a = next(x for x in out if x["id"] == "a")
    assert [n["unread"] for n in sorted(a["notes"], key=lambda n: n["at"])] == [True, False]


def test_mark_read_hides_them_next_time_and_new_comment_shows_again():
    items, read = _items(), {}
    assert review_notes.mark_read(items, {"a"}, read, "2026-11-28T11:30+09:00") == 1
    assert [x["id"] for x in review_notes.unread(items, read)] == ["b"]
    assert review_notes.mark_read(items, {"a"}, read, "later") == 0   # 두 번 표시하지 않는다
    next(x for x in items if x["id"] == "a")["notes"].append({"at": "2026-11-28T03:00:00Z", "text": "하나 더", "bucket": "", "reason": ""})
    assert sorted(x["id"] for x in review_notes.unread(items, read)) == ["a", "b"]


def test_read_file_roundtrip(tmp_path):
    p = str(tmp_path / "r" / "notes_read.json")
    assert review_notes.load_read(p) == {"read": {}}
    review_notes.save_read({"read": {"x|t": {"read_at": "now"}}}, p)
    assert review_notes.load_read(p)["read"] == {"x|t": {"read_at": "now"}}
