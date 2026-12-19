-- 공간 설문 링크 토큰 22자 → 6자 (2026-12-19 운영자 «6자로» — 길이별 맞히기 위험을 본 뒤 정함)
-- 이 파일: 표 제약·외래키를 바꾸고, 지금 있는 토큰(대상 158·셀프·시험)을 모두 6자 새 값으로 바꾼다.
--   연 곳 0곳(대상 opened_at 모두 null, 12/19 확인)이라 옛 링크가 퍼진 곳은 없다.
--   주의: 주소 검사({22,64} → {6,64})가 배포되기 전에는 6자 링크가 «잘못된 링크»로 열린다 → 배포 전 발송 금지.
-- 셀프 등록 6자 토큰은 v2 저장 함수(20261219190000 submit_venue_survey_v2)가 만든다. v1 submit 은 공개 전환 뒤 쓰지 않는다.

-- 1. 길이 제약 22 → 6
ALTER TABLE public.venue_survey_invites DROP CONSTRAINT IF EXISTS venue_survey_invites_token_check;
ALTER TABLE public.venue_survey_invites ADD CONSTRAINT venue_survey_invites_token_check CHECK (char_length(token) >= 6);

-- 2. 응답 표가 토큰을 따라 바뀌게(ON UPDATE CASCADE)
ALTER TABLE public.venue_surveys DROP CONSTRAINT IF EXISTS venue_surveys_invite_token_fkey;
ALTER TABLE public.venue_surveys ADD CONSTRAINT venue_surveys_invite_token_fkey
    FOREIGN KEY (invite_token) REFERENCES public.venue_survey_invites(token) ON DELETE CASCADE ON UPDATE CASCADE;

-- 3. 겹치지 않는 6자 토큰(base64url 글자: A-Z a-z 0-9 - _). 64^6 ≈ 687억 가지
CREATE OR REPLACE FUNCTION public._venue_survey_new_token()
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $$
DECLARE t text;
BEGIN
    LOOP
        t := substr(translate(encode(extensions.gen_random_bytes(6), 'base64'), '+/', '-_'), 1, 6);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.venue_survey_invites WHERE token = t);
    END LOOP;
    RETURN t;
END $$;
REVOKE ALL ON FUNCTION public._venue_survey_new_token() FROM PUBLIC, anon, authenticated;

-- 4. 지금 있는 22자 이상 토큰을 모두 6자로
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT token FROM public.venue_survey_invites WHERE char_length(token) <> 6 LOOP
        UPDATE public.venue_survey_invites SET token = public._venue_survey_new_token() WHERE token = r.token;
    END LOOP;
END $$;
