-- 공간 설문 결과 화면(2026-12-23, 「출처·단체 › 공간 설문」)
-- 1) 설문 밖에서 받은 내용(DM 등) — 공간마다 [{label, value, source, at}]. 첫 자료: 모퉁이극장 12/23 DM 6건
ALTER TABLE public.venue_surveys ADD COLUMN IF NOT EXISTS extra jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.venue_surveys.extra IS '설문 밖에서 받은 내용 [{label, value, source, at}] — 관리자 «공간 설문 › 기타»에서 더한다';
-- 2) 설문 링크를 보낸 시각(콘텐츠 세션이 venue_survey_sent.json 의 101곳을 채운다), 페이지를 원하지 않는 공간의 사유
ALTER TABLE public.venue_survey_invites ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE public.venue_survey_invites ADD COLUMN IF NOT EXISTS no_page_note text;
COMMENT ON COLUMN public.venue_survey_invites.sent_at IS '설문 링크를 DM 으로 보낸 시각(응답률의 분모)';
COMMENT ON COLUMN public.venue_survey_invites.no_page_note IS '공간 페이지를 원하지 않는다고 답한 사유와 근거(예: 12/20 DM). 있으면 페이지를 만들지 않는다';
-- 읽기·쓰기는 기존 정책(venue_surveys_admin, venue_survey_invites_admin: is_admin())이 그대로 맡는다
