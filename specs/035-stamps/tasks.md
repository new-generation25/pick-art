# 작업 목록: 우표첩 1단계 (035)

## 1단계 — 규칙과 시험
- [X] T001 규칙 시험 `frontend/src/lib/__tests__/stamps.test.mjs`
- [X] T002 규칙 `frontend/src/lib/stamps.ts`
- [X] T003 시행일·안내 띠 `frontend/src/lib/privacyVersion.ts`, `frontend/src/components/ui/PolicyNoticeBand.tsx`

## 2단계 — 기기 저장과 화면 (US1~US4)
- [X] T004 [US1] 저장소와 훅 `frontend/src/lib/stampStore.ts`
- [X] T005 [US1] 우표·창·붙이기 `frontend/src/components/stamps/`
- [X] T006 [US1] 행사 화면 칸과 «○○에서 했던 무대» `frontend/src/app/events/[id]/page.tsx`
- [X] T007 [US2] 우표첩·큰 우표 `frontend/src/app/stamps/page.tsx`, 공개 중 목록 `frontend/src/app/api/stamps/live/route.ts`
- [X] T008 [US3] 찾기와 직접 적기
- [X] T009 [US4] 올해 한 장 `frontend/src/components/stamps/YearCard.tsx`
- [X] T010 [US2] 들어가는 곳: 상단 단추, 내 정보

## 3단계 — 계정 저장 (US5)
- [X] T011 [US5] 표·규칙 `supabase/migrations/20261225100000_stamps.sql`과 규칙 시험
- [X] T012 [US5] 옮기기 시험 `stampSync.test.mjs`와 구현 `frontend/src/lib/stamps.ts`의 `moveStamps`
- [X] T013 [US5] 세 장 제한과 로그인 권유, 로그인 화면 한 줄
- [X] T014 [US5] 처리방침 새 판과 이전 판 `frontend/src/app/privacy/`

## 4단계 — 알림과 숫자 (US6)
- [X] T015 [US6] 찜한 전시 7일 전 `collector/tools/send_push.py`와 시험
- [X] T016 붙인 횟수, 관리자 «현황»

## 마무리
- [X] T017 tsc·eslint·전체 시험·빌드
- [X] T018 실제 브라우저: 붙이기 → 새로 고침, 시행일 전 요청 0, 375px 넘침 0
- [X] T019 독립 검토 두 건(데이터·화면)과 고침
- [X] T020 명세와 대조(converge): FR-001~015와 끝 조건 SC-001~007을 시험으로 확인. 배포할 때 STAMPS_REVISED·STAMPS_EFFECTIVE·stamps_start() 날짜를 배포일에 맞춘다

## 1단계에 더하기 — 공연 다음 날 알림 (US7, 12/25)
- [X] T021 [US7] 고르는 규칙과 시험 `collector/tools/send_push.py`, `collector/tests/test_send_push.py`
- [X] T022 [US7] 보낸 기록 종류 `supabase/migrations/20261225240000_push_show_after.sql`과 시험
- [X] T023 [US7] 처리방침·«내 정보»·관리자 이름표
- [ ] T024 [US7] 배포 뒤: DB에 적용한 다음 send_push.py 를 운영 폴더로 옮긴다. 1월 1일 뒤 첫 오후 회차의 보낸 수를 본다
