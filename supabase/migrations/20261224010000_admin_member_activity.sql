-- 운영 현황 «이용자» 묶음(2026-12-23 운영자 «피카앱의 운영현황을 볼 수 있는 수치를 대시보드에 추가해»)
-- 관리자만(is_admin) 부를 수 있고 합계 숫자만 돌려준다 — 누가 언제 왔는지는 내지 않는다. auth.* 를 읽어 SECURITY DEFINER.
-- 접속은 로그인 토큰이 만들어지거나 갱신된 날로 추정한다(짧은 방문은 빠지고 열어 둔 창은 잡힐 수 있음). 새로 기록하는 것은 없다.
-- 회원 = auth.users 중 운영자(profiles.role='admin') 뺌. 가입 화면을 끝내지 않은 계정(profiles 없음)도 회원 수에 넣고 따로 센다.
-- 되돌리기: DROP FUNCTION public.admin_member_activity();
CREATE OR REPLACE FUNCTION public.admin_member_activity() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
    today date := (now() AT TIME ZONE 'Asia/Seoul')::date;
    out jsonb;
BEGIN
    IF NOT public.is_admin() THEN RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501'; END IF;
    WITH days AS (
        SELECT user_id, (created_at AT TIME ZONE 'Asia/Seoul')::date d FROM auth.sessions
        UNION SELECT user_id, ((refreshed_at AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Seoul')::date FROM auth.sessions WHERE refreshed_at IS NOT NULL
        UNION SELECT user_id::uuid, (created_at AT TIME ZONE 'Asia/Seoul')::date FROM auth.refresh_tokens WHERE user_id ~ '^[0-9a-f-]{36}$'
    ), m AS (
        SELECT u.id, (u.created_at AT TIME ZONE 'Asia/Seoul')::date j, p.id IS NULL AS incomplete,
               EXISTS (SELECT 1 FROM partner_agreements g WHERE g.user_id = u.id) agr
        FROM auth.users u LEFT JOIN profiles p ON p.id = u.id
        WHERE coalesce(p.role, 'user') <> 'admin'
    ), w AS (
        SELECT generate_series('2026-11-23'::date, today, '7 days')::date s
    )
    SELECT jsonb_build_object(
        'members', (SELECT count(*) FROM m),
        'agreement', (SELECT count(*) FROM m WHERE agr),
        'no_agreement', (SELECT count(*) FROM m WHERE NOT agr),
        'incomplete', (SELECT count(*) FROM m WHERE incomplete),
        'active7', (SELECT count(DISTINCT m.id) FROM m JOIN days ON days.user_id = m.id WHERE days.d > today - 7),
        'active7_agreement', (SELECT count(DISTINCT m.id) FROM m JOIN days ON days.user_id = m.id WHERE days.d > today - 7 AND m.agr),
        'active7_before', (SELECT count(DISTINCT m.id) FROM m JOIN days ON days.user_id = m.id WHERE days.d > today - 7 AND m.j <= today - 7),
        'returned', (SELECT count(DISTINCT m.id) FROM m JOIN days ON days.user_id = m.id WHERE days.d > m.j),
        'push_members', (SELECT count(DISTINCT s.user_id) FROM push_subscriptions s JOIN m ON m.id = s.user_id),
        'favorites_members', (SELECT count(*) FROM favorites f JOIN m ON m.id = f.user_id),
        'views7', (SELECT coalesce(sum(n), 0) FROM event_counts_daily WHERE kind = 'view' AND day > today - 7),
        'outbound7', (SELECT coalesce(sum(n), 0) FROM event_counts_daily WHERE kind = 'outbound' AND day > today - 7),
        'weekly', (SELECT coalesce(jsonb_agg(x ORDER BY x->>'week'), '[]'::jsonb) FROM (
            SELECT jsonb_build_object('week', w.s,
                'joined', count(DISTINCT m.id) FILTER (WHERE m.j BETWEEN w.s AND w.s + 6),
                'joined_no_agreement', count(DISTINCT m.id) FILTER (WHERE m.j BETWEEN w.s AND w.s + 6 AND NOT m.agr),
                'active', count(DISTINCT m.id) FILTER (WHERE days.d BETWEEN w.s AND w.s + 6),
                'active_from_before', count(DISTINCT m.id) FILTER (WHERE days.d BETWEEN w.s AND w.s + 6 AND m.j < w.s)) x
            FROM w CROSS JOIN m LEFT JOIN days ON days.user_id = m.id GROUP BY w.s) t),
        'at', now()
    ) INTO out;
    RETURN out;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_member_activity() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_member_activity() TO authenticated;
