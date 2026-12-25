"""이용 기록 보관 기한 정리 (처리방침: 검색어 90일, 회원 방문 13개월, 휴대폰 알림 보낸 기록 20일).

DB 함수 public.usage_log_cleanup()(supabase/migrations/20261225250000_push_sent_cleanup.sql)을 부른다. service_role 만 부를 수 있다.
정기 수집(main.py --once)이 회차마다 부른다. 지운 줄 수를 한 줄로 남긴다.

사용(collector 폴더): PYTHONIOENCODING=utf-8 python tools/usage_log_cleanup.py   — 마지막 줄이 한 줄 요약
"""
import os
import sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
os.chdir(HERE)
from dotenv import load_dotenv  # noqa: E402
load_dotenv(".env.local")
from database import Database  # noqa: E402


def main():
    r = Database().supabase.rpc("usage_log_cleanup", {}).execute().data or {}
    print(f"회원 방문 {r.get('member_days', 0)}줄·검색어 {r.get('search_terms_daily', 0)}줄·알림 보낸 기록 {r.get('push_sent', 0)}줄 지움(보관 기한 지난 것)")


if __name__ == "__main__":
    main()
