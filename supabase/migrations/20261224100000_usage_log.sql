-- 이용 기록 + 로그인 권유 창 숫자 + 자동 접속으로 보고 뺀 수 (2026-12-23 운영자
--   «재방문 카운트는 로그인 사용자 계정으로 하면 되고. 가급적 로그인을 유도하고. 머문 시간이나 검색어 같은것도 로그로 남기고»,
--   «로봇이 들어오면 감지해서 통계에서 빼자»).
-- ※ 운영자 검토 뒤 적용한다(작성 세션은 적용하지 않음). 적용 전에 아래 usage_log_start() 의 날짜를
--   frontend/src/lib/privacyVersion.ts 의 POLICY_EFFECTIVE(처리방침 새 판 시행일 = 안내 배포일 + 7일)와 같게 맞춘다.
--
-- 시행일 막기: A 회원 방문(touch_member_day, 회원별 날짜·초)만 한국 날짜가 usage_log_start() 보다 앞이면 아무것도 하지 않는다.
--   브라우저(lib/track)와 서버 길(/api/track)도 같은 날로 막는다.
--   B 머문 시간·C 검색어·로그인 권유 창 숫자·뺀 수는 계정과 잇지 않는 날짜별 합계라 막지 않는다 — 적용·배포하는 날부터 센다(2026-12-23 운영자 결정).
--
--   member_days         A 회원 방문: 회원·날짜마다 한 줄, 그날 화면을 본 초. 어느 화면인지·IP 는 없다. 탈퇴(auth.users 삭제) 때 함께 지워짐(ON DELETE CASCADE).
--                       13개월 지나면 usage_log_cleanup() 이 지운다
--   event_dwell_daily   B 행사 화면에 머문 시간 구간별 숫자(행사·날짜·구간·n). 계정과 잇지 않는다. 행사가 지워지면 함께 지워짐
--   search_terms_daily  C 검색어 날짜별 숫자(날짜·말·지역·n·결과 0건 n). 계정과 잇지 않는다. 90일 지나면 usage_log_cleanup() 이 지운다
--   login_prompt_daily  로그인 권유 창: 보임·카카오 누름·구글 누름·닫음 날짜별 숫자. 사람과 잇지 않는다
--   site_filter_daily   자동 접속으로 보고 뺀 수: 로봇 이름(bot_ua)·5초 안에 행동 없이 나감(left_fast) 날짜별 숫자. 사람과 잇지 않는다.
--                       기록이 아니라 거른 수다
--
-- 읽기: 관리자만(is_admin). 쓰기: 아래 SECURITY DEFINER 함수로만(직접 쓰기 정책 없음 + 권한 회수). 관리자 접속은 세지 않는다.
-- 나라(국내만)·로봇 이름은 서버 길(/api/track)이 거른다. 함수는 누구나 부를 수 있어 일부러 부풀리는 것은 막지 못한다(근사치).
-- 커넥터 확인 창이 뜨지 않게 DROP 없이 쓴다(정책은 없을 때만 만든다).
-- 되돌리기(운영자가 db_sql.py 로): DROP FUNCTION public.touch_member_day(integer), public.count_event_dwell(uuid, text),
--   public.count_search(text, text, integer), public.count_login_prompt(text), public.count_filtered(text), public.usage_log_cleanup(),
--   public._search_term_clean(text), public.usage_log_open(), public.usage_log_start();
--   DROP TABLE public.member_days, public.event_dwell_daily, public.search_terms_daily, public.login_prompt_daily, public.site_filter_daily;

-- ---------- 시행일 ----------
CREATE OR REPLACE FUNCTION public.usage_log_start()
RETURNS date
LANGUAGE sql
IMMUTABLE
AS $$ SELECT date '2026-12-31' $$;   -- ← POLICY_EFFECTIVE 와 같은 날

CREATE OR REPLACE FUNCTION public.usage_log_open()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$ SELECT (now() AT TIME ZONE 'Asia/Seoul')::date >= public.usage_log_start() $$;

-- ---------- A. 회원 방문 ----------
CREATE TABLE IF NOT EXISTS public.member_days (
    user_id        uuid    NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    day            date    NOT NULL,
    active_seconds integer NOT NULL DEFAULT 0 CHECK (active_seconds BETWEEN 0 AND 86400),
    PRIMARY KEY (user_id, day)
);
CREATE INDEX IF NOT EXISTS member_days_day_idx ON public.member_days (day);

