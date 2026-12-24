-- 공간이 로그인해 자기 페이지를 직접 고친다 (specs/036, 운영자 2026-12-23 요청서 2절 · 2026-12-25 «만들어»).
--  · 앞서는 순서: 공간이 고친 값(space_page_edits) > 다듬은 표시값(venue_page_text) > 설문 답. 칸마다 합친다(lib/venuePublic applyEdits)
--  · 권한은 ① 확인된 협약 가운데, 적힌 인스타 계정이 그 사람의 것이 맞다고 운영자가 한 번 더 확인한 계정 ② 피카가 아는 공식 계정으로 보낸 한 번 쓰는 링크. 설문 링크로는 주지 않는다
--  · 표는 관리자만 읽고, 쓰기는 이 파일의 함수로만 한다. 토큰은 해시만 둔다
-- 되돌리기: 이 파일이 만든 함수·표·저장소 규칙을 지우고 public_space_list 를 20261224240000 의 것으로 다시 만든다.

-- ───────────── 시행일 (lib/privacyVersion.ts SPACE_EFFECTIVE 와 같은 날. 시험이 대조한다) ─────────────
CREATE OR REPLACE FUNCTION public.space_edit_start() RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT date '2027-01-02' $$;
CREATE OR REPLACE FUNCTION public._space_edit_on() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT (now() AT TIME ZONE 'Asia/Seoul')::date >= space_edit_start() OR coalesce(is_admin(), false)
$$;

-- ───────────── 표 (고친 글·기록·권한·사진이 있는 공간은 지워지지 않는다: ON DELETE RESTRICT — 중복 장소를 합칠 때 조용히 사라지지 않게) ─────────────
CREATE TABLE IF NOT EXISTS public.space_editors (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE RESTRICT,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    via text NOT NULL CHECK (via IN ('partner', 'link')),
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS space_editors_live ON public.space_editors (venue_id, user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS space_editors_user ON public.space_editors (user_id);
COMMENT ON TABLE public.space_editors IS '공간 페이지를 고칠 수 있는 계정(specs/036). 끊은 줄은 남긴다 — 운영자가 끊은 권한이 협약으로 되살아나지 않게';

-- 협약의 인스타 계정은 신청한 사람이 스스로 적은 글이다. 남의 계정을 적어도 협약은 확인될 수 있으므로, 운영자가 그 계정과 주고받은 메시지로 확인한 때만 여기에 적는다
CREATE TABLE IF NOT EXISTS public.space_partner_handles (
    agreement_id uuid PRIMARY KEY REFERENCES public.partner_agreements(id) ON DELETE CASCADE,
    handle text NOT NULL,
    ok boolean NOT NULL,
    checked_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.space_partner_handles IS '협약에 적힌 인스타 계정이 신청한 사람의 것인지 운영자가 답한 기록(specs/036 FR-03). ok = 맞다. 협약의 계정이 바뀌면 효력이 없고 다시 묻는다';

CREATE TABLE IF NOT EXISTS public.space_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('link', 'wrong')),
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'sent', 'done', 'rejected')),
    reason text CHECK (reason IN ('no_account', 'taken', 'not_asked')),
    body text CHECK (char_length(body) <= 500),
    created_at timestamptz NOT NULL DEFAULT now(),
    handled_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS space_requests_open ON public.space_requests (venue_id, user_id) WHERE kind = 'link' AND status IN ('new', 'sent');
COMMENT ON TABLE public.space_requests IS '확인 링크 신청(link)과 «다른 것이 달라요»(wrong). specs/036';

