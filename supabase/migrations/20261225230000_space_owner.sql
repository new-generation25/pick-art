-- 공간 고치기: 처음 등록한 계정이 고친다 (specs/036, 운영자 2026-12-25 «그런 방식 하지 말고 최초 등록한 계정 인증 방식으로해. 따로 인증과정 불필요»).
--  · 등록 = 파트너십 맺기(partner_agreements). 그 공간으로 확정된 것 가운데 가장 먼저 보낸 회원 계정이 고친다. 줄을 따로 만들지 않고 그때그때 읽는다
--  · 확인 링크(DM)·링크 신청·협약 계정 한 번 더 확인은 없앤다. 20261225200000 이 만든 그 표들은 한 줄도 쓰이지 않았다 — 줄이 있으면 멈춘다
--  · 등록한 때가 권한의 순서가 되므로, 회원이 신청 표에 직접 넣던 길을 닫는다(날짜를 스스로 정할 수 있었다). 양식은 submit_partner_agreement 함수로만 보낸다
-- 되돌리기: 이 파일이 만든 표·함수를 지우고 20261225200000 을 다시 적용한다(space_requests 는 지우고 다시 만든다). 정책 "Member insert own agreement"는 20261127040000 에 있다.

DO $$ DECLARE t text; has boolean; BEGIN
    FOREACH t IN ARRAY ARRAY['space_links', 'space_partner_handles', 'space_editors'] LOOP
        IF to_regclass('public.' || t) IS NOT NULL THEN
            EXECUTE format('SELECT EXISTS (SELECT 1 FROM public.%I)', t) INTO has;
            IF has THEN RAISE EXCEPTION '% 에 쓰인 줄이 있어 멈춥니다', t; END IF;
        END IF;
    END LOOP;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'space_requests' AND column_name = 'kind') THEN
        EXECUTE $q$SELECT EXISTS (SELECT 1 FROM public.space_requests WHERE kind = 'link')$q$ INTO has;
        IF has THEN RAISE EXCEPTION 'space_requests 에 링크 신청이 있어 멈춥니다'; END IF;
    END IF;
END $$;

-- ───────────── 표 ─────────────
CREATE TABLE IF NOT EXISTS public.space_account_cuts (
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    cut_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (venue_id, user_id)
);
COMMENT ON TABLE public.space_account_cuts IS '운영자가 그 공간을 고치지 못하게 한 회원(specs/036). 줄이 없으면 처음 등록한 계정이 고친다';
ALTER TABLE public.space_account_cuts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.space_account_cuts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.space_account_cuts TO authenticated;
DROP POLICY IF EXISTS space_account_cuts_admin_read ON public.space_account_cuts;
CREATE POLICY space_account_cuts_admin_read ON public.space_account_cuts FOR SELECT TO authenticated USING (public.is_admin());

-- ───────────── 누가 고치는가 ─────────────
DROP POLICY IF EXISTS "Member insert own agreement" ON public.partner_agreements;
/* 공간마다 등록한 회원(확정·확인 중, 철회하지 않은 것).
   피카가 공간의 공식 계정을 알고 협약에도 계정이 있으면 계정이 같아야 한다. 한쪽이라도 모르면 이름이 같고 지역이 어긋나지 않아야 한다(지역을 적지 않았으면 다른 지역에 같은 이름이 없을 때만).
   공간이 스스로 적어 낸 초대(source=self)의 계정은 공식 계정으로 보지 않는다. 끊은 초대의 계정은 그대로 쓴다 — 끊는 것은 설문 링크이고, 계정을 모르는 것으로 바뀌면 이름만 같은 곳이 이어진다.
   p_any: 페이지가 아직 없는 장소도 본다(합치기에서만) */