ALTER TABLE public.member_days ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.member_days FROM anon, authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'member_days' AND policyname = 'Admin read member days') THEN
        CREATE POLICY "Admin read member days" ON public.member_days
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

-- 본인(auth.uid)의 오늘(한국 날짜) 줄에 초를 더한다. 남의 id 는 받지 않는다. 한 번에 4시간, 하루 24시간까지
CREATE OR REPLACE FUNCTION public.touch_member_day(p_seconds integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    uid uuid := auth.uid();
    s integer := LEAST(GREATEST(coalesce(p_seconds, 0), 0), 14400);
BEGIN
    IF uid IS NULL THEN RETURN; END IF;
    IF NOT public.usage_log_open() THEN RETURN; END IF;   -- 처리방침 새 판 시행일 전에는 아무것도 하지 않는다
    IF public.is_admin() THEN RETURN; END IF;             -- 운영자는 세지 않는다
    INSERT INTO public.member_days (user_id, day, active_seconds)
    VALUES (uid, (now() AT TIME ZONE 'Asia/Seoul')::date, s)
    ON CONFLICT (user_id, day) DO UPDATE
        SET active_seconds = LEAST(public.member_days.active_seconds + EXCLUDED.active_seconds, 86400);
END;
$$;

REVOKE ALL ON FUNCTION public.touch_member_day(integer) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.touch_member_day(integer) TO authenticated;

-- ---------- B. 행사 화면에 머문 시간 ----------
CREATE TABLE IF NOT EXISTS public.event_dwell_daily (
    event_id uuid    NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
    day      date    NOT NULL,
    bucket   text    NOT NULL CHECK (bucket IN ('lt10', '10_29', '30_119', 'ge120')),
    n        integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (event_id, day, bucket)
);
CREATE INDEX IF NOT EXISTS event_dwell_daily_day_idx ON public.event_dwell_daily (day);

ALTER TABLE public.event_dwell_daily ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.event_dwell_daily FROM anon, authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'event_dwell_daily' AND policyname = 'Admin read event dwell') THEN
        CREATE POLICY "Admin read event dwell" ON public.event_dwell_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.count_event_dwell(p_event uuid, p_bucket text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_bucket NOT IN ('lt10', '10_29', '30_119', 'ge120') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.events WHERE id = p_event AND status = 'PUBLISHED') THEN RETURN; END IF;
    INSERT INTO public.event_dwell_daily (event_id, day, bucket, n)
    VALUES (p_event, (now() AT TIME ZONE 'Asia/Seoul')::date, p_bucket, 1)
    ON CONFLICT (event_id, day, bucket) DO UPDATE SET n = public.event_dwell_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_event_dwell(uuid, text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_event_dwell(uuid, text) TO anon, authenticated;

-- ---------- C. 검색어 ----------
CREATE TABLE IF NOT EXISTS public.search_terms_daily (
    day    date    NOT NULL,
    term   text    NOT NULL CHECK (char_length(term) BETWEEN 1 AND 40),
    region text    NOT NULL DEFAULT '',
    n      integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    zero_n integer NOT NULL DEFAULT 0 CHECK (zero_n >= 0),
    PRIMARY KEY (day, term, region)
);

ALTER TABLE public.search_terms_daily ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.search_terms_daily FROM anon, authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'search_terms_daily' AND policyname = 'Admin read search terms') THEN
        CREATE POLICY "Admin read search terms" ON public.search_terms_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

