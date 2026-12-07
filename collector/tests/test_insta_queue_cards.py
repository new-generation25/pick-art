"""insta_queue.card_files: 날짜 폴더에 여러 행사 카드가 섞여 있어도 그 행사 카드만 고른다 (12/7 한 줄에 70장 올라간 일)"""
import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "tools"))
import insta_queue as iq  # noqa: E402


def _make(tmp_path, names):
    jd = tmp_path / "jpeg_for_api"
    jd.mkdir()
    for n in names:
        (jd / n).write_bytes(b"x")
    return str(tmp_path)


def test_mixed_folder_picks_only_slug(tmp_path):
    names = [f"{s}_{i:02d}.jpg" for s in ("a1_hehuang", "n3_romance", "n1_anjeon") for i in range(1, 8)]
    d = _make(tmp_path, names + ["n3_romance_story.jpg"])
    got = [os.path.basename(f) for f in iq.card_files(d, "n3_romance")]
    assert got == [f"n3_romance_{i:02d}.jpg" for i in range(1, 8)]


def test_single_event_folder_without_prefix(tmp_path):
    d = _make(tmp_path, [f"{i:02d}.jpg" for i in range(1, 8)])
    assert len(iq.card_files(d, "x1_whatever")) == 7


def test_mixed_folder_without_match_refuses(tmp_path):
    d = _make(tmp_path, ["a1_x_01.jpg", "b1_y_01.jpg"])
    with pytest.raises(ValueError):
        iq.card_files(d, "c1_z")


def test_missing_folder(tmp_path):
    assert iq.card_files(str(tmp_path), "a1") == []