CREATE OR REPLACE FUNCTION public._space_regs(p_venue uuid, p_any boolean DEFAULT false) RETURNS TABLE (venue_id uuid, user_id uuid, agreement_id uuid, org_name text, status text, at timestamptz) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    WITH s AS (
        SELECT v.id, v.region, _space_name_key(v.name) AS n, ARRAY(SELECT _space_insta_key(i.handle) FROM venue_survey_invites i
            WHERE i.venue_id = v.id AND i.source = 'target' AND _space_insta_key(i.handle) IS NOT NULL) AS handles
        FROM venues v WHERE (p_venue IS NULL OR v.id = p_venue) AND (p_any OR _space_open(v.id))
    ), a AS (
        SELECT g.id, g.user_id, g.org_name, g.status, g.created_at, nullif(g.region, '') AS region, _space_name_key(g.org_name) AS n, _space_agreed_handle(g.insta_handle, g.official_url) AS handle
        FROM partner_agreements g WHERE g.user_id IS NOT NULL AND g.status IN ('new', 'confirmed') AND g.withdraw_requested_at IS NULL
    )
    SELECT s.id, a.user_id, a.id, a.org_name, a.status, a.created_at FROM s JOIN a ON
        CASE WHEN cardinality(s.handles) > 0 AND a.handle IS NOT NULL THEN a.handle = ANY (s.handles)
             ELSE a.n = s.n AND CASE WHEN a.region IS NOT NULL AND s.region IS NOT NULL THEN a.region = s.region
                 ELSE NOT EXISTS (SELECT 1 FROM venues o WHERE o.geo_status = 'confirmed' AND _space_name_key(o.name) = s.n AND o.region IS DISTINCT FROM s.region) END END
$$;
/* 처음 등록한 계정. 운영자가 끊은 계정은 건너뛴다 */
CREATE OR REPLACE FUNCTION public._space_owner(p_venue uuid) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT r.user_id FROM _space_regs(p_venue) r
    WHERE p_venue IS NOT NULL AND r.status = 'confirmed' AND NOT EXISTS (SELECT 1 FROM space_account_cuts c WHERE c.venue_id = r.venue_id AND c.user_id = r.user_id)
    ORDER BY r.at, r.agreement_id LIMIT 1