CREATE TABLE IF NOT EXISTS public.space_links (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    handle text NOT NULL,
    request_id uuid REFERENCES public.space_requests(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT now() + interval '14 days',
    used_at timestamptz,
    used_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    revoked_at timestamptz
);
CREATE INDEX IF NOT EXISTS space_links_venue ON public.space_links (venue_id);
COMMENT ON TABLE public.space_links IS '한 번 쓰는 확인 링크(specs/036). 토큰은 해시만 둔다. handle = DM 을 보낼 공식 인스타 계정';

CREATE TABLE IF NOT EXISTS public.space_page_edits (
    venue_id uuid PRIMARY KEY REFERENCES public.venues(id) ON DELETE RESTRICT,
    data jsonb NOT NULL DEFAULT '{}'::jsonb,
    rev int NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.space_page_edits IS '공간이 고친 값 {칸: {v: 값(null 이면 숨김), at: 고친 때}}. specs/036';

CREATE TABLE IF NOT EXISTS public.space_edits (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE RESTRICT,
    user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    by_admin boolean NOT NULL DEFAULT false,
    at timestamptz NOT NULL DEFAULT now(),
    changes jsonb NOT NULL,
    reverts bigint REFERENCES public.space_edits(id) ON DELETE SET NULL,
    reverted_at timestamptz,
    seen_at timestamptz
);
CREATE INDEX IF NOT EXISTS space_edits_venue ON public.space_edits (venue_id, id DESC);
COMMENT ON TABLE public.space_edits IS '고친 기록 changes = [{k: 칸, old: 전 줄 또는 null, new: 새 줄 또는 null}]. 탈퇴하면 계정 번호만 비운다. specs/036';

CREATE TABLE IF NOT EXISTS public.space_photos (
    name text PRIMARY KEY CHECK (name ~ '^[a-z0-9]{32}\.jpg$'),
    venue_id uuid NOT NULL REFERENCES public.venues(id) ON DELETE RESTRICT,
    user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS space_photos_venue ON public.space_photos (venue_id);
COMMENT ON TABLE public.space_photos IS '공간이 올릴 사진에 내준 무작위 이름(specs/036). 원본 venue-survey-photos/space/<이름>, 공개 사본 venue-photos/<이름>';

DO $$ DECLARE t text; BEGIN
    FOREACH t IN ARRAY ARRAY['space_editors', 'space_partner_handles', 'space_requests', 'space_links', 'space_page_edits', 'space_edits', 'space_photos'] LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
        EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_admin_read', t);
        EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (public.is_admin())', t || '_admin_read', t);
    END LOOP;
END $$;

-- ───────────── 안에서만 쓰는 판정 ─────────────
/* 공개 페이지가 있는 공간인가: 좌표가 확인됐고 페이지를 원하지 않는다고 하지 않은 곳 */
CREATE OR REPLACE FUNCTION public._space_open(p_venue uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM venues WHERE id = p_venue AND geo_status = 'confirmed')
       AND NOT EXISTS (SELECT 1 FROM venue_survey_invites WHERE venue_id = p_venue AND no_page_note IS NOT NULL)
$$;
/* 운영자가 만든 설문 초대에 적힌 공식 인스타 계정 */
CREATE OR REPLACE FUNCTION public._space_invite_handle(p_venue uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT _space_insta_key(handle) FROM venue_survey_invites WHERE venue_id = p_venue AND source = 'target' AND NOT revoked AND _space_insta_key(handle) IS NOT NULL ORDER BY created_at DESC LIMIT 1
$$;
/* 확인 링크를 보낼 계정: 초대의 계정, 없으면 운영자가 링크를 만들 때 넣은 계정 */
CREATE OR REPLACE FUNCTION public._space_handle(p_venue uuid) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(
        _space_invite_handle(p_venue),
        (SELECT handle FROM space_links WHERE venue_id = p_venue ORDER BY created_at DESC LIMIT 1))
$$;
/* 협약에 적힌 인스타 계정. 누리집 주소에서는 주소가 instagram.com 으로 시작할 때만 읽는다(내 사이트 주소 뒤에 남의 계정을 붙인 것을 거른다) */
CREATE OR REPLACE FUNCTION public._space_agreed_handle(p_handle text, p_url text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
    SELECT coalesce(_space_insta_key(p_handle), lower(substring(btrim(p_url) from '^https?://(?:www\.)?instagram\.com/@?([A-Za-z0-9._]+)')))
$$;
/* 확인된 협약의, 운영자가 확인한 계정인가. 이름으로는 맞추지 않는다(_space_same 을 쓰지 않는다) — 이름만 같은 다른 공간의 주인이 고치게 된다.
   공간이 스스로 적어 낸 초대(source=self)의 계정하고도 견주지 않는다 */
CREATE OR REPLACE FUNCTION public._space_partner_ok(p_venue uuid, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM partner_agreements a JOIN space_partner_handles h ON h.agreement_id = a.id AND h.ok AND h.handle = _space_agreed_handle(a.insta_handle, a.official_url)
            JOIN venue_survey_invites i ON _space_insta_key(i.handle) = h.handle
        WHERE a.user_id = p_user AND a.status = 'confirmed' AND a.withdraw_requested_at IS NULL
          AND i.venue_id = p_venue AND i.source = 'target' AND NOT i.revoked)
$$;
/* 권한 줄이 살아 있는가. 협약으로 얻은 권한은 협약이 살아 있는 동안만 */
CREATE OR REPLACE FUNCTION public._space_editor_ok(p_venue uuid, p_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT p_user IS NOT NULL AND _space_open(p_venue) AND EXISTS (
        SELECT 1 FROM space_editors e WHERE e.venue_id = p_venue AND e.user_id = p_user AND e.revoked_at IS NULL
          AND (e.via <> 'partner' OR _space_partner_ok(p_venue, p_user)))
$$;
CREATE OR REPLACE FUNCTION public.can_edit_space(p_venue uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT _space_edit_on() AND ((coalesce(is_admin(), false) AND _space_open(p_venue)) OR _space_editor_ok(p_venue, auth.uid()))
$$;
CREATE OR REPLACE FUNCTION public._space_link_live(p_venue uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM space_links WHERE venue_id = p_venue AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now())
$$;
CREATE OR REPLACE FUNCTION public._space_kst_day() RETURNS timestamptz LANGUAGE sql STABLE AS $$
    SELECT date_trunc('day', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul'
$$;

-- ───────────── 칸 규칙 (lib/spaceEdit.ts checkField 와 같다. 시험이 같은 보기로 견준다) ─────────────
CREATE OR REPLACE FUNCTION public._space_text(p text, p_multi boolean) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN p_multi
        THEN btrim(regexp_replace(regexp_replace(regexp_replace(t, '[ \t]+', ' ', 'g'), ' ?\n ?', E'\n', 'g'), '\n{3,}', E'\n\n', 'g'), E' \t\n')
        ELSE btrim(regexp_replace(t, '\s+', ' ', 'g')) END
    FROM (SELECT regexp_replace(replace(replace(coalesce(p, ''), E'\r\n', E'\n'), E'\r', E'\n'), '[\u0001-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]', '', 'g') AS t) x
$$;
CREATE OR REPLACE FUNCTION public._space_private(p text) RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
    SELECT t ~* '[a-z0-9._%+-]+@[a-z0-9-]+\.[a-z]{2,}'
        OR t ~ '(^|[^0-9])(82[^0-9]{0,2}0?|0)1[016789][^0-9]{0,3}[0-9]{3,4}[^0-9]{0,3}[0-9]{4}([^0-9]|$)'
    FROM (SELECT normalize(p, NFKC) AS t) x   -- 전각 숫자로 적은 번호도 본다
$$;
/* 한 칸을 다듬어 돌려준다. 비었으면 JSON null(숨김). 어기면 bad_value·too_long·private_contact 오류, 어느 칸인지는 DETAIL */
CREATE OR REPLACE FUNCTION public._space_clean(k text, v jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE
    cap int := CASE k WHEN 'oneline' THEN 60 WHEN 'intro' THEN 1000 WHEN 'address' THEN 120 WHEN 'hours' THEN 300 WHEN 'closed' THEN 200
                      WHEN 'fee' THEN 300 WHEN 'booking' THEN 300 WHEN 'phone' THEN 30 WHEN 'homepage' THEN 300 WHEN 'insta' THEN 60 END;
    t text; x jsonb; a jsonb := '[]'::jsonb; w text;
BEGIN
    IF cap IS NULL AND k NOT IN ('come', 'enter', 'inside', 'after', 'words') THEN RAISE EXCEPTION 'bad_field' USING ERRCODE = 'P0001', DETAIL = k; END IF;
    IF v IS NULL OR jsonb_typeof(v) = 'null' THEN RETURN 'null'::jsonb; END IF;
    IF cap IS NOT NULL THEN
        IF jsonb_typeof(v) <> 'string' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
        t := _space_text(v #>> '{}', k IN ('intro', 'hours', 'closed', 'fee', 'booking'));
        IF t = '' THEN RETURN 'null'::jsonb; END IF;
        IF char_length(t) > cap THEN RAISE EXCEPTION 'too_long' USING ERRCODE = 'P0001', DETAIL = k; END IF;
        IF k = 'phone' THEN
            IF t !~ '^[0-9+() -]+$' OR char_length(regexp_replace(t, '[^0-9]', '', 'g')) NOT BETWEEN 7 AND 13 THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            RETURN to_jsonb(t);
        END IF;
        IF k = 'insta' THEN
            t := lower(regexp_replace(regexp_replace(t, '^(https?://)?((www|m)\.)?instagram\.com/', '', 'i'), '^@|[/?].*$', '', 'g'));
            IF t !~ '^[a-z0-9._]{1,30}$' OR t ~ '^((www|m)\.)?instagram\.com$' OR t IN ('p', 'reel', 'reels', 'stories', 'explore', 'tv') THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            RETURN to_jsonb(t);
        END IF;
        IF k = 'homepage' THEN
            IF t !~* '^https?://' THEN t := 'https://' || t; END IF;
            IF t !~* '^https?://[a-z0-9가-힣-]+(\.[a-z0-9가-힣-]+)+(:[0-9]+)?([/?#][^\s<>"]*)?$' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
        END IF;
        IF _space_private(t) THEN RAISE EXCEPTION 'private_contact' USING ERRCODE = 'P0001', DETAIL = k; END IF;
        RETURN to_jsonb(t);
    END IF;
    IF jsonb_typeof(v) <> 'array' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
    IF k IN ('come', 'enter', 'inside', 'after') THEN          -- 처음 오시는 분께: 한 줄에 하나
        FOR x IN SELECT * FROM jsonb_array_elements(v) LOOP
            IF jsonb_typeof(x) <> 'string' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            t := _space_text(x #>> '{}', false);
            CONTINUE WHEN t = '';
            IF char_length(t) > 200 THEN RAISE EXCEPTION 'too_long' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            IF _space_private(t) THEN RAISE EXCEPTION 'private_contact' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            a := a || to_jsonb(t);
        END LOOP;
        IF jsonb_array_length(a) > 12 THEN RAISE EXCEPTION 'too_long' USING ERRCODE = 'P0001', DETAIL = k; END IF;
    ELSE                                                       -- words: 공간이 전하는 말
        FOR x IN SELECT * FROM jsonb_array_elements(v) LOOP
            IF jsonb_typeof(x) <> 'object' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            w := _space_text(x ->> 'title', false); t := _space_text(x ->> 'text', true);
            CONTINUE WHEN t = '';
            IF w = '' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            IF char_length(w) > 60 OR char_length(t) > 500 THEN RAISE EXCEPTION 'too_long' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            IF _space_private(w) OR _space_private(t) THEN RAISE EXCEPTION 'private_contact' USING ERRCODE = 'P0001', DETAIL = k; END IF;
            a := a || jsonb_build_object('title', w, 'text', t);
        END LOOP;
        IF jsonb_array_length(a) > 10 THEN RAISE EXCEPTION 'too_long' USING ERRCODE = 'P0001', DETAIL = k; END IF;
    END IF;
    RETURN CASE WHEN jsonb_array_length(a) = 0 THEN 'null'::jsonb ELSE a END;
END $$;

/* 이 공간의 사진인가: 내준 이름이거나, 사용에 동의한 설문 사진의 공개 사본 */
CREATE OR REPLACE FUNCTION public._space_photo_of(p_venue uuid, p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM space_photos WHERE name = p_name AND venue_id = p_venue)
        OR EXISTS (SELECT 1 FROM venue_surveys s LEFT JOIN venue_survey_invites i ON i.token = s.invite_token
                   WHERE p_name = ANY (s.public_photos) AND s.photo_consent AND coalesce(i.venue_id, s.venue_id) = p_venue)
$$;

-- ───────────── 공개 읽기: 고친 값만. 누가 고쳤는지는 돌려주지 않는다(운영자가 고친 칸이라는 표시 by=pica 만 온다) ─────────────
CREATE OR REPLACE FUNCTION public.public_space_edits(p_venue uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT CASE WHEN NOT _space_open(p_venue) THEN '{"open": false, "rev": 0, "data": {}}'::jsonb ELSE jsonb_build_object('open', true, 'rev', coalesce((SELECT rev FROM space_page_edits WHERE venue_id = p_venue), 0), 'data', coalesce((
        SELECT CASE WHEN jsonb_typeof(e.data #> '{photos,v,names}') = 'array' THEN jsonb_set(jsonb_set(e.data, '{photos,v,entrance}',
            CASE WHEN _space_photo_of(p_venue, e.data #>> '{photos,v,entrance}') THEN e.data #> '{photos,v,entrance}' ELSE 'null'::jsonb END), '{photos,v,names}', coalesce((
            -- 사용 동의가 거둬진 설문 사진은 고친 값에 남아 있어도 싣지 않는다
            SELECT jsonb_agg(n.x ORDER BY n.o) FROM jsonb_array_elements_text(e.data #> '{photos,v,names}') WITH ORDINALITY n(x, o) WHERE _space_photo_of(p_venue, n.x)), '[]'::jsonb))
        ELSE e.data END
        FROM space_page_edits e WHERE e.venue_id = p_venue), '{}'::jsonb)) END
$$;

-- ───────────── 공간 쪽 함수 ─────────────
/* 고치기 화면을 연다. 확인된 협약이면 여기서 권한이 생긴다. 권한이 없으면 신청 상태를 돌려준다 */
CREATE OR REPLACE FUNCTION public.open_space_edit(p_venue uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); r record;
BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001'; END IF;
    IF NOT _space_open(p_venue) THEN RETURN jsonb_build_object('state', 'closed'); END IF;
    IF NOT _space_edit_on() THEN RETURN jsonb_build_object('state', 'before', 'start', space_edit_start()); END IF;
    IF NOT EXISTS (SELECT 1 FROM space_editors WHERE venue_id = p_venue AND user_id = uid) AND _space_partner_ok(p_venue, uid) THEN
        INSERT INTO space_editors (venue_id, user_id, via) VALUES (p_venue, uid, 'partner') ON CONFLICT DO NOTHING;
        UPDATE space_requests SET status = 'done', handled_at = now() WHERE venue_id = p_venue AND user_id = uid AND kind = 'link' AND status IN ('new', 'sent');
    END IF;
    IF can_edit_space(p_venue) THEN
        -- loose: 화면이 열릴 때 공개 사본을 지울 사진. 올렸지만 끝내 저장하지 않은 것(1시간 지남)과, 뺀 뒤 화면이 닫혀 공개 사본이 남은 설문 사진
        RETURN jsonb_build_object('state', 'edit', 'admin', coalesce(is_admin(), false), 'loose', coalesce((SELECT jsonb_agg(s.name) FROM (
                SELECT name FROM space_photos WHERE venue_id = p_venue AND created_at < now() - interval '1 hour'
                UNION SELECT unnest(q.public_photos) FROM venue_surveys q LEFT JOIN venue_survey_invites i ON i.token = q.invite_token WHERE coalesce(i.venue_id, q.venue_id) = p_venue) s
            WHERE space_photo_unused(s.name) AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'venue-photos' AND o.name = s.name)), '[]'::jsonb));
    END IF;
    SELECT status, reason, created_at INTO r FROM space_requests WHERE venue_id = p_venue AND user_id = uid AND kind = 'link' ORDER BY created_at DESC LIMIT 1;
    RETURN jsonb_build_object('state', 'ask', 'handle', _space_handle(p_venue), 'request', CASE WHEN r.status IS NULL THEN NULL ELSE jsonb_build_object('status', CASE WHEN r.status = 'sent' AND NOT _space_link_live(p_venue) THEN 'expired' ELSE r.status END, 'reason', r.reason, 'at', r.created_at) END);
END $$;

CREATE OR REPLACE FUNCTION public.ask_space_link(p_venue uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid();
BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001'; END IF;
    IF NOT _space_open(p_venue) THEN RAISE EXCEPTION 'space_closed' USING ERRCODE = 'P0001'; END IF;
    IF NOT _space_edit_on() THEN RAISE EXCEPTION 'not_yet' USING ERRCODE = 'P0001'; END IF;
    -- 보낸 링크가 기한이 지났거나 끊겼으면 같은 신청을 새 신청으로 되돌린다
    UPDATE space_requests SET status = 'new', created_at = now(), handled_at = NULL WHERE venue_id = p_venue AND user_id = uid AND kind = 'link' AND status = 'sent' AND NOT _space_link_live(p_venue);
    IF can_edit_space(p_venue) OR EXISTS (SELECT 1 FROM space_requests WHERE venue_id = p_venue AND user_id = uid AND kind = 'link' AND status IN ('new', 'sent')) THEN RETURN; END IF;
    IF (SELECT count(*) FROM space_requests WHERE user_id = uid AND kind = 'link' AND created_at >= _space_kst_day()) >= 5 THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_requests (venue_id, user_id, kind) VALUES (p_venue, uid, 'link') ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION public.tell_space_wrong(p_venue uuid, p_body text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t text := _space_text(p_body, true);
BEGIN
    IF NOT can_edit_space(p_venue) THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
    IF char_length(t) NOT BETWEEN 2 AND 500 THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = 'body'; END IF;
    IF (SELECT count(*) FROM space_requests WHERE user_id = auth.uid() AND kind = 'wrong' AND created_at >= _space_kst_day()) >= 10 THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_requests (venue_id, user_id, kind, body) VALUES (p_venue, auth.uid(), 'wrong', t);
END $$;

/* 링크 화면이 로그인 전에 보는 것. 여는 것만으로는 쓰이지 않는다(메신저가 링크를 미리 열어 본다) */
CREATE OR REPLACE FUNCTION public.space_link_state(p_token text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce((SELECT jsonb_build_object('venue_id', l.venue_id, 'name', v.name, 'start', CASE WHEN _space_edit_on() THEN NULL ELSE space_edit_start() END, 'state',
        CASE WHEN l.used_at IS NOT NULL THEN 'used' WHEN l.revoked_at IS NOT NULL OR NOT _space_open(l.venue_id) THEN 'revoked' WHEN l.expires_at <= now() THEN 'expired' ELSE 'ok' END)
        FROM space_links l JOIN venues v ON v.id = l.venue_id WHERE l.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')), '{"state": "invalid"}'::jsonb)
$$;

CREATE OR REPLACE FUNCTION public.use_space_link(p_token text) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); l space_links;
BEGIN
    IF uid IS NULL THEN RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001'; END IF;
    IF coalesce(is_admin(), false) THEN RAISE EXCEPTION 'admin_account' USING ERRCODE = 'P0001'; END IF;   -- 운영자가 열어 보다가 공간의 링크를 써 버리지 않게
    IF NOT _space_edit_on() THEN RAISE EXCEPTION 'not_yet' USING ERRCODE = 'P0001'; END IF;
    SELECT * INTO l FROM space_links WHERE token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex') FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'link_invalid' USING ERRCODE = 'P0001'; END IF;
    IF l.used_at IS NOT NULL THEN
        IF l.used_by = uid AND _space_editor_ok(l.venue_id, uid) THEN RETURN l.venue_id; END IF;   -- 두 번 누른 것
        RAISE EXCEPTION 'link_used' USING ERRCODE = 'P0001';
    END IF;
    IF l.revoked_at IS NOT NULL OR NOT _space_open(l.venue_id) THEN RAISE EXCEPTION 'link_revoked' USING ERRCODE = 'P0001'; END IF;
    IF l.expires_at <= now() THEN RAISE EXCEPTION 'link_expired' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_editors (venue_id, user_id, via) VALUES (l.venue_id, uid, 'link')
        ON CONFLICT (venue_id, user_id) WHERE revoked_at IS NULL DO UPDATE SET via = 'link';           -- 협약으로 얻은 권한이 있으면 링크 권한으로 바꾼다
    UPDATE space_links SET used_at = now(), used_by = uid WHERE id = l.id;
    UPDATE space_requests SET status = 'done', handled_at = now() WHERE kind = 'link' AND status IN ('new', 'sent') AND (id = l.request_id OR (venue_id = l.venue_id AND user_id = uid));
    RETURN l.venue_id;
END $$;

CREATE OR REPLACE FUNCTION public.space_photo_slots(p_venue uuid, p_n int) RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE res text[];
BEGIN
    IF NOT can_edit_space(p_venue) THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
    IF p_n IS NULL OR p_n NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = 'photos'; END IF;
    PERFORM pg_advisory_xact_lock(hashtext('space_photos:' || p_venue::text));
    IF (SELECT count(*) FROM space_photos WHERE venue_id = p_venue AND created_at >= _space_kst_day()) + p_n > 40 THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
    WITH ins AS (INSERT INTO space_photos (name, venue_id, user_id) SELECT replace(gen_random_uuid()::text, '-', '') || '.jpg', p_venue, auth.uid() FROM generate_series(1, p_n) RETURNING name)
    SELECT array_agg(name) INTO res FROM ins;
    RETURN res;
END $$;

/* 바꾼 칸만 받아 저장한다. p_rev 는 화면을 열 때의 판 번호 — 그 사이 다른 사람이 저장했으면 stale */
CREATE OR REPLACE FUNCTION public.save_space_edit(p_venue uuid, p_rev int, p_changes jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    cur space_page_edits; adm boolean := coalesce(is_admin(), false);
    k text; v jsonb; nv jsonb; names text[]; old_names text[]; n text; ent text; log jsonb := '[]'::jsonb; nd jsonb; entry jsonb;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001'; END IF;
    IF NOT can_edit_space(p_venue) THEN RAISE EXCEPTION 'not_allowed' USING ERRCODE = '42501'; END IF;
    IF p_changes IS NULL OR jsonb_typeof(p_changes) <> 'object' OR p_changes = '{}'::jsonb OR pg_column_size(p_changes) > 60000 THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_page_edits (venue_id) VALUES (p_venue) ON CONFLICT DO NOTHING;
    SELECT * INTO cur FROM space_page_edits WHERE venue_id = p_venue FOR UPDATE;
    IF cur.rev <> coalesce(p_rev, -1) THEN RAISE EXCEPTION 'stale' USING ERRCODE = 'P0001'; END IF;
    IF NOT adm AND (SELECT count(*) FROM space_edits WHERE venue_id = p_venue AND NOT by_admin AND at >= _space_kst_day()) >= 30 THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
    nd := cur.data;
    FOR k, v IN SELECT * FROM jsonb_each(p_changes) LOOP
        IF k = 'photos' THEN
            nv := 'null'::jsonb;
            IF jsonb_typeof(v) = 'object' AND jsonb_typeof(v -> 'names') = 'array' THEN
                SELECT coalesce(array_agg(x ORDER BY o), '{}') INTO names FROM jsonb_array_elements_text(v -> 'names') WITH ORDINALITY t(x, o);
                SELECT coalesce(array_agg(x), '{}') INTO old_names FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(cur.data #> '{photos,v,names}') = 'array' THEN cur.data #> '{photos,v,names}' ELSE '[]'::jsonb END) x;
                IF cardinality(names) > 10 OR cardinality(names) <> (SELECT count(DISTINCT x) FROM unnest(names) x) THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
                FOREACH n IN ARRAY names LOOP
                    IF n IS NULL OR NOT _space_photo_of(p_venue, n) THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
                    IF NOT (n = ANY (old_names)) THEN      -- 다른 사람이 그 사이 빼서 공개 사본이 없는 사진은 싣지 않는다
                        IF EXISTS (SELECT 1 FROM space_photos WHERE name = n) AND (v -> 'consent') IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'photo_consent' USING ERRCODE = 'P0001', DETAIL = k; END IF;
                        IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'venue-photos' AND name = n) THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
                    END IF;
                END LOOP;
                ent := v ->> 'entrance';
                IF ent IS NOT NULL AND NOT (ent = ANY (names)) THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k; END IF;
                IF cardinality(names) > 0 THEN nv := jsonb_build_object('names', to_jsonb(names), 'entrance', ent); END IF;
            ELSIF jsonb_typeof(v) <> 'null' THEN RAISE EXCEPTION 'bad_value' USING ERRCODE = 'P0001', DETAIL = k;
            END IF;
        ELSE
            nv := _space_clean(k, v);
        END IF;
        CONTINUE WHEN cur.data ? k AND cur.data #> ARRAY[k, 'v'] = nv;
        entry := jsonb_build_object('v', nv, 'at', now()) || CASE WHEN adm THEN '{"by": "pica"}'::jsonb ELSE '{}'::jsonb END;   -- 운영자가 고친 칸을 «공간이 직접 알려 준 것»으로 적지 않게
        log := log || jsonb_build_object('k', k, 'old', cur.data -> k, 'new', entry);
        nd := jsonb_set(nd, ARRAY[k], entry);
    END LOOP;
    IF jsonb_array_length(log) = 0 THEN RETURN jsonb_build_object('rev', cur.rev, 'saved', 0); END IF;
    UPDATE space_page_edits SET data = nd, rev = cur.rev + 1, updated_at = now() WHERE venue_id = p_venue;
    INSERT INTO space_edits (venue_id, user_id, by_admin, changes, seen_at) VALUES (p_venue, auth.uid(), adm, log, CASE WHEN adm THEN now() END);
    RETURN jsonb_build_object('rev', cur.rev + 1, 'saved', jsonb_array_length(log));
END $$;

-- ───────────── 관리자 함수 ─────────────
CREATE OR REPLACE FUNCTION public._space_admin() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN IF NOT coalesce(is_admin(), false) THEN RAISE EXCEPTION 'admin_only' USING ERRCODE = '42501'; END IF; END $$;

/* 링크를 만들고 토큰을 한 번만 돌려준다. 받을 계정은 피카가 이미 아는 공식 계정. 모르는 공간만 운영자가 확인해 넣는다 */
CREATE OR REPLACE FUNCTION public._space_link_make(p_venue uuid, p_handle text, p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE known text := _space_invite_handle(p_venue); h text := nullif(lower(ltrim(btrim(coalesce(p_handle, '')), '@')), ''); tok text; l space_links;
BEGIN
    IF NOT _space_open(p_venue) THEN RAISE EXCEPTION 'space_closed' USING ERRCODE = 'P0001'; END IF;
    IF known IS NOT NULL AND h IS NOT NULL AND h <> known THEN RAISE EXCEPTION 'handle_mismatch' USING ERRCODE = 'P0001', DETAIL = known; END IF;
    h := coalesce(known, h, _space_handle(p_venue));
    IF h IS NULL OR h !~ '^[a-z0-9._]{1,30}$' THEN RAISE EXCEPTION 'handle_required' USING ERRCODE = 'P0001'; END IF;
    IF p_request IS NOT NULL AND NOT EXISTS (SELECT 1 FROM space_requests WHERE id = p_request AND venue_id = p_venue AND kind = 'link' AND status IN ('new', 'sent')) THEN RAISE EXCEPTION 'request_closed' USING ERRCODE = 'P0001'; END IF;
    tok := left(translate(encode(sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')), 'base64'), '+/=', '-_'), 24);
    UPDATE space_links SET revoked_at = now() WHERE venue_id = p_venue AND used_at IS NULL AND revoked_at IS NULL;
    INSERT INTO space_links (venue_id, token_hash, handle, request_id, expires_at) VALUES (p_venue, encode(sha256(convert_to(tok, 'UTF8')), 'hex'), h, p_request,
        greatest(now(), space_edit_start()::timestamp AT TIME ZONE 'Asia/Seoul') + interval '14 days') RETURNING * INTO l;
    UPDATE space_requests SET status = 'sent', handled_at = now() WHERE id = p_request;
    RETURN jsonb_build_object('id', l.id, 'token', tok, 'handle', h, 'expires_at', l.expires_at);
END $$;
CREATE OR REPLACE FUNCTION public.admin_space_link(p_venue uuid, p_handle text DEFAULT NULL, p_request uuid DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM _space_admin(); RETURN _space_link_make(p_venue, p_handle, p_request); END $$;

/* 협약에 적힌 계정이 신청한 사람의 것이 맞는지(p_ok) 답한다. p_handle 은 화면에 보인 계정 — 그 사이 협약이 바뀌었으면 거절한다 */
CREATE OR REPLACE FUNCTION public.admin_space_partner(p_agreement uuid, p_handle text, p_ok boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    IF p_ok IS NULL OR NOT EXISTS (SELECT 1 FROM partner_agreements WHERE id = p_agreement AND status = 'confirmed' AND withdraw_requested_at IS NULL AND _space_agreed_handle(insta_handle, official_url) = p_handle) THEN
        RAISE EXCEPTION 'handle_changed' USING ERRCODE = 'P0001'; END IF;
    INSERT INTO space_partner_handles (agreement_id, handle, ok) VALUES (p_agreement, p_handle, p_ok) ON CONFLICT (agreement_id) DO UPDATE SET handle = excluded.handle, ok = excluded.ok, checked_at = now();
END $$;
/* 공간의 공식 계정과 같은 계정이 적힌, 확인된 협약(로그인해 보낸 것만). ok: 운영자의 답(답하지 않았으면 null). editor: 그 회원이 이 공간에 이미 가진 권한 live / 끊은 권한 cut / 없음 null */
CREATE OR REPLACE FUNCTION public._space_partner_rows() RETURNS TABLE (id uuid, org_name text, user_id uuid, handle text, at timestamptz, ok boolean, venue_id uuid, editor text) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT DISTINCT a.id, a.org_name, a.user_id, k.h, a.created_at, (SELECT s.ok FROM space_partner_handles s WHERE s.agreement_id = a.id AND s.handle = k.h), i.venue_id,
        (SELECT CASE WHEN bool_or(e.revoked_at IS NULL) THEN 'live' WHEN count(*) > 0 THEN 'cut' END FROM space_editors e WHERE e.venue_id = i.venue_id AND e.user_id = a.user_id)
    FROM partner_agreements a CROSS JOIN LATERAL (SELECT _space_agreed_handle(a.insta_handle, a.official_url) AS h) k
    JOIN venue_survey_invites i ON _space_insta_key(i.handle) = k.h AND i.source = 'target' AND NOT i.revoked
    WHERE a.status = 'confirmed' AND a.withdraw_requested_at IS NULL AND a.user_id IS NOT NULL AND _space_open(i.venue_id)
$$;

/* 링크를 끊으면 그 링크로 보냈다고 표시한 신청은 다시 «새 신청»이 된다 */
CREATE OR REPLACE FUNCTION public.admin_space_link_off(p_link uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE req uuid;
BEGIN
    PERFORM _space_admin();
    UPDATE space_links SET revoked_at = now() WHERE id = p_link AND used_at IS NULL AND revoked_at IS NULL RETURNING request_id INTO req;
    UPDATE space_requests SET status = 'new', handled_at = NULL WHERE id = req AND status = 'sent';
END $$;
CREATE OR REPLACE FUNCTION public.admin_space_editor_off(p_editor uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM _space_admin(); UPDATE space_editors SET revoked_at = now() WHERE id = p_editor AND revoked_at IS NULL; END $$;
CREATE OR REPLACE FUNCTION public.admin_space_request_close(p_request uuid, p_reason text DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    UPDATE space_requests SET status = CASE WHEN kind = 'link' THEN 'rejected' ELSE 'done' END, reason = CASE WHEN kind = 'link' THEN p_reason END, handled_at = now()
    WHERE id = p_request AND status IN ('new', 'sent') AND (kind = 'wrong' OR p_reason IS NOT NULL);
    IF NOT FOUND THEN RAISE EXCEPTION 'request_closed' USING ERRCODE = 'P0001'; END IF;
    UPDATE space_links SET revoked_at = now() WHERE request_id = p_request AND used_at IS NULL AND revoked_at IS NULL;
END $$;
/* 화면에 보인 것(p_upto 번까지)만 본 것으로. 그 사이 새로 고친 것은 남는다 */
CREATE OR REPLACE FUNCTION public.admin_space_seen(p_venue uuid, p_upto bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN PERFORM _space_admin(); UPDATE space_edits SET seen_at = now() WHERE venue_id = p_venue AND id <= p_upto AND seen_at IS NULL; END $$;

/* 한 번 저장한 것을 통째로 전 값으로. 그 뒤에 같은 칸을 또 고쳤으면 거절한다(최근 것부터 되돌린다) */
CREATE OR REPLACE FUNCTION public.admin_space_revert(p_edit bigint) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e space_edits; cur space_page_edits; c jsonb; nd jsonb; log jsonb := '[]'::jsonb;
BEGIN
    PERFORM _space_admin();
    SELECT * INTO e FROM space_edits WHERE id = p_edit;
    IF NOT FOUND THEN RAISE EXCEPTION 'not_found' USING ERRCODE = 'P0001'; END IF;
    SELECT * INTO cur FROM space_page_edits WHERE venue_id = e.venue_id FOR UPDATE;
    nd := cur.data;
    FOR c IN SELECT * FROM jsonb_array_elements(e.changes) LOOP
        IF coalesce(cur.data -> (c ->> 'k'), 'null'::jsonb) IS DISTINCT FROM coalesce(c -> 'new', 'null'::jsonb) THEN RAISE EXCEPTION 'changed_since' USING ERRCODE = 'P0001', DETAIL = c ->> 'k'; END IF;
        nd := CASE WHEN jsonb_typeof(c -> 'old') = 'object' THEN jsonb_set(nd, ARRAY[c ->> 'k'], c -> 'old') ELSE nd - (c ->> 'k') END;
        log := log || jsonb_build_object('k', c ->> 'k', 'old', c -> 'new', 'new', c -> 'old');
    END LOOP;
    UPDATE space_page_edits SET data = nd, rev = cur.rev + 1, updated_at = now() WHERE venue_id = e.venue_id;
    UPDATE space_edits SET reverted_at = now(), seen_at = coalesce(seen_at, now()) WHERE id = e.id;
    INSERT INTO space_edits (venue_id, user_id, by_admin, changes, reverts, seen_at) VALUES (e.venue_id, auth.uid(), true, log, e.id, now());
END $$;

/* 관리자 «공간 설문 › 고치기»가 한 번에 읽는 것 */
CREATE OR REPLACE FUNCTION public.admin_space_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    RETURN jsonb_build_object(
        'requests', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'venue_id', r.venue_id, 'name', v.name, 'who', p.nickname, 'kind', r.kind, 'status', r.status, 'body', r.body, 'at', r.created_at, 'handle', _space_handle(r.venue_id)) ORDER BY r.created_at)
            FROM space_requests r JOIN venues v ON v.id = r.venue_id LEFT JOIN profiles p ON p.id = r.user_id WHERE r.status IN ('new', 'sent')), '[]'::jsonb),
        'links', coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'venue_id', l.venue_id, 'name', v.name, 'handle', l.handle, 'at', l.created_at, 'expires_at', l.expires_at) ORDER BY l.created_at DESC)
            FROM space_links l JOIN venues v ON v.id = l.venue_id WHERE l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at > now()), '[]'::jsonb),
        'partners', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'org', r.org_name, 'who', p.nickname, 'handle', r.handle, 'at', r.at, 'ok', r.ok, 'editor', r.editor, 'venue_id', r.venue_id, 'name', v.name) ORDER BY r.ok NULLS FIRST, v.name)
            FROM _space_partner_rows() r JOIN venues v ON v.id = r.venue_id LEFT JOIN profiles p ON p.id = r.user_id), '[]'::jsonb),
        'editors', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'venue_id', e.venue_id, 'name', v.name, 'who', p.nickname, 'via', e.via, 'at', e.granted_at, 'ok', _space_editor_ok(e.venue_id, e.user_id)) ORDER BY v.name, e.granted_at)
            FROM space_editors e JOIN venues v ON v.id = e.venue_id LEFT JOIN profiles p ON p.id = e.user_id WHERE e.revoked_at IS NULL), '[]'::jsonb),
        'edits', coalesce((SELECT jsonb_agg(x.j ORDER BY x.id DESC) FROM (SELECT d.id, jsonb_build_object('id', d.id, 'venue_id', d.venue_id, 'name', v.name, 'address', v.address, 'who', p.nickname, 'by_admin', d.by_admin, 'at', d.at,
                'changes', d.changes, 'reverts', d.reverts, 'reverted_at', d.reverted_at, 'seen_at', d.seen_at) AS j
            FROM space_edits d JOIN venues v ON v.id = d.venue_id LEFT JOIN profiles p ON p.id = d.user_id ORDER BY d.id DESC LIMIT 200) x), '[]'::jsonb));
END $$;
/* 관리자 메뉴 숫자: 답하지 않은 신청·알림, 아직 보지 않은 고침(공간 수), 아직 답하지 않은 협약 계정(모두 합쳐 하나. 이미 권한을 얻었거나 끊은 회원은 묻지 않는다) */
CREATE OR REPLACE FUNCTION public.admin_space_todo() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
    PERFORM _space_admin();
    RETURN (SELECT jsonb_build_object('count', count(*), 'oldest', min(at)) FROM (
        SELECT created_at AS at FROM space_requests WHERE status = 'new'
        UNION ALL SELECT min(at) FROM space_edits WHERE seen_at IS NULL GROUP BY venue_id
        UNION ALL SELECT min(r.at) FROM _space_partner_rows() r WHERE r.ok IS NULL AND r.editor IS NULL HAVING count(*) > 0) q);
END $$;

-- ───────────── 공간 목록: 직접 고친 공간도 «직접 알려 준 공간»(운영자가 고친 칸·비운 칸만 있는 곳은 아니다) ─────────────
CREATE OR REPLACE FUNCTION public.public_space_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'region', v.region, 'district', v.district,
        'told', EXISTS (
            SELECT 1 FROM venue_surveys s LEFT JOIN venue_survey_invites i ON i.token = s.invite_token
            WHERE coalesce(i.venue_id, s.venue_id) = v.id AND s.part1_at IS NOT NULL
              AND coalesce(i.source, '') <> 'test' AND NOT coalesce(i.revoked, false))
            OR EXISTS (SELECT 1 FROM space_page_edits e, jsonb_each(e.data) d WHERE e.venue_id = v.id AND d.value ->> 'by' IS NULL AND d.value -> 'v' <> 'null'::jsonb)
    ) ORDER BY v.id), '[]'::jsonb)
    FROM venues v
    WHERE v.geo_status = 'confirmed'
      AND NOT EXISTS (SELECT 1 FROM venue_survey_invites n WHERE n.venue_id = v.id AND n.no_page_note IS NOT NULL);
$$;

-- ───────────── 사진 저장소 규칙 ─────────────
/* 방금 이 사람에게 내준 이름인가(1시간) */
CREATE OR REPLACE FUNCTION public.space_photo_mine(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM space_photos WHERE name = p_name AND user_id = auth.uid() AND created_at > now() - interval '1 hour' AND can_edit_space(venue_id))
$$;
/* 이 사람이 고칠 수 있는 공간의 사진인데 지금 페이지에 쓰이지 않는가(공개 사본을 지워도 되는가). 설문 사진은 공간이 사진을 고른 뒤에만 */
CREATE OR REPLACE FUNCTION public.space_photo_unused(p_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (
        SELECT 1 FROM (
            SELECT venue_id, true AS slot FROM space_photos WHERE name = p_name
            UNION SELECT coalesce(i.venue_id, s.venue_id), false FROM venue_surveys s LEFT JOIN venue_survey_invites i ON i.token = s.invite_token WHERE p_name = ANY (s.public_photos)
        ) o LEFT JOIN space_page_edits e ON e.venue_id = o.venue_id
        WHERE o.venue_id IS NOT NULL AND can_edit_space(o.venue_id) AND (o.slot OR coalesce(e.data ? 'photos', false))
          AND NOT coalesce((e.data #> '{photos,v,names}') ? p_name, false))
$$;
DROP POLICY IF EXISTS space_photos_insert ON storage.objects;
CREATE POLICY space_photos_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (
    (bucket_id = 'venue-photos' AND public.space_photo_mine(name)) OR (bucket_id = 'venue-survey-photos' AND left(name, 6) = 'space/' AND public.space_photo_mine(substr(name, 7))));
DROP POLICY IF EXISTS space_photos_unused_read ON storage.objects;
CREATE POLICY space_photos_unused_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'venue-photos' AND public.space_photo_unused(name));
DROP POLICY IF EXISTS space_photos_unused_delete ON storage.objects;
CREATE POLICY space_photos_unused_delete ON storage.objects FOR DELETE TO authenticated USING (bucket_id = 'venue-photos' AND public.space_photo_unused(name));
-- 관리자가 되돌릴 때 원본에서 공개 사본을 다시 만든다
DROP POLICY IF EXISTS venue_photos_admin_insert ON storage.objects;
CREATE POLICY venue_photos_admin_insert ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'venue-photos' AND public.is_admin());

-- ───────────── 실행 권한 (Supabase 는 새 함수에 anon·authenticated 권한을 저절로 준다 — 모두 거둔 뒤 필요한 것만) ─────────────
DO $$ DECLARE f regprocedure; BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname = ANY (ARRAY[
        'space_edit_start', '_space_edit_on', '_space_open', '_space_invite_handle', '_space_handle', '_space_link_live', '_space_agreed_handle', '_space_partner_rows', '_space_partner_ok', '_space_editor_ok', 'can_edit_space', '_space_kst_day', '_space_text', '_space_private', '_space_clean',
        '_space_photo_of', 'public_space_edits', 'open_space_edit', 'ask_space_link', 'tell_space_wrong', 'space_link_state', 'use_space_link', 'space_photo_slots', 'save_space_edit', '_space_admin',
        '_space_link_make', 'admin_space_link', 'admin_space_partner', 'admin_space_link_off', 'admin_space_editor_off', 'admin_space_request_close', 'admin_space_seen', 'admin_space_revert', 'admin_space_board', 'admin_space_todo',
        'space_photo_mine', 'space_photo_unused'])
    LOOP EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f); END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.public_space_edits(uuid), public.space_link_state(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.can_edit_space(uuid), public.open_space_edit(uuid), public.ask_space_link(uuid), public.tell_space_wrong(uuid, text), public.use_space_link(text),
    public.space_photo_slots(uuid, int), public.save_space_edit(uuid, int, jsonb), public.space_photo_mine(text), public.space_photo_unused(text),
    public.admin_space_link(uuid, text, uuid), public.admin_space_partner(uuid, text, boolean), public.admin_space_link_off(uuid), public.admin_space_editor_off(uuid), public.admin_space_request_close(uuid, text), public.admin_space_seen(uuid, bigint),
    public.admin_space_revert(bigint), public.admin_space_board(), public.admin_space_todo() TO authenticated;
