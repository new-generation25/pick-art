# _attic — 지금 정기 실행에 쓰지 않는 수집기 스크립트 (2026-11-26 R4)

specs/003-ops-automation R4, 목록·근거: docs/plan/cleanup_lists_2026-11-26.md (운영자 «추천대로 해» 11/26).
지우지 않고 옮기기만 했다. 예전 점검·디버그용 일회성 스크립트다.

- `danger/` : DB 행을 지우거나 쓰거나 권한 정책을 바꾸는 스크립트(인자 확인·dry-run 없음). 특히 `init_db.py`는 RLS를 `USING (true)`로 연다. 실행하지 않는다.
- 다시 돌려야 하면 collector 폴더에서 `PYTHONPATH=. python _attic/<파일>.py` (database 등을 collector/에서 import한다).
- `insta_scraper.py`·`fb_scraper_service.py`: main.py가 import만 하고 쓰지 않던 옛 수집기(이번에 import 줄을 지움).