-- 검색어 정리(lib/usageRules cleanSearchTerm 과 같은 규칙). 저장하면 안 되는 말이면 NULL:
--   이메일 모양, 숫자가 7자리 이상 이어진 것(빈칸·-·.·괄호·/ 를 빼고 셈), 인터넷 주소(http·www.),
--   집 주소 모양(한글 낱말이 대로·로·길·동·리로 끝나고 바로 번지 숫자: «가야로 12», «봉황동 34-5»)
CREATE OR REPLACE FUNCTION public._search_term_clean(v text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    WITH t AS (SELECT lower(btrim(regexp_replace(coalesce(v, ''), '\s+', ' ', 'g'))) AS s)
    SELECT CASE
        WHEN s = '' THEN NULL
        WHEN s ~ '[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+' THEN NULL
        WHEN regexp_replace(s, '[[:space:].()/-]', '', 'g') ~ '[0-9]{7,}' THEN NULL
        WHEN s ~ '(https?:|www\.|://)' THEN NULL
        WHEN s ~ '[가-힣]+(대로|로|길|동|리) ?[0-9]{1,5}' THEN NULL
        ELSE nullif(btrim(left(s, 40)), '')
    END
    FROM t
$$;

CREATE OR REPLACE FUNCTION public.count_search(p_term text, p_region text, p_results integer)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    d date := (now() AT TIME ZONE 'Asia/Seoul')::date;
    t text := public._search_term_clean(p_term);
    r text := left(regexp_replace(coalesce(p_region, ''), '[^가-힣a-zA-Z0-9,·]', '', 'g'), 30);
    z integer := CASE WHEN coalesce(p_results, 0) = 0 THEN 1 ELSE 0 END;
BEGIN
    IF t IS NULL THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;
    -- 하루 새 (검색어, 지역) 조합은 300개까지만(장난 방지, count_utm 의 200 과 같은 방식)
    IF NOT EXISTS (SELECT 1 FROM public.search_terms_daily WHERE day = d AND term = t AND region = r)
       AND (SELECT count(*) FROM public.search_terms_daily WHERE day = d) >= 300 THEN
        RETURN;
    END IF;
    INSERT INTO public.search_terms_daily (day, term, region, n, zero_n)
    VALUES (d, t, r, 1, z)
    ON CONFLICT (day, term, region) DO UPDATE
        SET n = public.search_terms_daily.n + 1, zero_n = public.search_terms_daily.zero_n + EXCLUDED.zero_n;
END;
$$;

REVOKE ALL ON FUNCTION public.count_search(text, text, integer) FROM public;
GRANT EXECUTE ON FUNCTION public.count_search(text, text, integer) TO anon, authenticated;

-- ---------- 로그인 권유 창 ----------
CREATE TABLE IF NOT EXISTS public.login_prompt_daily (
    day  date    NOT NULL,
    kind text    NOT NULL CHECK (kind IN ('shown', 'kakao', 'google', 'close')),
    n    integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, kind)
);

ALTER TABLE public.login_prompt_daily ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.login_prompt_daily FROM anon, authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'login_prompt_daily' AND policyname = 'Admin read login prompt') THEN
        CREATE POLICY "Admin read login prompt" ON public.login_prompt_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.count_login_prompt(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_kind NOT IN ('shown', 'kakao', 'google', 'close') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;
    INSERT INTO public.login_prompt_daily (day, kind, n)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, p_kind, 1)
    ON CONFLICT (day, kind) DO UPDATE SET n = public.login_prompt_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_login_prompt(text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_login_prompt(text) TO anon, authenticated;

-- ---------- 자동 접속으로 보고 뺀 수 ----------
CREATE TABLE IF NOT EXISTS public.site_filter_daily (
    day  date    NOT NULL,
    kind text    NOT NULL CHECK (kind IN ('bot_ua', 'left_fast')),
    n    integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, kind)
);

ALTER TABLE public.site_filter_daily ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.site_filter_daily FROM anon, authenticated;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'site_filter_daily' AND policyname = 'Admin read site filter') THEN
        CREATE POLICY "Admin read site filter" ON public.site_filter_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.count_filtered(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_kind NOT IN ('bot_ua', 'left_fast') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;
    INSERT INTO public.site_filter_daily (day, kind, n)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, p_kind, 1)
    ON CONFLICT (day, kind) DO UPDATE SET n = public.site_filter_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_filtered(text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_filtered(text) TO anon, authenticated;

-- ---------- 보관 기한 정리 (정기 호출은 운영자가 붙인다) ----------
-- 회원 방문 13개월, 검색어 90일. 지운 줄 수를 돌려준다
CREATE OR REPLACE FUNCTION public.usage_log_cleanup()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
    a integer;
    c integer;
BEGIN
    DELETE FROM public.member_days WHERE day < (today - interval '13 months')::date;
    GET DIAGNOSTICS a = ROW_COUNT;
    DELETE FROM public.search_terms_daily WHERE day < today - 90;
    GET DIAGNOSTICS c = ROW_COUNT;
    RETURN jsonb_build_object('member_days', a, 'search_terms_daily', c, 'at', now());
END;
$$;

REVOKE ALL ON FUNCTION public.usage_log_cleanup() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usage_log_cleanup() TO service_role;
