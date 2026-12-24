-- 특집·골라 줘 숫자 (specs/034, 12/24). 날짜별 숫자 하나만 올린다 — 사람·계정·고른 조건은 남기지 않는다(site_counts_daily 그대로).
--   special_year_end / special_small_stage  특집 화면을 연 창(창 하나에 한 번)
--   special_to_event                        특집에서 행사로 들어간 횟수
--   pick_done                               골라 줘에서 결과까지 본 창(창 하나에 한 번)
--   pick_to_event                           골라 줘 결과에서 행사로 들어간 횟수
-- 화면은 /api/track 으로 보낸다(국내 접속·사람으로 본 접속만, 관리자 제외). 이 파일을 적용하기 전에는 함수가 새 종류를 그냥 지나간다.
ALTER TABLE public.site_counts_daily DROP CONSTRAINT IF EXISTS site_counts_daily_kind_check;
ALTER TABLE public.site_counts_daily ADD CONSTRAINT site_counts_daily_kind_check CHECK (kind IN (
    'install_band_shown', 'install_click', 'app_installed', 'inapp_visit',
    'special_year_end', 'special_small_stage', 'special_to_event', 'pick_done', 'pick_to_event'));

CREATE OR REPLACE FUNCTION public.count_site(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_kind IS NULL OR p_kind NOT IN (
        'install_band_shown', 'install_click', 'app_installed', 'inapp_visit',
        'special_year_end', 'special_small_stage', 'special_to_event', 'pick_done', 'pick_to_event') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;  -- 운영자 확인 접속은 세지 않는다
    INSERT INTO public.site_counts_daily (day, kind, n)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, p_kind, 1)
    ON CONFLICT (day, kind) DO UPDATE SET n = public.site_counts_daily.n + 1;
END;
$$;

REVOKE ALL ON FUNCTION public.count_site(text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_site(text) TO anon, authenticated;