$$;
CREATE OR REPLACE FUNCTION public.can_edit_space(p_venue uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(_space_edit_on() AND ((coalesce(is_admin(), false) AND _space_open(p_venue)) OR _space_owner(p_venue) = auth.uid()), false)
$$;

/* 고치기 화면을 연다. edit 고칠 수 있음 · closed 페이지 없음 · before 시행일 전 · cut 운영자가 끊음 · wait 등록을 확인하는 중 · taken 다른 계정이 먼저 등록함 · join 등록한 계정이 없음 */
CREATE OR REPLACE FUNCTION public.open_space_edit(p_venue uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001'; END IF;
    IF NOT _space_open(p_venue) THEN RETURN jsonb_build_object('state', 'closed'); END IF;
    IF NOT _space_edit_on() THEN RETURN jsonb_build_object('state', 'before', 'start', space_edit_start()); END IF;
    IF can_edit_space(p_venue) THEN
        -- loose: 화면이 열릴 때 공개 사본을 지울 사진. 올렸지만 끝내 저장하지 않은 것(1시간 지남)과, 뺀 뒤 화면이 닫혀 공개 사본이 남은 설문 사진
        RETURN jsonb_build_object('state', 'edit', 'admin', coalesce(is_admin(), false), 'loose', coalesce((SELECT jsonb_agg(s.name) FROM (
                SELECT name FROM space_photos WHERE venue_id = p_venue AND created_at < now() - interval '1 hour'
                UNION SELECT unnest(q.public_photos) FROM venue_surveys q LEFT JOIN venue_survey_invites i ON i.token = q.invite_token WHERE coalesce(i.venue_id, q.venue_id) = p_venue) s
            WHERE space_photo_unused(s.name) AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'venue-photos' AND o.name = s.name)), '[]'::jsonb));
    END IF;
    IF EXISTS (SELECT 1 FROM space_account_cuts WHERE venue_id = p_venue AND user_id = uid) THEN RETURN jsonb_build_object('state', 'cut'); END IF;
    IF _space_owner(p_venue) IS NOT NULL THEN RETURN jsonb_build_object('state', 'taken'); END IF;
    IF EXISTS (SELECT 1 FROM _space_regs(p_venue) r WHERE r.user_id = uid) THEN RETURN jsonb_build_object('state', 'wait'); END IF;
    RETURN jsonb_build_object('state', 'join');
END $$;

-- ───────────── «다른 것이 달라요»: 링크 신청이 없어져 한 가지만 남는다 ─────────────
DROP INDEX IF EXISTS public.space_requests_open;
ALTER TABLE public.space_requests DROP COLUMN IF EXISTS kind, DROP COLUMN IF EXISTS reason;
ALTER TABLE public.space_requests DROP CONSTRAINT IF EXISTS space_requests_status_check;
ALTER TABLE public.space_requests ADD CONSTRAINT space_requests_status_check CHECK (status IN ('new', 'done'));
COMMENT ON TABLE public.space_requests IS '공간이 «다른 것이 달라요»에 적어 보낸 글. specs/036';

CREATE OR REPLACE FUNCTION public.tell_space_wrong(p_venue uuid, p_body text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t text := _space_text(p_body, true);
BEGIN
    IF NOT can_edit_space(p_venue) THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
    IF char_length(t) NOT BETWEEN 2 AND 500 THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = 'body'; END IF;
    IF (SELECT count(*) FROM space_requests WHERE user_id = auth.uid() AND created_at >= _space_kst_day()) >= 10 THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_requests (venue_id, user_id, body) VALUES (p_venue, auth.uid(), t);
END $$;

-- ───────────── 관리자 ─────────────
DROP FUNCTION IF EXISTS public.admin_space_request_close(uuid, text);
CREATE OR REPLACE FUNCTION public.admin_space_request_close(p_request uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM _space_admin(); UPDATE space_requests SET status = 'done', handled_at = now() WHERE id = p_request AND status = 'new'; END $$;
/* 등록한 계정이 고치지 못하게 끊거나(p_cut) 다시 연다 */
CREATE OR REPLACE FUNCTION public.admin_space_account(p_venue uuid, p_user uuid, p_cut boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    IF p_cut THEN INSERT INTO space_account_cuts (venue_id, user_id) VALUES (p_venue, p_user) ON CONFLICT DO NOTHING;
    ELSE DELETE FROM space_account_cuts WHERE venue_id = p_venue AND user_id = p_user; END IF;
END $$;
/* partners·links·editors 는 늘 비어 있다: 이 파일을 적용하고 새 화면이 올라가기 전에 옛 관리자 화면이 멈추지 않게 둔다
   accounts: 공간마다 등록이 확정된 회원. state = owner 지금 고치는 계정 · cut 끊음 · later 나중에 등록함 */
CREATE OR REPLACE FUNCTION public.admin_space_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    RETURN jsonb_build_object('partners', '[]'::jsonb, 'links', '[]'::jsonb, 'editors', '[]'::jsonb,
        'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'venue_id', r.venue_id, 'name', v.name, 'who', p.nickname, 'body', r.body, 'at', r.created_at) ORDER BY r.created_at)
            FROM space_requests r JOIN venues v ON v.id = r.venue_id LEFT JOIN profiles p ON p.id = r.user_id WHERE r.status = 'new'), '[]'::jsonb),
        'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('venue_id', x.venue_id, 'user_id', x.user_id, 'name', v.name, 'org', x.org_name, 'who', p.nickname, 'at', x.at,
                'state', CASE WHEN x.cut THEN 'cut' WHEN x.nth = 1 THEN 'owner' ELSE 'later' END) ORDER BY v.name, x.venue_id, x.at)
            FROM (SELECT u.*, row_number() OVER (PARTITION BY u.venue_id, u.cut ORDER BY u.at, u.agreement_id) AS nth
                FROM (SELECT DISTINCT ON (r.venue_id, r.user_id) r.*, EXISTS (SELECT 1 FROM space_account_cuts c WHERE c.venue_id = r.venue_id AND c.user_id = r.user_id) AS cut
                    FROM _space_regs(NULL) r WHERE r.status = 'confirmed' ORDER BY r.venue_id, r.user_id, r.at, r.agreement_id) u) x
            JOIN venues v ON v.id = x.venue_id LEFT JOIN profiles p ON p.id = x.user_id), '[]'::jsonb),
        'edits', coalesce((SELECT jsonb_agg(x.j ORDER BY x.id DESC) FROM (SELECT d.id, jsonb_build_object('id', d.id, 'venue_id', d.venue_id, 'name', v.name, 'address', v.address, 'who', p.nickname, 'by_admin', d.by_admin, 'at', d.at,
                'changes', d.changes, 'reverts', d.reverts, 'reverted_at', d.reverted_at, 'seen_at', d.seen_at) AS j
            FROM space_edits d JOIN venues v ON v.id = d.venue_id LEFT JOIN profiles p ON p.id = d.user_id ORDER BY d.id DESC LIMIT 200) x), '[]'::jsonb));
