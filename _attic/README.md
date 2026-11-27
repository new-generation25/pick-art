# _attic — 지금 쓰지 않는 저장소 루트 파일 (2026-11-26 R5)

specs/003-ops-automation R5, 목록·근거: docs/plan/cleanup_lists_2026-11-26.md (운영자 «추천대로 해» 11/26). 지우지 않고 옮기기만 했다.

- 루트의 일회성 `.mjs`·`.sql`·`.py`·`.ts` 32개: 1~10월 DB 수정·더미 데이터용. 지금 스키마 기준은 `supabase/migrations/`.
  - `create_admin.mjs`·`setup_storage.mjs`는 새 환경을 꾸밀 때 다시 필요할 수 있다.
- `danger/` : 삭제 쿼리가 든 `clean_seed.sql`·`clear_inbox.py`. 실행하지 않는다.
- `docs/` : E: 경로 등 옛 구조를 적은 안내서 7개.
- `admin/` : 1월까지 쓰던 Streamlit 관리 화면(지금 관리 화면은 frontend `/admin`).
- `testsprite_tests/`·`frontend/testsprite_tests/`·`frontend/logs/` : 옛 자동 시험 도구 결과와 로그.

수집기 쪽 정리(R4)는 `collector/_attic/`에 따로 있다.
