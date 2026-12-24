-- 공간 설문 제출 거절 기록 (2026-12-24 운영자 «경고 만들어»).
-- 12/23 23:11~12/24 17:44 에 설문 1부가 21번 거절됐는데(unknown_item:c_phone_public) 운영자에게 보이는 자리가 없어 20시간 뒤에야 알았다.
-- submit_venue_survey_v2 는 거절할 때 예외로 전부 되돌리므로 그 안에서는 기록을 남길 수 없다 → 화면(SurveyLiveV2)이 거절을 받으면 이 함수를 따로 부른다.
-- 남기는 것: 날짜·몇 부·까닭·문항 id·횟수·처음과 마지막 시각. 적은 답·링크 토큰·공간 이름·IP 는 받지도 남기지도 않는다.
-- 읽기: 관리자만. 쓰기: 아래 함수로만. 함수는 누구나 부를 수 있어 일부러 부풀리는 것은 막지 못한다(근사치, count_* 함수들과 같다).
-- 되돌리기(운영자가 db_sql.py 로): DROP FUNCTION public.log_venue_survey_reject(integer, text, text); DROP TABLE public.venue_survey_rejects_daily;
CREATE TABLE IF NOT EXISTS public.venue_survey_rejects_daily (
    day      date        NOT NULL,
    part     smallint    NOT NULL CHECK (part IN (1, 2)),
    code     text        NOT NULL CHECK (code ~ '^[a-z0-9_]{1,40}$'),
    item     text        NOT NULL DEFAULT '' CHECK (item ~ '^[a-z0-9_]{0,40}$'),
    n        integer     NOT NULL DEFAULT 1 CHECK (n >= 1),
    first_at timestamptz NOT NULL DEFAULT now(),
    last_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (day, part, code, item)
);
ALTER TABLE public.venue_survey_rejects_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.venue_survey_rejects_daily FROM anon, authenticated;
GRANT SELECT ON public.venue_survey_rejects_daily TO authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'venue_survey_rejects_daily' AND policyname = 'Admin read survey rejects') THEN
        CREATE POLICY "Admin read survey rejects" ON public.venue_survey_rejects_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

-- 까닭(code)은 submit_venue_survey_v2 가 내는 것만 그대로 두고 나머지는 other. 문항 id 는 문항이 붙는 까닭에만 남긴다(other 는 오류 번호 10자까지).
-- 하루 새 조합이 50개를 넘으면(장난) 버리지 않고 문항을 비운 같은 까닭의 줄에 더한다 — 진짜 거절이 빠지지 않게
CREATE OR REPLACE FUNCTION public.log_venue_survey_reject(p_part integer, p_code text, p_item text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    d date := (now() AT TIME ZONE 'Asia/Seoul')::date;
    c text := lower(coalesce(p_code, ''));
    i text := lower(coalesce(p_item, ''));
BEGIN
    IF p_part IS NULL OR p_part NOT IN (1, 2) THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;   -- 운영자가 시험하다 난 거절은 세지 않는다
    IF c NOT IN ('unknown_item', 'bad_value', 'too_long', 'not_supported', 'bad_answers', 'bad_confirm', 'bad_part', 'bad_photos', 'bad_insta',
                 'type_required', 'respondent_required', 'contact_required', 'consent_required', 'venue_name_required', 'venue_address_required',
                 'part1_first', 'invalid_token', 'daily_limit') THEN
        c := 'other';
    END IF;
    IF i !~ '^[a-z0-9_]{0,40}$' OR NOT (c IN ('unknown_item', 'bad_value', 'too_long', 'not_supported') OR (c = 'other' AND char_length(i) <= 10)) THEN
        i := '';
    END IF;
    IF i <> '' AND NOT EXISTS (SELECT 1 FROM public.venue_survey_rejects_daily WHERE day = d AND part = p_part AND code = c AND item = i)
       AND (SELECT count(*) FROM public.venue_survey_rejects_daily WHERE day = d AND item <> '') >= 50 THEN
        i := '';
    END IF;
    INSERT INTO public.venue_survey_rejects_daily (day, part, code, item) VALUES (d, p_part, c, i)
    ON CONFLICT (day, part, code, item) DO UPDATE
        SET n = LEAST(public.venue_survey_rejects_daily.n + 1, 1000000), last_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.log_venue_survey_reject(integer, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.log_venue_survey_reject(integer, text, text) TO anon, authenticated;
