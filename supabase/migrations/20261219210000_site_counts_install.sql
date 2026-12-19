-- 앱 설치 안내 집계 (12/19 운영자 «앱설치에 대한 안내가 없는거 아니야? 최하단 버튼에 만들던지»).
-- 날짜별 숫자 하나만 올린다 — 사람·기기·IP·쿠키는 남기지 않는다(event_counts_daily 와 같은 방식).
--   install_band_shown  하단 «앱으로 설치» 띠가 보임(창 하나에 한 번)
--   install_click       설치 버튼·꼬리말 «앱 설치»를 누름
--   app_installed       브라우저가 설치 완료를 알림(appinstalled, 안드로이드·PC 크롬·엣지만)
--   inapp_visit         인스타·페이스북·카톡 등 앱 안 브라우저로 들어옴(창 하나에 한 번)
CREATE TABLE IF NOT EXISTS public.site_counts_daily (
    day  date NOT NULL,
    kind text NOT NULL CHECK (kind IN ('install_band_shown', 'install_click', 'app_installed', 'inapp_visit')),
    n    integer NOT NULL DEFAULT 0 CHECK (n >= 0),
    PRIMARY KEY (day, kind)
);

ALTER TABLE public.site_counts_daily ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Admin read site counts" ON public.site_counts_daily;
CREATE POLICY "Admin read site counts" ON public.site_counts_daily
    FOR SELECT TO authenticated USING (public.is_admin());

CREATE OR REPLACE FUNCTION public.count_site(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_kind NOT IN ('install_band_shown', 'install_click', 'app_installed', 'inapp_visit') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;  -- 운영자 확인 접속은 세지 않는다
    INSERT INTO public.site_counts_daily (day, kind, n)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, p_kind, 1)
    ON CONFLICT (day, kind) DO UPDATE SET n = public.site_counts_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_site(text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_site(text) TO anon, authenticated;
