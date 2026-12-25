# 작업 목록: 공간 고치기 (036)

## 1단계 — 바탕 (모든 이야기에 필요)
- [X] T001 DB 규칙 시험 `supabase/tests/space_edit.mjs`
- [X] T002 표·함수·규칙 `supabase/migrations/20261225200000_space_edit.sql`
- [X] T003 칸 합치기·기준 날짜 시험 `frontend/src/lib/__tests__/spaceEdit.test.mjs`
- [X] T004 칸 합치기 `frontend/src/lib/venuePublic.ts`, 칸 규칙 `frontend/src/lib/spaceEdit.ts`
- [X] T005 읽기와 캐시 `frontend/src/lib/venueProfileServer.ts`, `frontend/src/lib/publicCache.ts`, `frontend/src/app/api/space/refresh/route.ts`

## 2단계 — 고치기 (US1)
- [X] T006 [US1] 화면 `frontend/src/app/venues/[id]/edit/page.tsx`, `frontend/src/components/space-edit/`
- [X] T007 [US1] 로그인에서 돌아오기 `frontend/src/lib/loginFlow.ts`

## 3단계 — 등록 안내 (US2)
- [X] T008 [US2] 확인 링크 화면(12/25 T017에서 없앰)

## 4단계 — 관리자 (US3)
- [X] T009 [US3] «고치기» 보기 `frontend/src/components/admin/SpaceEditAdmin.tsx`, «살펴볼 것» `frontend/src/app/admin/venue-survey/page.tsx`
- [X] T010 [US3] 할 일 숫자 `frontend/src/lib/adminCounts.ts`

## 5단계 — 사진 (US4)
- [X] T011 [US4] 올리기·지우기·순서·입구 `frontend/src/components/space-edit/PhotoEditor.tsx`

## 6단계 — 입구와 처리방침
- [X] T012 입구 `frontend/src/components/venue/VenueProfilePage.tsx`
- [X] T013 처리방침 새 판·이전 판 `frontend/src/app/privacy/`, 시행일 `frontend/src/lib/privacyVersion.ts`

## 마무리
- [X] T014 tsc·eslint·전체 시험·빌드
- [X] T015 실제 브라우저(진짜 DB 함수, 가짜 자료): 390px에서 로그인부터 저장, 링크, 되돌리기
- [X] T016 독립 검토와 고침

## 7단계 — 처음 등록한 계정이 고친다 (12/25)
- [X] T017 규칙과 없앨 표·함수 `supabase/migrations/20261225230000_space_owner.sql`, 시험 `supabase/tests/space_edit.mjs`
- [X] T018 화면 `frontend/src/components/space-edit/SpaceGate.tsx`, 관리자 `frontend/src/components/admin/SpaceEditAdmin.tsx`, 협약 확인 창 `frontend/src/app/admin/partners/page.tsx`
- [X] T019 처리방침 문구 `frontend/src/app/privacy/page.tsx`
