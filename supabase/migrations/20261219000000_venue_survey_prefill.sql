-- 공간 설문 v2 (2026-12-19): 사전조사 값(피카가 미리 찾은 답)을 초대 줄에 둔다.
-- 설계: docs/partner/venue_survey_confirm_design_2026-12-18.md 6절. 값은 collector/tools/venue_prefill_load.py 가 넣는다.
-- 표는 관리자만 읽는다(정책 venue_survey_invites_admin) — 공개 설문(get_venue_survey)은 아직 이 칸을 내보내지 않는다.
-- 관리자 미리보기(/venue-survey/preview)가 표본 공간 7곳의 값을 읽어 «개요 한 장»을 채운다.
alter table public.venue_survey_invites add column if not exists prefill jsonb;
comment on column public.venue_survey_invites.prefill is '공간 설문 v2 사전조사 값 {칸: {value, kind, source_url, source_date, …}} — 관리자만 읽음';
