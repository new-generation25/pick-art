# Tasks: 공개 판단 «자동판단» (specs/025)

- [x] T001 DB: `auto_judge_requests` 테이블·RLS·유일 부분 인덱스 (apply_migration, `supabase/migrations/` 에도 같은 SQL)
- [x] T002 수집기: `collector/tools/auto_judge.py` (--pending · --save · --fail · --undo)
- [x] T003 테스트: `collector/tests/test_auto_judge.py`
- [x] T004 지시문: `collector/prompts/auto_judge.md` (공개 기준·순서·결정 JSON 모양)
- [x] T005 화면: `frontend/src/app/admin/inbox/AutoJudge.tsx` + `page.tsx` 끼워 넣기
- [x] T006 화면: `JudgeCard.tsx` 에 자동판단 한 줄
- [x] T007 `npx tsc --noEmit`·eslint 통과 (브라우저 확인은 배포 뒤 — 로컬 로그인은 운영으로 넘어감)
- [x] T008 예약작업 `pick-art-auto-judge` 등록(30분마다)
- [x] T009 실제 요청 1건 → 지시문대로 판단 → DB 에서 결정·이유 확인 (SC-001~003)
- [ ] T010 커밋 · 배포 요청(«피카 앱 개선» 세션)
