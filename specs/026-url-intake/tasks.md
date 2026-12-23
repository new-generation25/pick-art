# Tasks: 새 행사는 주소만 (specs/026)

- [X] T001 DB: `supabase/migrations/20261129050000_event_url_requests.sql` — 요청 표·RLS(관리자 읽기·대기로 넣기·취소), next_run_slot(10:00·16:00), url_requests_run_now(바로 실행·다시 시도)
- [X] T002 수집기 도구 `collector/tools/url_requests.py` (--pending / --save / --fail) + 시험 `collector/tests/test_url_requests.py`(5개)
- [X] T003 지시문 `collector/prompts/url_requests.md`
- [X] T004 화면 `frontend/src/app/admin/events/new/page.tsx` — 주소 한 칸·맡기기·바로 실행·맡긴 주소 목록(다시 시도·취소), 제보 연결(?report=&url=&title=…) 유지
- [X] T005 로컬 운영 빌드 확인(가짜 관리자, 쓰기는 가짜 응답): 넣는 값·바로 실행 호출·틀린 주소 막기·가로 넘침 0
- [X] T006 (배포 때) 운영 DB 에 마이그레이션 적용 · main 배포 — 12/23 점검: `event_url_requests` 표와 «바로 실행»(`/api/admin/url-requests/run`)이 운영에 있음
- [X] T007 (대체됨) 예약작업 «피카 주소 요청 처리» 대신 관리자 «바로 실행» 버튼과 1회차 «코멘트»(새 행사 주소 요청 처리)가 맡는다 — 예약작업은 만들지 않았다(12/23 점검)
- [X] T008 (배포 뒤) 실제 주소로 맡기기 → 바로 실행 — 12/23 기준 처리 완료(done) 3건
