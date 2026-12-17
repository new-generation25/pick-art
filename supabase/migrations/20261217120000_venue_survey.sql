-- 공간 안내 설문 (specs/033-venue-survey, 원본 설계 docs/partner/venue_survey_2026-12-17.md 6절)
-- 운영자 2026-12-17 «보내기 전에 설문페이지 만들었어?» «피카에 대한 것과 결과 활용에 대한 내용을 포함해서 랜딩도 만들고».
-- 익명(로그인 없는 공간 담당자)은 표에 직접 닿지 않고 security definer 함수 두 개로만 읽고 쓴다.
-- 연락처(contact_private)는 관리자만 본다 — 토큰으로 다시 열어도 돌려주지 않는다.

-- 문항 검사표: docs/partner/venue_survey_items.json 을 그대로 옮긴다(아래 시드는 collector/tools/venue_survey_seed.py 가 만든다)
CREATE TABLE IF NOT EXISTS public.venue_survey_items (
    id text PRIMARY KEY,
    section text NOT NULL,
    part smallint NOT NULL CHECK (part IN (1, 2)),
    kind text NOT NULL CHECK (kind IN ('single', 'multi', 'text', 'number', 'check', 'url', 'photo')),
    required boolean NOT NULL DEFAULT false,
    options text[],
    max_len int,
    max_pick int,
    applies text[] NOT NULL,
    publish text NOT NULL CHECK (publish IN ('public', 'stat', 'admin'))
);

CREATE TABLE IF NOT EXISTS public.venue_survey_invites (
    token text PRIMARY KEY CHECK (char_length(token) >= 22),
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    target_name text NOT NULL CHECK (char_length(target_name) BETWEEN 1 AND 80),
    handle text,
    type text CHECK (type IN ('theater', 'gallery', 'music', 'special')),
    region text,
    address text,
    consent_kind text,                       -- 대상 목록의 허락 상태(협약·임시 허락·없음) — 보낼 때 참고
    source text NOT NULL DEFAULT 'target' CHECK (source IN ('target', 'self', 'test')),
    created_at timestamptz NOT NULL DEFAULT now(),
    opened_at timestamptz,
    part1_at timestamptz,
    part2_at timestamptz,
    revoked boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX IF NOT EXISTS venue_survey_invites_handle_key ON public.venue_survey_invites (lower(handle)) WHERE handle IS NOT NULL AND source = 'target';

CREATE TABLE IF NOT EXISTS public.venue_surveys (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    invite_token text UNIQUE REFERENCES public.venue_survey_invites(token) ON DELETE CASCADE,
    venue_id uuid REFERENCES public.venues(id) ON DELETE SET NULL,
    survey_version text NOT NULL,
    type text CHECK (type IN ('theater', 'gallery', 'music', 'special')),
    answers jsonb NOT NULL DEFAULT '{}'::jsonb,
    respondent text CHECK (respondent IS NULL OR char_length(respondent) <= 40),
    contact_private text CHECK (contact_private IS NULL OR char_length(contact_private) <= 80),
    consent boolean NOT NULL DEFAULT false,
    photo_consent boolean NOT NULL DEFAULT false,
    self_name text,
    self_address text,
    self_insta text,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'confirmed', 'rejected', 'stale')),
    part1_at timestamptz,
    part2_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    confirmed_at timestamptz,
    confirmed_by text
);

-- 하루 보내기 횟수(토큰당 20번, 토큰 없이 새로 답하는 공간은 사이트 전체 하루 30곳)
CREATE TABLE IF NOT EXISTS public.venue_survey_hits (
    key text NOT NULL,
    day date NOT NULL,
    n int NOT NULL DEFAULT 0,
    PRIMARY KEY (key, day)
);

