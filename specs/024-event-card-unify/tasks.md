# Tasks: 관리자 행사 카드 한 규격 · 누르면 자세히 보기

**Input**: [spec.md](spec.md), [plan.md](plan.md)

## Phase 1: Foundational

- [X] T001 공통 카드 틀 만들기: JudgeCard 의 모양(포스터 96×120, 칸 순서, 아래 줄 «원문 열기»·«자세히»+actions)을 그대로 옮긴 `frontend/src/components/admin/AdminEventCard.tsx`
- [X] T002 `frontend/src/app/admin/inbox/JudgeCard.tsx` 를 T001 틀을 쓰는 껍데기로 바꾸기(공개 판단 화면 결과 모양 같게, DateFields 유지)
- [X] T003 행사 자세히 보기 창 `frontend/src/components/admin/AdminEventDetail.tsx`: 큰 포스터, 제목, 기간, 지역·장소, 갈래·근거, 요금, 출처, 원본 주소(새 탭), 소개 전체, 숨김 정보, «공개 화면에서 보기»(같은 탭), 처리 단추 자리

## Phase 2: User Story 1·2 — 카드 + 자세히 보기 (P1)

- [X] T004 [US1] `frontend/src/app/admin/events/page.tsx` 한 줄 목록 → 카드(공개: 고치기·숨김, 숨김: 되돌리기, 숨김 이유 칸은 카드 안에 펼침), «보기» 새 탭 링크 삭제
- [X] T005 [US2] 같은 파일: 카드를 누르면 T003 창, 창 안 단추(고치기·숨김·되돌리기)가 목록에 바로 반영
- [X] T006 [US1] `frontend/src/components/admin/GenrePending.tsx` 한 줄 목록 → 카드(근거 = 이유 자리, 오른쪽 = 세부 갈래 고르기), 제목 `target="_blank"` 삭제, 읽는 칸 늘리기
- [X] T007 [US2] 같은 파일: 카드를 누르면 T003 창, 창 안 세부 갈래 고르기 → 저장 뒤 창 닫고 목록에서 빠짐

## Phase 3: User Story 3 (P3)

- [X] T008 [US3] T003 창의 «공개 화면에서 보기»는 같은 탭(`/events/<id>`), 공개 중인 행사만

## Phase 4: 확인

- [X] T009 `npx tsc --noEmit`
- [X] T010 로컬 운영 빌드 + 가짜 관리자 세션: 375·1280에서 세 화면 카드 캡처(SC-001), 세부 갈래 카드 열고 닫기 탭 수·스크롤(SC-002·003), 가로 넘침·오류(SC-004)
- [X] T011 캡처·README 를 `docs/design/event_card_unify_2026-11-29/` 에 두고 커밋