END $$;
/* 중복 장소 p_from 을 p_to 에 합치고 지운다. 행사·설문 초대·설문 답·다듬은 글·장소 찜·끊은 표시를 옮긴다. 한 번에 다 되거나 하나도 바뀌지 않는다.
   NULL 이면 합쳤다. 아니면 합치지 않은 까닭: request 답하지 않은 글 · edited 공간이 고친 글·기록·사진 · cut 여기서 끊은 계정이 p_to 를 고치고 있음
   · owner p_from 을 고치는 계정이 p_to 를 고칠 수 없게 됨 · keep p_to 를 고치던 계정이 바뀜 · wait 두 곳 가운데 한 곳의 확인 중인 등록이 p_to 로 이어지지 않음 */
CREATE OR REPLACE FUNCTION public.admin_space_merge(p_from uuid, p_to uuid, p_by text) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE why text; keep uuid; own uuid; waits uuid[]; v venues%ROWTYPE;
BEGIN
    PERFORM _space_admin();
    PERFORM 1 FROM venues WHERE id IN (p_from, p_to) ORDER BY id FOR UPDATE;
    SELECT * INTO v FROM venues WHERE id = p_from;
    IF NOT FOUND OR p_from = p_to OR NOT EXISTS (SELECT 1 FROM venues WHERE id = p_to) THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;
    IF EXISTS (SELECT 1 FROM space_requests WHERE venue_id = p_from AND status = 'new') THEN RETURN 'request'; END IF;
    IF EXISTS (SELECT 1 FROM space_page_edits WHERE venue_id = p_from) OR EXISTS (SELECT 1 FROM space_edits WHERE venue_id = p_from) OR EXISTS (SELECT 1 FROM space_photos WHERE venue_id = p_from) THEN RETURN 'edited'; END IF;
    keep := _space_owner(p_to);
    IF EXISTS (SELECT 1 FROM space_account_cuts WHERE venue_id = p_from AND user_id = keep) THEN RETURN 'cut'; END IF;
    -- 좌표를 아직 확인하지 않은 장소의 등록도 본다
    WITH regs AS (SELECT r.* FROM (SELECT * FROM _space_regs(p_from, true) UNION ALL SELECT * FROM _space_regs(p_to, true)) r
        WHERE NOT EXISTS (SELECT 1 FROM space_account_cuts c WHERE c.venue_id = r.venue_id AND c.user_id = r.user_id))
    SELECT (SELECT user_id FROM regs WHERE venue_id = p_from AND status = 'confirmed' ORDER BY at, agreement_id LIMIT 1), (SELECT array_agg(agreement_id) FROM regs WHERE status = 'new') INTO own, waits;
    BEGIN
        UPDATE venue_survey_invites SET venue_id = p_to WHERE venue_id = p_from;
        UPDATE venue_surveys SET venue_id = p_to WHERE venue_id = p_from;
        UPDATE venue_page_text SET venue_id = p_to WHERE venue_id = p_from AND NOT EXISTS (SELECT 1 FROM venue_page_text WHERE venue_id = p_to);
        UPDATE events SET venue_id = p_to WHERE venue_id = p_from;
        INSERT INTO venue_follows (user_id, venue_id, created_at) SELECT user_id, p_to, created_at FROM venue_follows WHERE venue_id = p_from ON CONFLICT DO NOTHING;
        INSERT INTO space_account_cuts (venue_id, user_id, cut_at) SELECT p_to, user_id, cut_at FROM space_account_cuts WHERE venue_id = p_from ON CONFLICT DO NOTHING;
        UPDATE venues t SET checked_by = p_by, checked_at = now(), aliases = (SELECT array_agg(x.a ORDER BY x.n) FROM (
            SELECT u.a, min(u.n) AS n FROM unnest(coalesce(t.aliases, '{}') || v.name || coalesce(v.aliases, '{}')) WITH ORDINALITY u(a, n) GROUP BY u.a) x) WHERE t.id = p_to;
        DELETE FROM venues WHERE id = p_from;
        -- 합친 뒤의 권한을 그대로 계산해 보고, 누가 권한을 잃으면 모두 되돌린다
        why := CASE WHEN keep IS NOT NULL AND _space_owner(p_to) IS DISTINCT FROM keep THEN 'keep'
                    WHEN own IS NOT NULL AND _space_owner(p_to) IS DISTINCT FROM own THEN 'owner'
                    WHEN EXISTS (SELECT 1 FROM unnest(waits) w WHERE NOT EXISTS (SELECT 1 FROM _space_regs(p_to, true) r WHERE r.agreement_id = w)) THEN 'wait' END;
        IF why IS NOT NULL THEN RAISE EXCEPTION 'undo' USING ERRCODE = 'PM001'; END IF;
    EXCEPTION WHEN SQLSTATE 'PM001' THEN RETURN why;
    END;
    RETURN NULL;
