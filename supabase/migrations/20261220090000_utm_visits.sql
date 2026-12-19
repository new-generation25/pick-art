-- utm 유입 집계 (12/19 운영자 «utm 링크랑 스토리 링크 스티커는 콘텐츠 세션에 넘겨» → 집계는 앱 쪽).
-- Vercel Web Analytics 는 utm 기준 집계를 유료(Enterprise·Web Analytics Plus)에서만 준다(402 확인, 12/20).
-- 그래서 utm 이 붙은 주소로 처음 들어온 창 하나를 날짜·source·medium·campaign 별 숫자 하나로 센다.
-- 사람·기기·IP·쿠키는 남기지 않는다. 값은 소문자로, 글자·숫자·_-. 만 40자까지. 하루 새 조합은 200개까지만 받는다(장난 방지).
-- 커넥터 확인 창이 뜨지 않게 DROP 없이 쓴다(정책은 없을 때만 만든다).
CREATE TABLE IF NOT EXISTS public.utm_visits_daily (
    day      date NOT NULL,
    source   text NOT NULL,
    medium   text NOT NULL DEFAULT '',
    campaign text NOT NULL DEFAULT '',
    n        integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, source, medium, campaign)
);

ALTER TABLE public.utm_visits_daily ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'utm_visits_daily' AND policyname = 'Admin read utm visits') THEN
        CREATE POLICY "Admin read utm visits" ON public.utm_visits_daily
            FOR SELECT TO authenticated USING (public.is_admin());
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public._utm_clean(v text)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT left(regexp_replace(lower(coalesce(trim(v), '')), '[^a-z0-9가-힣_.-]', '', 'g'), 40)
$$;

CREATE OR REPLACE FUNCTION public.count_utm(p_source text, p_medium text, p_campaign text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    d date := (now() AT TIME ZONE 'Asia/Seoul')::date;
    s text := public._utm_clean(p_source);
    m text := public._utm_clean(p_medium);
    c text := public._utm_clean(p_campaign);
BEGIN
    IF s = '' THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;  -- 운영자 확인 접속은 세지 않는다
    IF NOT EXISTS (SELECT 1 FROM public.utm_visits_daily WHERE day = d AND source = s AND medium = m AND campaign = c)
       AND (SELECT count(*) FROM public.utm_visits_daily WHERE day = d) >= 200 THEN
        RETURN;
    END IF;
    INSERT INTO public.utm_visits_daily (day, source, medium, campaign, n)
    VALUES (d, s, m, c, 1)
    ON CONFLICT (day, source, medium, campaign) DO UPDATE SET n = public.utm_visits_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_utm(text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_utm(text, text, text) TO anon, authenticated;