ALTER TABLE public.venue_survey_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_survey_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_surveys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_survey_hits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS venue_survey_items_admin ON public.venue_survey_items;
CREATE POLICY venue_survey_items_admin ON public.venue_survey_items FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS venue_survey_invites_admin ON public.venue_survey_invites;
CREATE POLICY venue_survey_invites_admin ON public.venue_survey_invites FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS venue_surveys_admin ON public.venue_surveys;
CREATE POLICY venue_surveys_admin ON public.venue_surveys FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS venue_survey_hits_admin ON public.venue_survey_hits;
CREATE POLICY venue_survey_hits_admin ON public.venue_survey_hits FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 하루 횟수 세기. 넘으면 daily_limit
CREATE OR REPLACE FUNCTION public._venue_survey_hit(p_key text, p_max int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cnt int;
BEGIN
    INSERT INTO public.venue_survey_hits (key, day, n) VALUES (p_key, (now() AT TIME ZONE 'Asia/Seoul')::date, 1)
    ON CONFLICT (key, day) DO UPDATE SET n = venue_survey_hits.n + 1
    RETURNING n INTO cnt;
    IF cnt > p_max THEN RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001'; END IF;
END $$;

-- 한 부(part)의 답을 검사해 깨끗한 답만 돌려준다. 빈 값(null·''·[])은 빼고, 모르는 문항·틀린 값은 오류
CREATE OR REPLACE FUNCTION public._venue_survey_clean(p_part int, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    k text; v jsonb; it public.venue_survey_items; s text; n numeric; out jsonb := '{}'::jsonb; arr text[];
BEGIN
    FOR k, v IN SELECT * FROM jsonb_each(p_answers) LOOP
        SELECT * INTO it FROM public.venue_survey_items WHERE id = k AND part = p_part;
        IF NOT FOUND THEN RAISE EXCEPTION 'unknown_item:%', left(k, 40) USING ERRCODE = 'P0001'; END IF;
        IF v = 'null'::jsonb OR v = '""'::jsonb OR v = '[]'::jsonb THEN CONTINUE; END IF;
        IF it.kind = 'single' THEN
            IF jsonb_typeof(v) <> 'string' OR NOT (v #>> '{}') = ANY (it.options) THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
        ELSIF it.kind = 'multi' THEN
            IF jsonb_typeof(v) <> 'array' THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
            SELECT array_agg(value #>> '{}') INTO arr FROM jsonb_array_elements(v);
            IF EXISTS (SELECT 1 FROM jsonb_array_elements(v) e WHERE jsonb_typeof(e.value) <> 'string')
               OR NOT arr <@ it.options
               OR cardinality(arr) <> (SELECT count(DISTINCT a) FROM unnest(arr) a)
               OR cardinality(arr) > coalesce(it.max_pick, cardinality(it.options)) THEN
                RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001';
            END IF;
        ELSIF it.kind = 'text' THEN
            IF jsonb_typeof(v) <> 'string' THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
            s := btrim(v #>> '{}');
            IF s = '' THEN CONTINUE; END IF;
            IF char_length(s) > coalesce(it.max_len, 300) THEN RAISE EXCEPTION 'too_long:%', k USING ERRCODE = 'P0001'; END IF;
            v := to_jsonb(s);
        ELSIF it.kind = 'url' THEN
            s := btrim(coalesce(v #>> '{}', ''));
            IF jsonb_typeof(v) <> 'string' OR s !~* '^https?://[^\s]+$' OR char_length(s) > 500 THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
            v := to_jsonb(s);
        ELSIF it.kind = 'number' THEN
            IF jsonb_typeof(v) <> 'number' THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
            n := (v #>> '{}')::numeric;
            IF n <> trunc(n) OR n < 0 OR n > 1000000 THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
        ELSIF it.kind = 'check' THEN
            IF jsonb_typeof(v) <> 'boolean' THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
        ELSE
            RAISE EXCEPTION 'not_supported:%', k USING ERRCODE = 'P0001';   -- 사진(c_photos)은 아직 받지 않는다
        END IF;
        out := out || jsonb_build_object(k, v);
    END LOOP;
    RETURN out;
END $$;

-- 공간별 링크로 열 때. 연락처는 돌려주지 않는다(has_contact 만)
CREATE OR REPLACE FUNCTION public.get_venue_survey(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE inv public.venue_survey_invites; s public.venue_surveys;
BEGIN
    SELECT * INTO inv FROM public.venue_survey_invites WHERE token = p_token;
    IF NOT FOUND OR inv.revoked THEN RAISE EXCEPTION 'invalid_token' USING ERRCODE = 'P0001'; END IF;
    IF inv.opened_at IS NULL THEN
        UPDATE public.venue_survey_invites SET opened_at = now() WHERE token = p_token;
    END IF;
    SELECT * INTO s FROM public.venue_surveys WHERE invite_token = p_token;
    RETURN jsonb_build_object(
        'name', inv.target_name,
        'type', coalesce(s.type, inv.type),
        'source', inv.source,
        'answers', coalesce(s.answers, '{}'::jsonb),
        'respondent', s.respondent,
        'has_contact', s.contact_private IS NOT NULL,
        'consent', coalesce(s.consent, false),
        'photo_consent', coalesce(s.photo_consent, false),
        'part1_at', s.part1_at,
        'part2_at', s.part2_at
    );
END $$;

-- 한 부씩 보낸다. 그 부의 답은 통째로 바꾼다(비운 칸은 지운다).
-- 토큰 없이 1부를 보내면(«우리 공간도 답하기») p_venue {name, address, insta} 로 그 공간의 링크를 새로 만들어 돌려준다.
CREATE OR REPLACE FUNCTION public.submit_venue_survey(p_token text, p_part int, p_answers jsonb, p_venue jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    inv public.venue_survey_invites;
    s public.venue_surveys;
    clean jsonb;
    tok text := nullif(btrim(coalesce(p_token, '')), '');
    vname text; vaddr text; vinsta text;
    ctype text; vtype text; resp text; contact text; part_ids text[];
    ver constant text := '2026-12-17b';
BEGIN
    IF p_part NOT IN (1, 2) THEN RAISE EXCEPTION 'bad_part' USING ERRCODE = 'P0001'; END IF;
    IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' OR pg_column_size(p_answers) > 20000 THEN
        RAISE EXCEPTION 'bad_answers' USING ERRCODE = 'P0001';
    END IF;
    clean := public._venue_survey_clean(p_part, p_answers);

    IF tok IS NULL THEN
        IF p_part <> 1 THEN RAISE EXCEPTION 'part1_first' USING ERRCODE = 'P0001'; END IF;
        vname := btrim(coalesce(p_venue ->> 'name', ''));
        vaddr := btrim(coalesce(p_venue ->> 'address', ''));
        vinsta := lower(regexp_replace(btrim(coalesce(p_venue ->> 'insta', '')), '^@', ''));
        IF char_length(vname) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'venue_name_required' USING ERRCODE = 'P0001'; END IF;
        IF char_length(vaddr) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'venue_address_required' USING ERRCODE = 'P0001'; END IF;
        IF vinsta <> '' AND vinsta !~ '^[a-z0-9._]{1,30}$' THEN RAISE EXCEPTION 'bad_insta' USING ERRCODE = 'P0001'; END IF;
        PERFORM public._venue_survey_hit('self', 30);
        tok := rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '=');
        INSERT INTO public.venue_survey_invites (token, target_name, handle, address, source)
        VALUES (tok, vname, nullif('@' || vinsta, '@'), vaddr, 'self')
        RETURNING * INTO inv;
    ELSE
        SELECT * INTO inv FROM public.venue_survey_invites WHERE token = tok FOR UPDATE;
        IF NOT FOUND OR inv.revoked THEN RAISE EXCEPTION 'invalid_token' USING ERRCODE = 'P0001'; END IF;
    END IF;
    PERFORM public._venue_survey_hit('tok:' || tok, 20);

    SELECT * INTO s FROM public.venue_surveys WHERE invite_token = tok FOR UPDATE;
    SELECT array_agg(id) INTO part_ids FROM public.venue_survey_items WHERE part = p_part;

    IF p_part = 1 THEN
        ctype := clean ->> 'c_type';
        vtype := CASE
            WHEN ctype LIKE '연극 소극장%' THEN 'theater'
            WHEN ctype LIKE '전시 갤러리%' THEN 'gallery'
            WHEN ctype LIKE '음악 공연장%' THEN 'music'
            WHEN ctype LIKE '특수·복합%' THEN 'special' END;
        IF vtype IS NULL THEN RAISE EXCEPTION 'type_required' USING ERRCODE = 'P0001'; END IF;
        resp := clean ->> 'c_respondent';
        IF resp IS NULL THEN RAISE EXCEPTION 'respondent_required' USING ERRCODE = 'P0001'; END IF;
        contact := coalesce(clean ->> 'c_contact', s.contact_private);   -- 다시 보낼 때 비워 두면 저장된 연락처를 그대로 쓴다
        IF contact IS NULL THEN RAISE EXCEPTION 'contact_required' USING ERRCODE = 'P0001'; END IF;
        IF coalesce((clean ->> 'c_consent')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'consent_required' USING ERRCODE = 'P0001'; END IF;

        IF s.id IS NULL THEN
            INSERT INTO public.venue_surveys (invite_token, venue_id, survey_version, type, answers, respondent, contact_private, consent,
                                              self_name, self_address, self_insta, part1_at)
            VALUES (tok, inv.venue_id, ver, vtype, clean - 'c_respondent' - 'c_contact' - 'c_consent', resp, contact, true,
                    CASE WHEN inv.source = 'self' THEN inv.target_name END, CASE WHEN inv.source = 'self' THEN inv.address END,
                    CASE WHEN inv.source = 'self' THEN inv.handle END, now());
        ELSE
            UPDATE public.venue_surveys SET
                answers = (answers - part_ids) || (clean - 'c_respondent' - 'c_contact' - 'c_consent'),
                type = vtype, respondent = resp, contact_private = contact, consent = true, survey_version = ver,
                status = 'new', confirmed_at = NULL, confirmed_by = NULL,   -- 확인한 답을 고치면 운영자가 다시 확인한다
                part1_at = now(), updated_at = now()
            WHERE id = s.id;
        END IF;
        UPDATE public.venue_survey_invites SET part1_at = now(), type = vtype WHERE token = tok;
    ELSE
        IF s.id IS NULL OR s.part1_at IS NULL THEN RAISE EXCEPTION 'part1_first' USING ERRCODE = 'P0001'; END IF;
        UPDATE public.venue_surveys SET
            answers = (answers - part_ids) || (clean - 'c_photo_consent'),
            photo_consent = coalesce((clean ->> 'c_photo_consent')::boolean, false),
            status = 'new', confirmed_at = NULL, confirmed_by = NULL,
            part2_at = now(), updated_at = now()
        WHERE id = s.id;
        UPDATE public.venue_survey_invites SET part2_at = now() WHERE token = tok;
    END IF;
    RETURN jsonb_build_object('token', tok);
END $$;

REVOKE ALL ON FUNCTION public._venue_survey_hit(text, int) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._venue_survey_clean(int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_venue_survey(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_venue_survey(text, int, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_venue_survey(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_venue_survey(text, int, jsonb, jsonb) TO anon, authenticated;

-- 문항 검사표 시드: docs/partner/venue_survey_items.json (version 2026-12-17b, 94문항)
INSERT INTO public.venue_survey_items (id, section, part, kind, required, options, max_len, max_pick, applies, publish) VALUES
('c_type', 'common', 1, 'single', true, ARRAY['연극 소극장', '전시 갤러리', '음악 공연장(라이브홀·재즈바·작은 음악홀)', '특수·복합 문화공간(영화관·마술·책방·카페·작업실 등)']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('c_programs', 'common', 1, 'multi', true, ARRAY['연극', '뮤지컬', '마술·서커스', '클래식', '재즈', '밴드·대중음악', '국악', '전시', '영화 상영', '강연·북토크', '워크숍·체험', '마켓']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_floor', 'common', 1, 'single', true, ARRAY['1층', '2층 이상', '지하']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_entrance', 'common', 1, 'text', false, NULL, 60, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_elevator', 'common', 1, 'single', true, ARRAY['있음', '없음(계단만)', '1층이라 필요 없음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_wheelchair', 'common', 1, 'single', true, ARRAY['혼자 들어갈 수 있음', '도움을 받으면 들어갈 수 있음', '어려움']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_restroom', 'common', 1, 'single', false, ARRAY['공간 안', '같은 건물(공용)', '없음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_parking', 'common', 1, 'single', true, ARRAY['전용 주차(무료)', '건물·제휴 주차(유료)', '주차 공간 없음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_transit', 'common', 1, 'text', false, NULL, 80, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_booking', 'common', 1, 'multi', true, ARRAY['네이버 예약', '예매처(NOL 티켓·예스24 등)', '인스타 DM', '전화·문자', '구글폼', '현장 구매', '예약 필요 없음', '행사마다 다름']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_booking_url', 'common', 1, 'url', false, NULL, NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_payment', 'common', 1, 'multi', false, ARRAY['카드', '현금', '계좌이체', '현장 결제 없음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_kids', 'common', 1, 'single', false, ARRAY['대부분 행사에 가능', '행사마다 다름', '어린이 입장은 어려움']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_food', 'common', 1, 'single', false, ARRAY['안에서 사서 마실 수 있음', '뚜껑 있는 음료만 들고 들어올 수 있음', '들고 들어올 수 없음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('t_seats', 'theater', 1, 'number', true, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_seat_style', 'theater', 1, 'single', false, ARRAY['의자', '바닥 방석', '둘 다']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_ticket', 'theater', 1, 'single', true, ARRAY['입구에서 이름(전화번호)만 말하면 됨', '예약 문자·화면을 보여 줌', '종이표를 받음', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_seat_assign', 'theater', 1, 'single', true, ARRAY['지정석', '비지정석(먼저 온 순)', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_lobby', 'theater', 1, 'single', false, ARRAY['로비·대기 공간이 있음', '계단·복도에서 기다림', '바로 객석에 들어가 앉음']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_door', 'theater', 1, 'single', true, ARRAY['공연 30분 전', '20분 전', '10분 전', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_late', 'theater', 1, 'single', true, ARRAY['조용히 바로 들어감', '정해진 때만 들어감(장면이 바뀔 때 등)', '시작 뒤에는 못 들어감', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_distance', 'theater', 1, 'single', false, ARRAY['아주 가까움(손 닿을 거리)', '보통', '조금 멂']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_participation', 'theater', 1, 'single', true, ARRAY['자주 있음', '가끔 있음', '거의 없음', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_participation_opt', 'theater', 1, 'single', false, ARRAY['미리 말하면 자리를 바꿔 줌', '따로 없음']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_running', 'theater', 1, 'single', false, ARRAY['60분 안팎', '90분 안팎', '2시간 이상', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_intermission', 'theater', 1, 'single', false, ARRAY['대부분 없음', '대부분 있음', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_photo', 'theater', 1, 'single', true, ARRAY['안 됨', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_curtaincall', 'theater', 1, 'single', true, ARRAY['대부분 됨', '대부분 안 됨', '공연마다 다름']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_after', 'theater', 1, 'single', false, ARRAY['자주 있음', '가끔 있음', '없음']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_genre', 'theater', 1, 'multi', false, ARRAY['코미디', '드라마', '창작 초연', '고전·번안', '어린이·가족극', '1인극·2인극', '실험극', '오픈런(상시 공연)']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_access', 'theater', 1, 'multi', false, ARRAY['한글 자막', '수어 통역', '음성 해설', '해 본 적 없음']::text[], NULL, NULL, ARRAY['theater']::text[], 'public'),
('g_walkin', 'gallery', 1, 'single', true, ARRAY['네, 누구나', '초인종을 누르거나 문을 두드리고', '예약한 사람만']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_door', 'gallery', 1, 'single', false, ARRAY['열어 둠', '닫혀 있지만 열고 들어오면 됨', '잠겨 있음(연락 후 입장)']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_hours', 'gallery', 1, 'text', true, NULL, 40, NULL, ARRAY['gallery']::text[], 'public'),
('g_closed', 'gallery', 1, 'multi', true, ARRAY['월', '화', '수', '목', '금', '토', '일', '공휴일', '전시마다 다름']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_fee', 'gallery', 1, 'single', true, ARRAY['늘 무료', '전시마다 다름', '유료']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_buy_pressure', 'gallery', 1, 'single', true, ARRAY['네, 대부분 보기만 하고 감', '판매가 목적인 전시가 많음']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_staff', 'gallery', 1, 'single', false, ARRAY['늘 있음', '작가·기획자가 있을 때만', '무인']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_talk', 'gallery', 1, 'single', false, ARRAY['청하면 해 줌', '먼저 말을 걸어 설명함', '설명 자료만 있음']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_photo', 'gallery', 1, 'single', true, ARRAY['자유롭게 찍어도 됨', '플래시 없이 됨', '안 됨', '전시마다 다름']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_stay', 'gallery', 1, 'single', false, ARRAY['15분 안팎', '30분 안팎', '1시간 이상']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_opening', 'gallery', 1, 'single', false, ARRAY['전시마다 거의 엶', '가끔 엶', '열지 않음']::text[], NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_kids_note', 'gallery', 1, 'text', false, NULL, 60, NULL, ARRAY['gallery']::text[], 'public'),
('m_form', 'music', 1, 'single', true, ARRAY['스탠딩 라이브 위주', '좌석 음악회 위주', '둘 다']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_genre', 'music', 1, 'multi', true, ARRAY['인디·록', '재즈', '힙합·전자', '포크·어쿠스틱', '클래식', '국악', '월드뮤직']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_capacity', 'music', 1, 'number', true, NULL, NULL, NULL, ARRAY['music']::text[], 'public'),
('m_price', 'music', 1, 'single', false, ARRAY['무료', '1만 원 미만', '1만~3만 원', '3만 원 이상', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_drink', 'music', 1, 'single', true, ARRAY['1드링크 필수', '사 마실 수 있음(필수 아님)', '판매하지 않음']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_drink_price', 'music', 1, 'number', false, NULL, NULL, NULL, ARRAY['music']::text[], 'public'),
('m_minor', 'music', 1, 'single', true, ARRAY['들어올 수 있음', '보호자와 함께면 됨', '공연마다 다름', '들어올 수 없음']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_entry_order', 'music', 1, 'single', false, ARRAY['예매 번호순', '먼저 온 순', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_locker', 'music', 1, 'single', false, ARRAY['물품보관함·옷 맡기는 곳 있음', '없음']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_reentry', 'music', 1, 'single', false, ARRAY['됨(손등 도장 등)', '안 됨', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_earplug', 'music', 1, 'single', false, ARRAY['무료로 줌', '판매함', '없음']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_start', 'music', 1, 'single', false, ARRAY['정각에 시작', '보통 10~20분 뒤 시작', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_seat_assign', 'music', 1, 'single', false, ARRAY['지정석', '비지정석(먼저 온 순)', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_late', 'music', 1, 'single', false, ARRAY['곡과 곡 사이에 들어감', '조용히 바로 들어감', '시작 뒤에는 못 들어감', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_applause', 'music', 1, 'single', false, ARRAY['악장 사이에는 치지 않도록 안내함', '따로 안내하지 않음(편하게)', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_dress', 'music', 1, 'single', false, ARRAY['편한 옷 괜찮음', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_photo', 'music', 1, 'single', true, ARRAY['자유', '플래시·긴 영상만 안 됨', '연주 중엔 안 되고 커튼콜·앙코르만 됨', '공연마다 다름']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('m_open_stage', 'music', 1, 'single', false, ARRAY['정기적으로 있음', '가끔 있음', '없음']::text[], NULL, NULL, ARRAY['music']::text[], 'public'),
('x_what', 'special', 1, 'multi', true, ARRAY['영화 상영', '마술·서커스 공연', '책방·북토크', '카페에서 공연·전시', '작업실 공개', '공방 체험', '레지던시(작가 머무는 곳)', '모임·강연', '대관']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('x_visit', 'special', 1, 'single', true, ARRAY['운영 시간에는 언제든', '예약하면 됨', '행사 때만 엶']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('x_hours', 'special', 1, 'text', false, NULL, 40, NULL, ARRAY['special']::text[], 'public'),
('x_do', 'special', 1, 'multi', true, ARRAY['구경만 해도 됨', '음료 주문', '책·물건 사기', '체험 참여', '모임 참여', '행사 관람']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('x_regular', 'special', 1, 'text', false, NULL, 60, NULL, ARRAY['special']::text[], 'public'),
('x_fee', 'special', 1, 'single', true, ARRAY['무료', '음료 주문이 입장료 대신', '행사마다 다름', '입장료 있음']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('x_capacity', 'special', 1, 'number', false, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_late', 'special', 1, 'single', false, ARRAY['들어갈 수 있음', '10분 안쪽까지만', '들어갈 수 없음', '행사마다 다름']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('x_after_talk', 'special', 1, 'single', false, ARRAY['자주 있음', '가끔 있음', '없음']::text[], NULL, NULL, ARRAY['special']::text[], 'public'),
('c_respondent', 'submit', 1, 'text', true, NULL, 40, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('c_contact', 'submit', 1, 'text', true, NULL, 80, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('c_consent', 'submit', 1, 'check', true, NULL, NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('s_oneline', 'story', 2, 'text', false, NULL, 60, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('s_worry', 'story', 2, 'multi', false, ARRAY['비쌀 것 같다', '아는 사람만 가는 곳 같다', '혼자 가면 어색할 것 같다', '조용히 해야 해서 불편할 것 같다', '옷을 차려입어야 할 것 같다', '공연·작품을 이해 못 할 것 같다', '뭔가 사야 할 것 같다', '입구 찾기 어려울 것 같다', '관객 참여를 시킬 것 같다']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('s_worry_answer', 'story', 2, 'text', false, NULL, 80, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('s_first_q', 'story', 2, 'text', false, NULL, 60, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('s_tip', 'story', 2, 'text', false, NULL, 80, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('s_story', 'story', 2, 'text', false, NULL, 300, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('n_open_year', 'numbers', 2, 'number', false, NULL, NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_operator', 'numbers', 2, 'single', false, ARRAY['개인', '회사(법인)', '협동조합', '비영리 단체·법인', '극단·단체가 직접 운영', '기타']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_staff', 'numbers', 2, 'single', false, ARRAY['상근 없음(겸업·자원봉사)', '1명', '2~3명', '4명 이상']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_events_year', 'numbers', 2, 'single', false, ARRAY['10건 미만', '10~29건', '30~59건', '60~99건', '100건 이상']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_rental', 'numbers', 2, 'single', false, ARRAY['직접 기획 위주', '반반', '대관 위주', '대관하지 않음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_audience', 'numbers', 2, 'single', false, ARRAY['10명 미만', '10~29명', '30~59명', '60~99명', '100명 이상']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_first_ratio', 'numbers', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_solo_ratio', 'numbers', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_age', 'numbers', 2, 'multi', false, ARRAY['10대', '20대', '30대', '40대', '50대', '60대 이상', '고르게']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_channel', 'numbers', 2, 'multi', false, ARRAY['인스타그램', '네이버 검색·지도', '지인 소개', '현수막·전단', '예매처', '단골', '피카']::text[], NULL, 3, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('n_hardest', 'numbers', 2, 'multi', false, ARRAY['관객 모으기', '홍보', '임대료·운영비', '일할 사람', '공연·작품 섭외', '시설', '기타']::text[], NULL, 2, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'stat'),
('p_cooperate', 'together', 2, 'multi', false, ARRAY['공간 사진 제공', '피카가 찍으러 방문', '짧은 인터뷰', '소개 글 미리 보고 고쳐 주기', '지금은 어려움']::text[], NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('p_want', 'together', 2, 'text', false, NULL, 100, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin'),
('c_photos', 'together', 2, 'photo', false, NULL, NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'public'),
('c_photo_consent', 'together', 2, 'check', false, NULL, NULL, NULL, ARRAY['theater', 'gallery', 'music', 'special']::text[], 'admin')
ON CONFLICT (id) DO UPDATE SET section = EXCLUDED.section, part = EXCLUDED.part, kind = EXCLUDED.kind, required = EXCLUDED.required,
    options = EXCLUDED.options, max_len = EXCLUDED.max_len, max_pick = EXCLUDED.max_pick, applies = EXCLUDED.applies, publish = EXCLUDED.publish;

-- 공간 안내 설문 초대 링크 (specs/033-venue-survey). collector/tools/venue_survey_seed.py invites 로 만들었다.
-- 대상: docs/partner/venue_survey_targets.json 중 연락 계정이 있는 158곳. 토큰은 128비트 난수(base64url 22자).
-- 공간 표(venues)에 같은 이름(또는 다른 표기)이 있으면 venue_id 를 잇는다. 같은 계정은 다시 넣지 않는다.
INSERT INTO public.venue_survey_invites (token, venue_id, target_name, handle, type, region, address, consent_kind, source)
SELECT rtrim(translate(encode(extensions.gen_random_bytes(16), 'base64'), '+/', '-_'), '='),
       (SELECT v.id FROM public.venues v WHERE v.name = t.name OR t.name = ANY (v.aliases) ORDER BY (v.name = t.name) DESC LIMIT 1),
       t.name, t.handle, t.type, t.region, t.address, t.consent_kind, 'target'
FROM (VALUES
('어댑터씨어터(1관·2관)', '@adapter.theater', 'theater', '부산', '부산광역시 수영구 광남로 102', '임시 허락'),
('BNK부산은행 조은극장', '@joeuntheatre_new', 'theater', '부산', '부산광역시 중구 구덕로34번길 4 뉴남포빌딩 3층', '임시 허락'),
('현장아트홀', '@hj_theater', 'theater', '진주', '경상남도 진주시 진주대로 1038', '임시 허락'),
('일터 소극장', '@ej_theater', 'theater', '부산', '부산광역시 동구 자성로141번길 13', '임시 허락'),
('에저또소극장', '@ejotto_theatre', 'theater', '부산', '부산광역시 남구 수영로293번길 42', '임시 허락'),
('나다소극장', '@nadatheater2015', 'theater', '부산', '부산광역시 남구 용소로40번길 11 지하1층 나다소극장', '없음'),
('가온아트홀', '@gaonarthall', 'theater', '부산', '부산광역시 동구 자성로133번길 10 천일고속빌딩 지하1층', '없음'),
('나비아트홀', '@nabiarthall', 'theater', '창원', '경상남도 창원시 성산구 용지로169번길 11-13 세원상가 3층', '없음'),
('사랑새아트홀', '@lovebirds_arthall', 'theater', '창원', '경상남도 창원시 성산구 용지로169번길 11-26 3층 사랑새아트홀', '없음'),
('소극장 빨간객석', '@red_theater_', 'theater', '창원', '경상남도 창원시 마산합포구 오동동14길 62 지하1층 소극장 빨간객석', '없음'),
('용천지랄소극장', '@nurie_1997', 'theater', '부산', '부산광역시 남구 용소로13번길 36-1', '없음'),
('해바라기소극장', '@bara_16007047', 'theater', '부산', '부산광역시 남구 용소로13번길 30 대명빌딩 부산 해바라기소극장', '없음'),
('회현동소극장', '@hoehyeon.theater', 'theater', '김해', '경상남도 김해시 분성로 259 4층', '없음'),
('KNN시어터(극단지우)', '@knntheater.official', 'theater', '부산', NULL, '없음'),
('가마골소극장', '@kamagoltheater', 'theater', '경남', NULL, '없음'),
('공놀이클럽', '@_ballplayclub', 'theater', '부산', NULL, '없음'),
('더 스튜디오 화담', '@playgroup_hwadam', 'theater', '부산', NULL, '없음'),
('소극장 주말', '@jumalcomedy.busan', 'theater', '부산', NULL, '없음'),
('중원씨어터', '@joongwontheater', 'theater', '진주', NULL, '없음'),
('공간 태오', '@space.teo.busan', 'gallery', '부산', '부산광역시 수영구 연수로357번길 27 2층 공간태오', '협약'),
('성원아트갤러리', '@sungwonartgallery', 'gallery', '부산', '부산광역시 동래구 아시아드대로 250 1층 성원아트갤러리', '협약'),
('스페이스167', '@space167_official', 'gallery', '부산', '부산광역시 수영구 광안로22번길 60 2층', '협약'),
('18-1갤러리', '@santafair18_1', 'gallery', '부산', '부산광역시 중구 대청로141번길 18-1 1,2층', '임시 허락'),
('오픈스페이스 배', '@openspacebae', 'gallery', '부산', '부산광역시 중구 동광길 43', '임시 허락'),
('갤러리 아리랑', '@arirangallery_official', 'gallery', '부산', '부산광역시 해운대구 마린시티1로 127 마린시티1로127 대우아라트리움 2층 205호', '임시 허락'),
('갤러리한스', '@hepburn_bom_gallery_hans', 'gallery', '부산', '부산광역시 기장군 일광읍 이천6길 7 1층', '임시 허락'),
('산목&휘갤러리', '@sanmok_hwi_gallery', 'gallery', '부산', '부산광역시 해운대구 좌동순환로 23 산목&휘 갤러리', '임시 허락'),
('솔트갤러리 SALT', '@saltgallery_official', 'gallery', '부산', '부산광역시 금정구 금샘로 538 지하1층', '임시 허락'),
('스페이스 원지', '@space__onez', 'gallery', '부산', '부산광역시 영도구 봉래나루로 214 스페이스 원지', '임시 허락'),
('스페이스 포포', '@space.fofo', 'gallery', '부산', '부산광역시 금정구 금정로 79 3층', '임시 허락'),
('진주문고 본점 1층 아트스페이스 진주', '@jinjumoongo', 'gallery', '진주', '경상남도 진주시 진양호로240번길 8 진주문고', '임시 허락'),
('프랙티스 유기력', '@practice.ygr', 'gallery', '부산', '부산광역시 중구 대청로53번길 8', '임시 허락'),
('프로젝트 아이', '@hi.aaay', 'gallery', '창원', '경상남도 창원시 성산구 외동반림로262번길 13', '임시 허락'),
('갤러리 세렌스페이스', '@gallery_serenespace', 'gallery', '부산', NULL, '임시 허락'),
('제이작업실', '@j2artspace', 'gallery', '부산', NULL, '임시 허락'),
('갤러리 조이', '@gallery__joy', 'gallery', '부산', '부산광역시 해운대구 달맞이길65번길 56 CK빌딩 1층 갤러리조이', '없음'),
('고은사진미술관', '@goeun_museum_of_photography', 'gallery', '부산', '부산광역시 해운대구 해운대로452번길 16', '없음'),
('갤러리 궁', '@gallery_gung', 'gallery', '부산', '부산광역시 해운대구 좌동로 21', '없음'),
('갤러리 세아', '@gallery.se.a', 'gallery', '부산', '부산광역시 부산진구 중앙대로666번길 50 상가동 B107-6호', '없음'),
('갤러리 인터페이스', '@gallery_interface', 'gallery', '부산', '부산광역시 부산진구 신천대로220번길 65 상가동 B103호 (일, 월 휴관)', '없음'),
('디오티미술관', '@dot_museum', 'gallery', '부산', '부산광역시 금정구 금샘로 35', '없음'),
('맥화랑', '@gallerymac', 'gallery', '부산', '부산광역시 해운대구 달맞이길117번나길 162 2층 맥화랑', '없음'),
('소울아트스페이스', '@soulartspace', 'gallery', '부산', '부산광역시 해운대구 해운대해변로 30 해운대엑소디움 상가 1층, 2층', '없음'),
('오갤러리', '@ogallery.official', 'gallery', '부산', '부산광역시 해운대구 중동1로19번길 15 1층', '없음'),
('이웰 갤러리', '@ewellgallery', 'gallery', '부산', '부산광역시 수영구 망미번영로110번길 7', '없음'),
('창작공간 두구', '@artspace_dugu', 'gallery', '부산', '부산광역시 금정구 체육공원로399번길 324', '없음'),
('Arise Artspace', '@arise_artspace', 'gallery', '부산', NULL, '없음'),
('LOTUS GALLERY 로터스 갤러리', '@lotusgallery_official', 'gallery', '부산', NULL, '없음'),
('PAC 갤러리', '@pacgallery_official', 'gallery', '진주', NULL, '없음'),
('PAN GALLERY', '@frame_pan_gallery', 'gallery', '부산', NULL, '없음'),
('갤러리 남명', '@gallery_nammyung', 'gallery', '김해', NULL, '없음'),
('갤러리 래(Gallery Rae)', '@gallery_rae', 'gallery', '부산', NULL, '없음'),
('갤러리 미작', '@gallerymizak11', 'gallery', '통영', NULL, '없음'),
('갤러리 서희', '@gallery_seohee', 'gallery', '고성', NULL, '없음'),
('갤러리 예술섬', '@galleryartisland_official', 'gallery', '거제', NULL, '없음'),
('갤러리 오로라(스페이스 나무)', '@spacenamu_galleryaurora', 'gallery', '양산', NULL, '없음'),
('갤러리 플레이리스트', '@galleryplaylist', 'gallery', '부산', NULL, '없음'),
('갤러리 호작', '@galleryhojak', 'gallery', '부산', NULL, '없음'),
('갤러리H', '@gallery___h', 'gallery', '부산', NULL, '없음'),
('갤러리마레 (Gallerymare 큐레이터)', '@ingyumlife', 'gallery', '부산', NULL, '없음'),
('갤러리미고', '@gallerymigo', 'gallery', '김해', NULL, '없음'),
('갤러리봉선화', '@gallery_bongsunwha', 'gallery', '통영', NULL, '없음'),
('갤러리삽(Gallery SAP)', '@gallerysap_official', 'gallery', '부산', NULL, '없음'),
('갤러리아트숲(Gallery Artsoop)', '@gallery__artsoop', 'gallery', '부산', NULL, '없음'),
('갤러리카페707', '@707cafe707', 'gallery', '창원', NULL, '없음'),
('갤러리하스', '@galleryhas', 'gallery', '부산', NULL, '없음'),
('갤러리희', '@galleryhee', 'gallery', '양산', NULL, '없음'),
('공간브로큰', '@spacebroken0', 'gallery', '사천', NULL, '없음'),
('김해 장유 갤러리 담', '@gallery_dame', 'gallery', '김해', NULL, '없음'),
('나무88갤러리', '@88_gallery_official', 'gallery', '진주', NULL, '없음'),
('레오앤갤러리', '@leogallery2024', 'gallery', '부산', NULL, '없음'),
('루시다갤러리', '@lucida_jinju', 'gallery', '진주', NULL, '없음'),
('리나갤러리 부산', '@lina_gallery', 'gallery', '부산', NULL, '없음'),
('리빈갤러리', '@livein_gallery', 'gallery', '부산', NULL, '없음'),
('모제이갤러리 부산', '@mo.jgallery', 'gallery', '부산', NULL, '없음'),
('봄이머무는공간', '@bom_stay', 'gallery', '경남', NULL, '없음'),
('블루브릭 갤러리', '@bluebrick_gallery', 'gallery', '창원', NULL, '없음'),
('비트리 갤러리(부산점)', '@btreegallery', 'gallery', '부산', NULL, '없음'),
('샤갤러리 SHAH GALLERY', '@shahgallery__', 'gallery', '창원', NULL, '없음'),
('소비지 갤러리', '@sobusy_gallery', 'gallery', '부산', NULL, '없음'),
('스페이스 별일', '@byul.il', 'gallery', '부산', NULL, '없음'),
('스페이스 토핑', '@space.toping', 'gallery', '부산', NULL, '없음'),
('아리안갤러리', '@galleryarian1', 'gallery', '부산', NULL, '없음'),
('아이엠 갤러리', '@im_artgallery', 'gallery', '부산', NULL, '없음'),
('아트모아갤러리', '@artmoag', 'gallery', '경남', NULL, '없음'),
('오브제후드 갤러리', '@object_hood', 'gallery', '부산', NULL, '없음'),
('오션갤러리', '@oceangallery1', 'gallery', '부산', NULL, '없음'),
('우주미술관', '@ujumuseum', 'gallery', '사천', NULL, '없음'),
('인사이드 갤러리', '@inside___gallery', 'gallery', '창원', NULL, '없음'),
('전혁림미술관', '@cobaltbluety', 'gallery', '통영', NULL, '없음'),
('카린갤러리', '@carin__official', 'gallery', '부산', NULL, '없음'),
('킴스아트필드미술관', '@kaf_museum', 'gallery', '부산', NULL, '없음'),
('태은갤러리', '@gallery_taeeun_official', 'gallery', '거제', NULL, '없음'),
('해조음미술관', '@haejoum', 'gallery', '거제', NULL, '없음'),
('허먼갤러리', '@galleryhermon', 'gallery', '부산', NULL, '없음'),
('문화공간CCC', '@raumccc', 'music', '부산', '부산광역시 남구 백운포로 47 3층', '협약'),
('브릭홀', '@brick_hall_', 'music', '부산', '부산광역시 남구 용소로19번길 10 지하1층', '협약'),
('기타고라스', '@guitargoras2009', 'music', '부산', '부산광역시 수영구 망미로28번길 19 1층', '협약'),
('음악이주는선물', '@gift_from_music', 'music', '김해', '경상남도 김해시 강동로 81 3층', '임시 허락'),
('센텀아트홀', '@centumarthall', 'music', '부산', '부산광역시 해운대구 센텀중앙로 97 센텀스카이비즈 A동 지하1층B116호', '임시 허락'),
('카페 벨베데레', '@cafe_belvedere_', 'music', '김해', '경상남도 김해시 가야로 219 2층', '임시 허락'),
('비바아첼 챔버홀', '@vivaacell_chamber_hall', 'music', '부산', NULL, '임시 허락'),
('재즈프레소 레코드 바', '@jazzpresso_record', 'music', '부산', NULL, '임시 허락'),
('오방가르드', '@ovantgarde', 'music', '부산', '부산광역시 남구 용소로7번길 15-1 지하 오방가르드', '없음'),
('공간결', '@space_kyul', 'music', '부산', '부산광역시 수영구 광안해변로370번길 9-8 블루오션 4층', '없음'),
('금사락', '@kumsarock', 'music', '부산', '부산광역시 금정구 개좌로 162', '없음'),
('남명아트홀', '@nm_arthall', 'music', '김해', '경상남도 김해시 율하4로 46', '없음'),
('문기타, 문씨어터', '@moonguitar69', 'music', '진주', '경상남도 진주시 석갑로155번길 17-13', '없음'),
('창원 블레이홀', '@bley_hall_', 'music', '창원', '경상남도 창원시 성산구 외동반림로130번길 45', '없음'),
('클라우드아트홀', '@cloud43_arthall', 'music', '창원', '경상남도 창원시 성산구 창원천로94번길 19 102동 4302호', '없음'),
('필슈파스', '@vielspass.official', 'music', '부산', '부산광역시 부산진구 서전로58번길 16 4층', '없음'),
('가람아트홀', '@garamarthall', 'music', '부산', NULL, '없음'),
('거제아트홀', '@geoje_arthall', 'music', '거제', NULL, '없음'),
('경성대 쿠바', '@cubalive26', 'music', '부산', NULL, '없음'),
('바이널언더그라운드 소극장', '@the_vinyl_underground', 'music', '부산', NULL, '없음'),
('브랜잭루프탑(창원 재즈바)', '@branjack_rooftop', 'music', '창원', NULL, '없음'),
('아람아트홀', '@aram_arthall', 'music', '부산', NULL, '없음'),
('유럽길 GIL 아트홀', '@gilart_hall', 'music', '창원', NULL, '없음'),
('카페 다원', '@jinju_dawon', 'music', '진주', NULL, '없음'),
('피아챔버 스튜디오&아트홀', '@piachamber_studio_arthall', 'music', '부산', NULL, '없음'),
('피아체레스튜디오', '@piacerestudio_', 'music', '부산', NULL, '없음'),
('모퉁이극장', '@corner_theater', 'special', '부산', '부산광역시 중구 광복중앙로 13', '협약'),
('드리운 스튜디오', '@driunstudio', 'special', '창원', '경상남도 창원시 성산구 중앙대로 111 평화상가오피스텔 11층 1101호', '협약'),
('봉황예술극장', '@bh_arts_theater', 'special', '김해', '경상남도 김해시 가야의길 16', '협약'),
('전포와일드클럽', '@jeonpowildclub', 'special', '부산', '부산광역시 부산진구 서전로37번길 14-1 지하1층 101호 전포와일드클럽', '임시 허락'),
('낭만시간연구소', '@nangman.lab', 'special', '부산', '부산광역시 동구 초량로 79-6 1층', '임시 허락'),
('예술지구P 전시실 1·2', '@artdistrict_p', 'special', '부산', '부산광역시 금정구 개좌로 162 욱성화학', '임시 허락'),
('히떼 로스터리 광안점', '@hytte_roastery', 'special', '부산', '부산광역시 수영구 수영로510번길 57 2층', '임시 허락'),
('복합문화예술공간 MERGE?', '@openarts_merge', 'special', '부산', NULL, '임시 허락'),
('비온후 책방', '@beonwhobookshop', 'special', '부산', NULL, '임시 허락'),
('서점 크레타', '@bookspace.crete', 'special', '부산', NULL, '임시 허락'),
('언드스페이스(und_space)', '@und_space', 'special', '거제', NULL, '임시 허락'),
('초록마술극장', '@green_magic_theater', 'special', '부산', '부산광역시 금정구 기찰로108번길 49 B1', '없음'),
('문화골목 노가다', '@nogada_pub', 'special', '부산', '부산광역시 남구 용소로13번길 38-1 문화골목 2층', '없음'),
('창원공예오픈스튜디오', '@craft_changwon', 'special', '창원', '경상남도 창원시 의창구 창원대로381번길 9 창원종합버스터미널 공영주차장 1F', '없음'),
('공간 쌀·카페정미소', '@cafe_jungmiso_ssal', 'special', '사천', NULL, '없음'),
('공간 힘', '@spaceheem', 'special', '부산', NULL, '없음'),
('나락서점', '@narakbookshop', 'special', '경남', NULL, '없음'),
('다면적실험실, 부산(ART SPACE FESTIVAL)', '@dmj.lab', 'special', '부산', NULL, '없음'),
('무사이(독립영화관·독립책방)', '@mousai.official', 'special', '부산', NULL, '없음'),
('문화공간;모음', '@artplan_moum', 'special', '거제', NULL, '없음'),
('밤산책방', '@bam_sanchaek_bang', 'special', '부산', NULL, '없음'),
('백제문화클럽', '@room401.kr', 'special', '부산', NULL, '없음'),
('봄날의책방', '@bomnalbookshop', 'special', '통영', NULL, '없음'),
('부산오픈살롱', '@busanopensalon', 'special', '부산', NULL, '없음'),
('북카페 안온', '@bookcafe_anon', 'special', '창원', NULL, '없음'),
('서재이자서점', '@nook_n_book', 'special', '부산', NULL, '없음'),
('스미다 티하우스', '@sumida2_teahouse', 'special', '부산', NULL, '없음'),
('예술in공간', '@yeseulin_', 'special', '창원', NULL, '없음'),
('우연한 서점', '@casualbookshop', 'special', '부산', NULL, '없음'),
('이안아트홀', '@_ianarthall', 'special', '창원', NULL, '없음'),
('인문책방 생의한가운데', '@middle__of__life', 'special', '김해', NULL, '없음'),
('책방 기억의 숲', '@lifestory__books', 'special', '부산', NULL, '없음'),
('책방묘미', '@catbookmyomi', 'special', '김해', NULL, '없음'),
('책방익힘', '@ikhimbooks', 'special', '거제', NULL, '없음'),
('텍스트힙(창원 가로수길 서점)', '@text_hipbooks', 'special', '창원', NULL, '없음'),
('티티새와 나무(동네그림책방)', '@titisae_tree', 'special', '부산', NULL, '없음'),
('피스카인드홈 (책방)', '@peace.kind.home', 'special', '부산', NULL, '없음')
) AS t(name, handle, type, region, address, consent_kind)
WHERE NOT EXISTS (SELECT 1 FROM public.venue_survey_invites i WHERE lower(i.handle) = lower(t.handle) AND i.source = 'target');