END $$;
/* 관리자 메뉴 숫자: 답하지 않은 알림, 아직 보지 않은 고침(공간 수) */
CREATE OR REPLACE FUNCTION public.admin_space_todo() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    RETURN (SELECT jsonb_build_object('count', count(*), 'oldest', min(at)) FROM (
        SELECT created_at AS at FROM space_requests WHERE status = 'new'
        UNION ALL SELECT min(at) FROM space_edits WHERE seen_at IS NULL GROUP BY venue_id) q);
END $$;

-- ───────────── 쓰지 않게 된 것 ─────────────
DROP FUNCTION IF EXISTS public.ask_space_link(uuid), public.space_link_state(text), public.use_space_link(text), public.admin_space_link(uuid, text, uuid), public._space_link_make(uuid, text, uuid),
    public.admin_space_link_off(uuid), public.admin_space_partner(uuid, text, boolean), public.admin_space_editor_off(uuid), public._space_partner_rows(), public._space_partner_ok(uuid, uuid),
    public._space_editor_ok(uuid, uuid), public._space_handle(uuid), public._space_invite_handle(uuid), public._space_link_live(uuid);
DROP TABLE IF EXISTS public.space_links, public.space_partner_handles, public.space_editors;

-- ───────────── 실행 권한 ─────────────
DO $$ DECLARE f regprocedure; BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
        '_space_regs', '_space_owner', 'can_edit_space', 'open_space_edit', 'tell_space_wrong', 'admin_space_request_close', 'admin_space_account', 'admin_space_board', 'admin_space_merge', 'admin_space_todo'])
    LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f); END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.can_edit_space(uuid), public.open_space_edit(uuid), public.tell_space_wrong(uuid, text), public.admin_space_request_close(uuid), public.admin_space_account(uuid, uuid, boolean),
    public.admin_space_board(), public.admin_space_merge(uuid, uuid, text), public.admin_space_todo() TO authenticated;
