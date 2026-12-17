# 작업: 공간 안내 설문 페이지 (033-venue-survey)

## 1단계 준비
- [X] T001 문항 원본 복사: frontend/src/content/venue_survey_items.json (docs 원본과 같게)

## 2단계 바탕 (DB)
- [X] T002 표·함수·권한 마이그레이션: supabase/migrations/20261217120000_venue_survey.sql (2026-12-17 DB 적용)
- [X] T003 문항 검사 표 시드(94문항): 같은 마이그레이션 끝에 INSERT
- [X] T004 초대 158곳 시드: 같은 마이그레이션 끝 (collector/tools/venue_survey_seed.py 로 생성). 공간 표와 이어진 곳 64곳
- [X] T005 DB 함수 시험(anon 역할)
  - anon은 표를 직접 읽을 수 없다(0행).
  - 다음 13가지는 함수가 막는다: 모르는 id, 다른 부 문항, 보기 밖 값, 글 길이, 음수, 중복 선택, 고를 수 있는 개수, 사진, 동의 없음, 틀린 토큰, 토큰 없이 이름 없음, 1부 전 2부. 하루 20번 제한은 21번째부터 막힌다.
  - 연락처가 응답에 섞이지 않는다.

## 3단계 US1·US2 (1부·2부)
- [X] T006 [US1] 문항 로직: frontend/src/lib/venueSurvey.ts + __tests__/venueSurvey.test.mjs (8개 통과)
- [X] T007 [US1] 랜딩: frontend/src/components/venue-survey/Landing.tsx
- [X] T008 [US1] 설문 화면: frontend/src/components/venue-survey/SurveyApp.tsx
- [X] T009 [US1] 주소: frontend/src/app/venue-survey/page.tsx, [token]/page.tsx
- [X] T010 [US2] 1부 뒤 화면, 2부 이어 하기, 다시 열면 값 채우기

## 4단계 US3 (목록에 없는 공간)
- [X] T011 [US3] 「우리 공간도 답하기」: 이름·주소·인스타 칸을 받고, 새 토큰 주소로 바꾼다(history.replaceState).

## 5단계 US4 (관리자)
- [X] T012 [US4] frontend/src/components/admin/VenueSurveyAdmin.tsx + /admin/venues 「공간 설문」 탭(#survey)

## 6단계 마무리
- [X] T013 robots 막기와 noindex
- [X] T014 tsc와 시험 전체 통과(151개)
- [X] T015 끝 조건
  - DB 함수로 1부 → 다시 열기 → 2부 → 스스로 답하기를 확인했고, 시험 줄을 지웠다(12/17).
  - 운영자 「그대로 배포해」(12/17) → main 0196e24 배포. 운영 사이트에서 시험 토큰으로 확인했다:
    - 빈 1부 보내기 → 「필수 문항 17개」 안내
    - 1부 보내기 → 다시 열기: 값 유지, 연락처는 화면에 돌려주지 않고 필수에서 빠짐
    - 2부 보내기 → DB에 1부·2부 시각과 답 저장, 연락처는 답 칸 밖
    - /admin/venues#survey: 답 보기(공개·운영자만 표시) → 확인 → status confirmed·confirmed_by 기록
    - 시험 줄을 지웠다(초대 158, 답 0, hits 0).
