"""화이트리스트 매칭: 인스타그램처럼 여러 계정이 한 도메인을 쓰는 곳에서는 계정이 같아야 맞는다
(2026-11-28 운영자 「화이트리스트 매칭 버그 고쳐」 — 수집 로그에서 모든 인스타 글이 @sunmom.life 로 맞춰졌다)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from whitelist_match import match_whitelist  # noqa: E402

WL = [
    {"type": "instagram", "value": "https://www.instagram.com/sunmom.life/", "auto_publish": False},
    {"type": "instagram", "value": "https://www.instagram.com/centumarthall/", "auto_publish": False},
    {"type": "blog", "value": "https://blog.naver.com/abc_theater", "auto_publish": False},
    {"type": "website", "value": "https://bscf.or.kr/", "auto_publish": False},
    {"type": "website", "value": "https://www.sejongpac.or.kr/portal/performance/show01_01.do", "auto_publish": False},
    {"type": "kopis", "value": "PF123456", "auto_publish": False},
]


def val(m):
    return m["value"] if m else None


def test_instagram_post_matches_its_own_account():
    m = match_whitelist(WL, "ig_DgP3eDRE2Bu_0", "https://www.instagram.com/p/DgP3eDRE2Bu/", account="centumarthall")
    assert val(m) == "https://www.instagram.com/centumarthall/"


def test_instagram_post_of_unlisted_account_matches_nothing():
    m = match_whitelist(WL, "ig_x_0", "https://www.instagram.com/p/x/", account="vivaacell_chamber_hall")
    assert m is None


def test_instagram_post_without_account_matches_nothing():
    assert match_whitelist(WL, "ig_x_0", "https://www.instagram.com/p/x/") is None


def test_instagram_profile_url_matches_by_handle_case_insensitive():
    m = match_whitelist(WL, None, "https://instagram.com/SunMom.Life/reels/")
    assert val(m) == "https://www.instagram.com/sunmom.life/"


def test_naver_blog_matches_blog_id_not_whole_domain():
    assert val(match_whitelist(WL, "b1", "https://m.blog.naver.com/abc_theater/2240001")) == "https://blog.naver.com/abc_theater"
    assert match_whitelist(WL, "b2", "https://blog.naver.com/someone_else/2240002") is None


def test_site_domain_matches_with_or_without_www_and_subdomain():
    assert val(match_whitelist(WL, "1", "https://www.bscf.or.kr/board/view?id=1")) == "https://bscf.or.kr/"
    assert val(match_whitelist(WL, "2", "https://news.bscf.or.kr/a")) == "https://bscf.or.kr/"


def test_shared_path_segment_on_another_domain_does_not_match():
    # 예전 「경로 조각」 매칭은 portal·performance 같은 조각만 같아도 다른 사이트를 맞췄다
    assert match_whitelist(WL, "9", "https://www.other.go.kr/portal/performance/list.do") is None


def test_lookalike_domain_does_not_match():
    assert match_whitelist(WL, "3", "https://notbscf.or.kr/x") is None


def test_exact_source_id_still_matches():
    assert val(match_whitelist(WL, "PF123456", "https://www.kopis.or.kr/por/db/pblprfr/pblprfrView.do?mt20Id=PF123456")) == "PF123456"
