-- 휴대폰 알림 «보낸 기록»(push_sent)을 20일 뒤 지운다 (2026-12-25 운영자 «알림 자동삭제 20일»)
--  · 처리방침에 보관 기한을 적어 두고 지우는 기능이 없던 것. 정기 수집이 회차마다 부르는 usage_log_cleanup() 에 더한다
--  · 이 기록은 같은 알림을 두 번 보내지 않게 하는 것이고 send_push.py 가 되돌아보는 기간은 길어야 3일이다
--  · 관리자 알림 통계(admin_push_stats)도 남아 있는 20일만 센다
-- 되돌리기: 20261224100000_usage_log.sql 의 usage_log_cleanup(), 20261127120000_admin_console.sql 의 admin_push_stats() 를 다시 적용한다(지운 기록은 되돌릴 수 없다).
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
    p integer;
BEGIN
    DELETE FROM public.member_days WHERE day < (today - interval '13 months')::date;
    GET DIAGNOSTICS a = ROW_COUNT;
    DELETE FROM public.search_terms_daily WHERE day < today - 90;
    GET DIAGNOSTICS c = ROW_COUNT;
    DELETE FROM public.push_sent WHERE sent_at < now() - interval '20 days';
    GET DIAGNOSTICS p = ROW_COUNT;
    RETURN jsonb_build_object('member_days', a, 'search_terms_daily', c, 'push_sent', p, 'at', now());
END;
$$;
REVOKE ALL ON FUNCTION public.usage_log_cleanup() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usage_log_cleanup() TO service_role;

CREATE OR REPLACE FUNCTION public.admin_push_stats()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    IF NOT public.is_admin() THEN RAISE EXCEPTION 'admin only' USING ERRCODE = '42501'; END IF;
    RETURN jsonb_build_object(
        'devices', (SELECT count(*) FROM push_subscriptions),
        'users', (SELECT count(DISTINCT user_id) FROM push_subscriptions),
        'failing', (SELECT count(*) FROM push_subscriptions WHERE fail_count > 0),
        'sent', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d, 'kind', kind, 'n', n) ORDER BY d DESC, kind), '[]'::jsonb)
                   FROM (SELECT (sent_at AT TIME ZONE 'Asia/Seoul')::date AS d, kind, count(*) AS n
                           FROM push_sent WHERE sent_at > now() - interval '20 days' GROUP BY 1, 2) s)
    );
END $$;
