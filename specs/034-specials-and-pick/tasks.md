# 작업 목록: 특집 페이지와 골라 줘 (034)

## 1단계 — 연말 특집 (US1, 단독 배포)
- [X] T001 [US1] 특집 규칙 시험 `frontend/src/lib/__tests__/specials.test.mjs`
- [X] T002 [US1] 특집 규칙 `frontend/src/lib/specials.ts`
- [X] T003 [US1] 숫자 종류 `frontend/src/lib/usageRules.ts`, `frontend/src/app/api/track/route.ts`, `supabase/migrations/20261224220000_special_pick_counts.sql`
- [X] T004 [US1] 화면 `frontend/src/app/special/[slug]/page.tsx`, `frontend/src/components/special/`
- [X] T005 [US1] 홈 카드 줄 `frontend/src/components/HomeFeed.tsx`
- [X] T006 [US1] 사이트맵, 공유 그림 `frontend/public/og/`
- [X] T007 [US1] 관리자 «현황» 숫자 `frontend/src/components/admin/`

## 2단계 — 골라 줘 (US2)
- [ ] T008 [US2] 고르기 시험(24조합·끝난 행사·같은 장소) `frontend/src/lib/__tests__/pick.test.mjs`
- [ ] T009 [US2] 고르기 규칙 `frontend/src/lib/pick.ts`
- [ ] T010 [US2] 공간 목록 함수 `supabase/migrations/20261224230000_public_stage_venues.sql`, 공간의 말 `frontend/src/lib/stageVenues.ts`와 시험
- [ ] T011 [US2] 화면 `frontend/src/app/pick/page.tsx`, 홈 골라 줘 칸, 방문 통계에서 조건 빼기

## 3단계 — 처음 가는 작은 무대 (US3)
- [ ] T012 [US3] 화면과 홈 카드

## 마무리
- [ ] T013 tsc, eslint, 전체 시험, 실제 자료 24조합, 375px 캡처
- [ ] T014 검토와 고침
