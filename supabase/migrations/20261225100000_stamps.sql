-- 우표첩 (specs/035, 2026-12-24 운영자 «우표첩부터 이 순서로 진행해»). 배포할 때 적용한다.
-- 순서: 20261224220000_special_pick_counts.sql 을 먼저 적용한다(아래 count_site 가 그 종류를 모두 품는다).
-- DROP CONSTRAINT 가 있어 collector/tools/db_sql.py --file 로 적용한다.
--
--   stamps               회원이 본 행사 한 번 = 한 줄. 제목·장소·본 날을 복사해 두어 행사가 지워져도 남는다(event_id 만 비워짐).
--                        본인만 읽고 넣고 고치고 지운다. 관리자 읽기 정책을 두지 않는다. 탈퇴(auth.users 삭제) 때 함께 지워진다
--   stamps_start()       계정 저장을 켜는 날 = 처리방침 안내 배포일 + 7일. frontend/src/lib/privacyVersion.ts 의 STAMPS_EFFECTIVE 와 같은 날
--   admin_stamp_stats()  합계만(회원 수, 장 수, 한 달 안에 두 번째를 붙인 회원 수). 누가 무엇을 봤는지는 돌려주지 않는다
--   count_site           stamp_added(붙인 횟수) 추가
--   push_sent            favorite_ending(찜한 전시가 끝나기 7일 전) 추가
-- 되돌리기(운영자가 db_sql.py 로): DROP TABLE public.stamps; DROP FUNCTION public.admin_stamp_stats(), public.stamps_open(), public.stamps_start();

CREATE OR REPLACE FUNCTION public.stamps_start()
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$ SELECT date '2027-01-02' $$;   -- ← STAMPS_EFFECTIVE 와 같은 날

CREATE OR REPLACE FUNCTION public.stamps_open()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$ SELECT (now() AT TIME ZONE 'Asia/Seoul')::date >= public.stamps_start() $$;

CREATE TABLE IF NOT EXISTS public.stamps (
    id         uuid        NOT NULL DEFAULT gen_random_uuid(),   -- 기기에서 만든 번호. 회원마다 따로 센다(아래 기본 키)
    user_id    uuid        NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    event_id   uuid        REFERENCES public.events(id) ON DELETE SET NULL,
    title      text        NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 200),
    venue      text        CHECK (char_length(venue) <= 200),
    seen_on    date        NOT NULL CHECK (seen_on >= date '1900-01-01'),
    who        text        CHECK (who IN ('solo', 'together')),
    note       text        NOT NULL DEFAULT '' CHECK (char_length(note) <= 80),
    made_at    timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, id),            -- 번호만으로 하나라면 다른 회원이 이미 쓴 번호의 우표는 옮겨지지 않는다
    UNIQUE (user_id, event_id, seen_on)   -- 같은 행사 같은 날은 한 장. 직접 적은 것(event_id 없음)은 겹쳐도 된다
);
CREATE INDEX IF NOT EXISTS stamps_event_idx ON public.stamps (event_id);

ALTER TABLE public.stamps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stamps FROM anon, authenticated;
GRANT SELECT, DELETE ON public.stamps TO authenticated;
GRANT INSERT (id, event_id, title, venue, seen_on, who, note, made_at) ON public.stamps TO authenticated;
GRANT UPDATE (title, venue, seen_on, who, note) ON public.stamps TO authenticated;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stamps' AND policyname = 'Own stamps read') THEN
        CREATE POLICY "Own stamps read" ON public.stamps FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stamps' AND policyname = 'Own stamps insert') THEN
        CREATE POLICY "Own stamps insert" ON public.stamps FOR INSERT TO authenticated
            WITH CHECK (user_id = (SELECT auth.uid()) AND public.stamps_open() AND seen_on <= (now() AT TIME ZONE 'Asia/Seoul')::date);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stamps' AND policyname = 'Own stamps update') THEN
        CREATE POLICY "Own stamps update" ON public.stamps FOR UPDATE TO authenticated
            USING (user_id = (SELECT auth.uid()))
            WITH CHECK (user_id = (SELECT auth.uid()) AND public.stamps_open() AND seen_on <= (now() AT TIME ZONE 'Asia/Seoul')::date);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stamps' AND policyname = 'Own stamps delete') THEN
        CREATE POLICY "Own stamps delete" ON public.stamps FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));
    END IF;
END $$;

-- 합계만. first_month: 첫 우표를 붙인 지 30일이 지난 회원, second_month: 그 가운데 30일 안에 두 번째를 붙인 회원
CREATE OR REPLACE FUNCTION public.admin_stamp_stats()
RETURNS TABLE (members bigint, stamps bigint, first_month bigint, second_month bigint)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF public.is_admin() IS NOT TRUE THEN RAISE EXCEPTION '관리자만 볼 수 있습니다' USING ERRCODE = '42501'; END IF;
    RETURN QUERY
    WITH r AS (SELECT s.user_id, s.made_at, row_number() OVER (PARTITION BY s.user_id ORDER BY s.made_at, s.id) AS k FROM public.stamps s),
         m AS (SELECT r.user_id, count(*) AS n, min(r.made_at) FILTER (WHERE r.k = 1) AS a, min(r.made_at) FILTER (WHERE r.k = 2) AS b FROM r GROUP BY r.user_id)
    SELECT count(*), coalesce(sum(m.n), 0)::bigint,
           count(*) FILTER (WHERE m.a <= now() - interval '30 days'),
           count(*) FILTER (WHERE m.a <= now() - interval '30 days' AND m.b <= m.a + interval '30 days')
    FROM m;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_stamp_stats() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_stamp_stats() TO authenticated;

-- ---------- 붙인 횟수 ----------
ALTER TABLE public.site_counts_daily DROP CONSTRAINT IF EXISTS site_counts_daily_kind_check;
ALTER TABLE public.site_counts_daily ADD CONSTRAINT site_counts_daily_kind_check CHECK (kind IN (
    'install_band_shown', 'install_click', 'app_installed', 'inapp_visit',
    'special_year_end', 'special_small_stage', 'special_to_event', 'pick_done', 'pick_to_event', 'stamp_added'));

CREATE OR REPLACE FUNCTION public.count_site(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF p_kind IS NULL OR p_kind NOT IN (
        'install_band_shown', 'install_click', 'app_installed', 'inapp_visit',
        'special_year_end', 'special_small_stage', 'special_to_event', 'pick_done', 'pick_to_event', 'stamp_added') THEN RETURN; END IF;
    IF public.is_admin() THEN RETURN; END IF;  -- 운영자 확인 접속은 세지 않는다
    INSERT INTO public.site_counts_daily (day, kind, n)
    VALUES ((now() AT TIME ZONE 'Asia/Seoul')::date, p_kind, 1)
    ON CONFLICT (day, kind) DO UPDATE SET n = public.site_counts_daily.n + 1;
END;
$$;
REVOKE ALL ON FUNCTION public.count_site(text) FROM public;
GRANT EXECUTE ON FUNCTION public.count_site(text) TO anon, authenticated;

-- ---------- 찜한 전시가 끝나기 7일 전 알림의 보낸 기록 ----------
ALTER TABLE public.push_sent DROP CONSTRAINT IF EXISTS push_sent_kind_check;
ALTER TABLE public.push_sent ADD CONSTRAINT push_sent_kind_check CHECK (kind IN ('favorite_eve', 'weekend', 'venue_new', 'favorite_ending'));
