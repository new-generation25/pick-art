-- 공간 안내 설문 v2 공개 전환 (2026-12-19, 판 2026-12-19b). 운영자 «보내기 시작해» → 콘텐츠 질 세션 요청:
--   공개 설문 /venue-survey/[token] 을 v2(사전조사 개요 한 장)로 바꾸고, 2부 사진(10장)도 저장한다.
-- v1 표·함수(venue_survey_items·get/submit_venue_survey)는 그대로 둔다(배포 전까지 라이브 v1 이 쓴다).
-- 익명은 표에 직접 닿지 않고 security definer 함수로만 읽고 쓴다. 연락처는 돌려주지 않는다(has_contact 만).
-- 사진: 비공개 저장소 venue-survey-photos/<토큰>/<이름>.jpg — 1부를 낸 링크만 올릴 수 있고(저장소 정책), 관리자만 본다.

-- 1. 문항 검사표·유형표·판(시드는 맨 아래, collector/tools/venue_survey_seed_v2.py 가 만든다)
CREATE TABLE IF NOT EXISTS public.venue_survey_items_v2 (
    id text PRIMARY KEY,
    section text NOT NULL,
    part smallint NOT NULL CHECK (part IN (1, 2)),
    kind text NOT NULL CHECK (kind IN ('single', 'multi', 'text', 'number', 'check', 'url', 'photo')),
    required boolean NOT NULL DEFAULT false,
    options text[],
    max_len int,
    max_pick int,
    max_num int,
    max_count int,
    applies text[] NOT NULL,
    publish text NOT NULL CHECK (publish IN ('public', 'stat', 'admin'))
);
CREATE TABLE IF NOT EXISTS public.venue_survey_types_v2 (
    id text PRIMARY KEY,
    label text NOT NULL UNIQUE
);
CREATE TABLE IF NOT EXISTS public.venue_survey_meta_v2 (
    one boolean PRIMARY KEY DEFAULT true CHECK (one),
    version text NOT NULL
);
INSERT INTO public.venue_survey_meta_v2 (one, version) VALUES (true, '') ON CONFLICT (one) DO NOTHING;

ALTER TABLE public.venue_survey_items_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_survey_types_v2 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.venue_survey_meta_v2 ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS venue_survey_items_v2_admin ON public.venue_survey_items_v2;
CREATE POLICY venue_survey_items_v2_admin ON public.venue_survey_items_v2 FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS venue_survey_types_v2_admin ON public.venue_survey_types_v2;
CREATE POLICY venue_survey_types_v2_admin ON public.venue_survey_types_v2 FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS venue_survey_meta_v2_admin ON public.venue_survey_meta_v2;
CREATE POLICY venue_survey_meta_v2_admin ON public.venue_survey_meta_v2 FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());

-- 2. 유형 7가지(+ 옛 music: 재분류에서 보류·내부 확인으로 남는 줄)
ALTER TABLE public.venue_survey_invites DROP CONSTRAINT IF EXISTS venue_survey_invites_type_check;
ALTER TABLE public.venue_survey_invites ADD CONSTRAINT venue_survey_invites_type_check
    CHECK (type IN ('theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special', 'music'));
ALTER TABLE public.venue_surveys DROP CONSTRAINT IF EXISTS venue_surveys_type_check;
ALTER TABLE public.venue_surveys ADD CONSTRAINT venue_surveys_type_check
    CHECK (type IN ('theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special', 'music'));

-- 3. 줄마다 확인 상태(confirm_status)와 사진 경로
ALTER TABLE public.venue_surveys ADD COLUMN IF NOT EXISTS confirm jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.venue_surveys ADD COLUMN IF NOT EXISTS photos text[] NOT NULL DEFAULT '{}'::text[];
COMMENT ON COLUMN public.venue_surveys.confirm IS 'v2 개요 줄마다 {키: {status: confirmed|corrected|unknown|varies, value?}}';
COMMENT ON COLUMN public.venue_surveys.photos IS 'v2 2부 사진 — 저장소 venue-survey-photos 안 경로(<토큰>/<이름>), 관리자만 본다';

-- 4. 겹치지 않는 6자 토큰(셀프 등록용. 20261219200000 과 같은 정의)
CREATE OR REPLACE FUNCTION public._venue_survey_new_token()
RETURNS text LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $$
DECLARE t text;
BEGIN
    LOOP
        t := substr(translate(encode(extensions.gen_random_bytes(6), 'base64'), '+/', '-_'), 1, 6);
        EXIT WHEN NOT EXISTS (SELECT 1 FROM public.venue_survey_invites WHERE token = t);
    END LOOP;
    RETURN t;
END $$;
REVOKE ALL ON FUNCTION public._venue_survey_new_token() FROM PUBLIC, anon, authenticated;

-- 5. 한 부의 답 검사(v1 _venue_survey_clean 과 같고 표만 v2, 숫자 상한은 max_num). 사진은 따로(p_photos)
CREATE OR REPLACE FUNCTION public._venue_survey_clean_v2(p_part int, p_answers jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    k text; v jsonb; it public.venue_survey_items_v2; s text; n numeric; out jsonb := '{}'::jsonb; arr text[];
BEGIN
    FOR k, v IN SELECT * FROM jsonb_each(p_answers) LOOP
        SELECT * INTO it FROM public.venue_survey_items_v2 WHERE id = k AND part = p_part;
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
            IF n <> trunc(n) OR n < 0 OR n > coalesce(it.max_num, 1000000) THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
        ELSIF it.kind = 'check' THEN
            IF jsonb_typeof(v) <> 'boolean' THEN RAISE EXCEPTION 'bad_value:%', k USING ERRCODE = 'P0001'; END IF;
        ELSE
            RAISE EXCEPTION 'not_supported:%', k USING ERRCODE = 'P0001';   -- 사진은 p_photos 로
        END IF;
        out := out || jsonb_build_object(k, v);
    END LOOP;
    RETURN out;
END $$;

-- 6. 개요 줄 확인 상태 검사: {키: {status, value?}} — 키 40개까지, value 300자까지
CREATE OR REPLACE FUNCTION public._venue_survey_confirm_v2(p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE k text; v jsonb; st text; val text; out jsonb := '{}'::jsonb; cnt int := 0;
BEGIN
    IF p IS NULL OR p = 'null'::jsonb THEN RETURN '{}'::jsonb; END IF;
    IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'bad_confirm' USING ERRCODE = 'P0001'; END IF;
    FOR k, v IN SELECT * FROM jsonb_each(p) LOOP
        cnt := cnt + 1;
        IF cnt > 40 OR k !~ '^[a-z0-9_]{1,40}$' OR jsonb_typeof(v) <> 'object' THEN RAISE EXCEPTION 'bad_confirm' USING ERRCODE = 'P0001'; END IF;
        st := v ->> 'status';
        IF st IS NULL OR st NOT IN ('confirmed', 'corrected', 'unknown', 'varies') THEN RAISE EXCEPTION 'bad_confirm' USING ERRCODE = 'P0001'; END IF;
        val := btrim(coalesce(v ->> 'value', ''));
        IF char_length(val) > 300 THEN RAISE EXCEPTION 'too_long:confirm' USING ERRCODE = 'P0001'; END IF;
        out := out || jsonb_build_object(k, CASE WHEN val = '' THEN jsonb_build_object('status', st) ELSE jsonb_build_object('status', st, 'value', val) END);
    END LOOP;
    RETURN out;
END $$;

-- 7. 공간별 링크로 열 때: 사전조사 값(prefill)도 돌려준다. 연락처는 돌려주지 않는다
CREATE OR REPLACE FUNCTION public.get_venue_survey_v2(p_token text)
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
        'prefill', inv.prefill,
        'answers', coalesce(s.answers, '{}'::jsonb),
        'confirm', coalesce(s.confirm, '{}'::jsonb),
        'photos', coalesce(cardinality(s.photos), 0),
        'respondent', s.respondent,
        'has_contact', s.contact_private IS NOT NULL,
        'consent', coalesce(s.consent, false),
        'photo_consent', coalesce(s.photo_consent, false),
        'part1_at', s.part1_at,
        'part2_at', s.part2_at
    );
END $$;

-- 8. 한 부씩 보낸다(그 부의 답은 통째로 바꾼다). 1부: p_confirm(개요 줄 확인), 2부: p_photos(올린 사진 경로)
--    토큰 없이 1부를 보내면 p_venue {name, address, insta} 로 그 공간 링크(6자)를 새로 만들어 돌려준다
CREATE OR REPLACE FUNCTION public.submit_venue_survey_v2(p_token text, p_part int, p_answers jsonb, p_confirm jsonb DEFAULT NULL,
                                                         p_venue jsonb DEFAULT NULL, p_photos text[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
    inv public.venue_survey_invites;
    s public.venue_surveys;
    clean jsonb;
    conf jsonb;
    tok text := nullif(btrim(coalesce(p_token, '')), '');
    vname text; vaddr text; vinsta text;
    ctype text; vtype text; resp text; contact text; part_ids text[]; ph text;
    ver text;
BEGIN
    SELECT version INTO ver FROM public.venue_survey_meta_v2;
    IF p_part NOT IN (1, 2) THEN RAISE EXCEPTION 'bad_part' USING ERRCODE = 'P0001'; END IF;
    IF p_answers IS NULL OR jsonb_typeof(p_answers) <> 'object' OR pg_column_size(p_answers) > 20000 THEN
        RAISE EXCEPTION 'bad_answers' USING ERRCODE = 'P0001';
    END IF;
    clean := public._venue_survey_clean_v2(p_part, p_answers);
    conf := public._venue_survey_confirm_v2(p_confirm);

    IF tok IS NULL THEN
        IF p_part <> 1 THEN RAISE EXCEPTION 'part1_first' USING ERRCODE = 'P0001'; END IF;
        vname := btrim(coalesce(p_venue ->> 'name', ''));
        vaddr := btrim(coalesce(p_venue ->> 'address', ''));
        vinsta := lower(regexp_replace(btrim(coalesce(p_venue ->> 'insta', '')), '^@', ''));
        IF char_length(vname) NOT BETWEEN 1 AND 60 THEN RAISE EXCEPTION 'venue_name_required' USING ERRCODE = 'P0001'; END IF;
        IF char_length(vaddr) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'venue_address_required' USING ERRCODE = 'P0001'; END IF;
        IF vinsta <> '' AND vinsta !~ '^[a-z0-9._]{1,30}$' THEN RAISE EXCEPTION 'bad_insta' USING ERRCODE = 'P0001'; END IF;
        PERFORM public._venue_survey_hit('self', 30);
        tok := public._venue_survey_new_token();
        INSERT INTO public.venue_survey_invites (token, target_name, handle, address, source)
        VALUES (tok, vname, nullif('@' || vinsta, '@'), vaddr, 'self')
        RETURNING * INTO inv;
    ELSE
        SELECT * INTO inv FROM public.venue_survey_invites WHERE token = tok FOR UPDATE;
        IF NOT FOUND OR inv.revoked THEN RAISE EXCEPTION 'invalid_token' USING ERRCODE = 'P0001'; END IF;
    END IF;
    PERFORM public._venue_survey_hit('tok:' || tok, 20);

    SELECT * INTO s FROM public.venue_surveys WHERE invite_token = tok FOR UPDATE;
    SELECT array_agg(id) INTO part_ids FROM public.venue_survey_items_v2 WHERE part = p_part;

    IF p_part = 1 THEN
        ctype := clean ->> 'c_type';
        SELECT id INTO vtype FROM public.venue_survey_types_v2 WHERE label = ctype;
        IF vtype IS NULL THEN RAISE EXCEPTION 'type_required' USING ERRCODE = 'P0001'; END IF;
        resp := clean ->> 'c_respondent';
        IF resp IS NULL THEN RAISE EXCEPTION 'respondent_required' USING ERRCODE = 'P0001'; END IF;
        contact := coalesce(clean ->> 'c_contact', s.contact_private);
        IF contact IS NULL THEN RAISE EXCEPTION 'contact_required' USING ERRCODE = 'P0001'; END IF;
        IF coalesce((clean ->> 'c_consent')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'consent_required' USING ERRCODE = 'P0001'; END IF;

        IF s.id IS NULL THEN
            INSERT INTO public.venue_surveys (invite_token, venue_id, survey_version, type, answers, confirm, respondent, contact_private, consent,
                                              self_name, self_address, self_insta, part1_at)
            VALUES (tok, inv.venue_id, ver, vtype, clean - 'c_respondent' - 'c_contact' - 'c_consent', conf, resp, contact, true,
                    CASE WHEN inv.source = 'self' THEN inv.target_name END, CASE WHEN inv.source = 'self' THEN inv.address END,
                    CASE WHEN inv.source = 'self' THEN inv.handle END, now());
        ELSE
            UPDATE public.venue_surveys SET
                answers = (answers - part_ids) || (clean - 'c_respondent' - 'c_contact' - 'c_consent'),
                confirm = conf,
                type = vtype, respondent = resp, contact_private = contact, consent = true, survey_version = ver,
                status = 'new', confirmed_at = NULL, confirmed_by = NULL,
                part1_at = now(), updated_at = now()
            WHERE id = s.id;
        END IF;
        UPDATE public.venue_survey_invites SET part1_at = now(), type = vtype WHERE token = tok;
    ELSE
        IF s.id IS NULL OR s.part1_at IS NULL THEN RAISE EXCEPTION 'part1_first' USING ERRCODE = 'P0001'; END IF;
        IF p_photos IS NOT NULL THEN
            IF cardinality(p_photos) > 10 OR cardinality(p_photos) <> (SELECT count(DISTINCT x) FROM unnest(p_photos) x) THEN
                RAISE EXCEPTION 'bad_photos' USING ERRCODE = 'P0001';
            END IF;
            FOREACH ph IN ARRAY p_photos LOOP
                IF split_part(ph, '/', 1) <> tok OR ph !~ '^[A-Za-z0-9_-]{6,64}/[A-Za-z0-9_-]{1,40}\.(jpg|jpeg|png|webp)$'
                   OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'venue-survey-photos' AND o.name = ph) THEN
                    RAISE EXCEPTION 'bad_photos' USING ERRCODE = 'P0001';
                END IF;
            END LOOP;
        END IF;
        UPDATE public.venue_surveys SET
            answers = (answers - part_ids) || (clean - 'c_photo_consent'),
            photo_consent = coalesce((clean ->> 'c_photo_consent')::boolean, false),
            photos = coalesce(p_photos, photos),
            status = 'new', confirmed_at = NULL, confirmed_by = NULL,
            part2_at = now(), updated_at = now()
        WHERE id = s.id;
        UPDATE public.venue_survey_invites SET part2_at = now() WHERE token = tok;
    END IF;
    RETURN jsonb_build_object('token', tok);
END $$;

REVOKE ALL ON FUNCTION public._venue_survey_clean_v2(int, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public._venue_survey_confirm_v2(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_venue_survey_v2(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.submit_venue_survey_v2(text, int, jsonb, jsonb, jsonb, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_venue_survey_v2(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_venue_survey_v2(text, int, jsonb, jsonb, jsonb, text[]) TO anon, authenticated;

-- 9. 사진 저장소(비공개). 1부를 낸 링크만 <토큰>/ 아래에 올린다. 링크마다 20개까지(10장 + 바꿔 올리기 여유)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('venue-survey-photos', 'venue-survey-photos', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE OR REPLACE FUNCTION public._venue_survey_photo_ok(p_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE tok text := split_part(p_name, '/', 1); inv public.venue_survey_invites; n int;
BEGIN
    IF p_name !~ '^[A-Za-z0-9_-]{6,64}/[A-Za-z0-9_-]{1,40}\.(jpg|jpeg|png|webp)$' THEN RETURN false; END IF;
    SELECT * INTO inv FROM public.venue_survey_invites WHERE token = tok;
    IF NOT FOUND OR inv.revoked OR inv.part1_at IS NULL THEN RETURN false; END IF;
    SELECT count(*) INTO n FROM storage.objects o WHERE o.bucket_id = 'venue-survey-photos' AND split_part(o.name, '/', 1) = tok;
    RETURN n < 20;
END $$;
REVOKE ALL ON FUNCTION public._venue_survey_photo_ok(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public._venue_survey_photo_ok(text) TO anon, authenticated;

DROP POLICY IF EXISTS venue_survey_photos_insert ON storage.objects;
CREATE POLICY venue_survey_photos_insert ON storage.objects FOR INSERT TO anon, authenticated
    WITH CHECK (bucket_id = 'venue-survey-photos' AND public._venue_survey_photo_ok(name));
DROP POLICY IF EXISTS venue_survey_photos_admin_read ON storage.objects;
CREATE POLICY venue_survey_photos_admin_read ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'venue-survey-photos' AND public.is_admin());

-- 10. 시드
-- 시드: frontend/src/content/venue_survey_items.json (판 2026-12-19b)
DELETE FROM public.venue_survey_types_v2;
INSERT INTO public.venue_survey_types_v2 (id, label) VALUES
('theater', '연극·소극장(마술·코미디 포함)'),
('rental_hall', '대관 소공연장·연주홀'),
('live_club', '라이브클럽·인디 공연장'),
('music_bar', '재즈바·음악 바·음악 카페'),
('salon_classical', '하우스콘서트·살롱·실내악홀'),
('gallery', '갤러리·전시공간'),
('special', '책방·카페·레지던시 등 복합 문화공간');
DELETE FROM public.venue_survey_items_v2;
INSERT INTO public.venue_survey_items_v2 (id, section, part, kind, required, options, max_len, max_pick, max_num, max_count, applies, publish) VALUES
('c_type', 'common', 1, 'single', true, ARRAY['연극·소극장(마술·코미디 포함)', '대관 소공연장·연주홀', '라이브클럽·인디 공연장', '재즈바·음악 바·음악 카페', '하우스콘서트·살롱·실내악홀', '갤러리·전시공간', '책방·카페·레지던시 등 복합 문화공간']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('c_programs', 'common', 1, 'multi', true, ARRAY['연극', '뮤지컬', '마술·서커스', '클래식', '재즈', '밴드·대중음악', '국악', '전시', '영화 상영', '강연·북토크', '워크숍·체험', '마켓']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_floor', 'common', 1, 'single', true, ARRAY['1층', '2층 이상', '지하']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_entrance', 'common', 1, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_elevator', 'common', 1, 'single', true, ARRAY['있음', '없음(계단만)', '1층이라 필요 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_wheelchair', 'common', 1, 'single', true, ARRAY['혼자 들어갈 수 있음', '도움을 받으면 들어갈 수 있음', '어려움']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_restroom', 'common', 1, 'single', false, ARRAY['공간 안', '같은 건물(공용)', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_parking', 'common', 1, 'single', true, ARRAY['전용 주차(무료)', '건물·제휴 주차(유료)', '근처 공영·유료 주차장 이용', '주차 공간 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_transit', 'common', 1, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_booking', 'common', 1, 'multi', true, ARRAY['네이버 예약', '예매처(NOL 티켓·예스24 등)', '인스타 DM', '전화·문자', '구글폼', '현장 구매', '예약 필요 없음', '행사마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_booking_url', 'common', 1, 'url', false, NULL, NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_payment', 'common', 1, 'multi', false, ARRAY['카드', '현금', '계좌이체', '현장 결제 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_kids', 'common', 1, 'single', false, ARRAY['대부분 행사에 가능', '행사마다 다름', '어린이 입장은 어려움']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_food', 'common', 1, 'multi', false, ARRAY['안에서 사서 마실 수 있음', '뚜껑 있는 음료는 들고 들어와도 됨', '음식은 들고 들어올 수 없음', '음료·음식 모두 들고 들어올 수 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('t_ticket', 'perf', 1, 'single', true, ARRAY['입구에서 이름(전화번호)만 말하면 됨', '예약 문자·화면을 보여 줌', '종이표를 받음', '손목띠·도장을 받음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_ticket_start', 'perf', 1, 'single', false, ARRAY['공연 1시간 전', '30분 전', '20분 전', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_seat_assign', 'perf', 1, 'single', true, ARRAY['지정석(예매 때 고름)', '비지정석(먼저 온 순)', '예매 번호 순서대로 입장', '표 받은 순서대로', '공간이 정해 줌', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_door', 'perf', 1, 'single', true, ARRAY['공연 30분 전', '20분 전', '10분 전', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_late', 'perf', 1, 'single', true, ARRAY['조용히 바로 들어감', '정해진 때만 들어감(장면·곡이 바뀔 때)', '시작 뒤에는 못 들어감', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_discount', 'perf', 1, 'multi', false, ARRAY['학생·청소년', '장애인', '경로', '재관람', '지역 주민', '예술인', '없음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'salon_classical']::text[], 'public'),
('t_seats', 'theater', 1, 'number', true, NULL, NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_seat_style', 'theater', 1, 'single', false, ARRAY['의자', '바닥 방석', '둘 다']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_lobby', 'theater', 1, 'single', false, ARRAY['로비·대기 공간이 있음', '계단·복도에서 기다림', '바로 객석에 들어가 앉음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_coat', 'theater', 1, 'single', false, ARRAY['객석 안 내 자리', '따로 맡기는 곳이 있어요', '둘 곳이 마땅치 않아요']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_distance', 'theater', 1, 'single', false, ARRAY['아주 가까움(손 닿을 거리)', '보통', '조금 멂']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_participation', 'theater', 1, 'single', true, ARRAY['자주 있음', '가끔 있음', '거의 없음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_participation_opt', 'theater', 1, 'single', false, ARRAY['미리 말하면 자리를 바꿔 줌', '따로 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_running', 'theater', 1, 'single', false, ARRAY['60분 안팎', '90분 안팎', '2시간 이상', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_intermission', 'theater', 1, 'single', false, ARRAY['대부분 없음', '대부분 있음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_restroom_mid', 'theater', 1, 'single', false, ARRAY['다녀와도 돼요', '쉬는 시간에만', '공연 중엔 어려워요', '공연마다 달라요']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_photo', 'theater', 1, 'single', true, ARRAY['안 됨', '됨(플래시 없이)', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_curtaincall', 'theater', 1, 'single', true, ARRAY['대부분 됨', '대부분 안 됨', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_after', 'theater', 1, 'single', false, ARRAY['자주 있음', '가끔 있음', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_genre', 'theater', 1, 'multi', false, ARRAY['코미디', '드라마', '창작 초연', '고전·번안', '어린이·가족극', '1인극·2인극', '실험극', '마술', '스탠드업 코미디', '오픈런(상시 공연)']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_access', 'theater', 1, 'multi', false, ARRAY['한글 자막', '수어 통역', '음성 해설', '해 본 적 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('t_first_seat', 'theater', 1, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('h_seats', 'rental_hall', 1, 'number', true, NULL, NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'public'),
('h_ticket_by', 'rental_hall', 1, 'single', true, ARRAY['공간이 늘 같은 방법으로', '공연마다 기획사가 정함', '섞여 있음']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'admin'),
('h_default', 'rental_hall', 1, 'single', false, ARRAY['네, 기본 안내로 보여 줘도 돼요', '아니요, 공연마다 안내해 주세요']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'admin'),
('m_start', 'rental_hall', 1, 'single', false, ARRAY['정각에 시작', '보통 10~20분 뒤 시작', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'public'),
('m_photo', 'rental_hall', 1, 'single', true, ARRAY['자유', '플래시·긴 영상만 안 됨', '연주 중엔 안 되고 커튼콜·앙코르만 됨', '공연마다 다름', '연주 중엔 안 됨']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall', 'live_club', 'music_bar', 'salon_classical']::text[], 'public'),
('m_capacity', 'live_club', 1, 'number', true, NULL, NULL, NULL, NULL, NULL, ARRAY['live_club', 'music_bar', 'salon_classical']::text[], 'public'),
('l_entry', 'live_club', 1, 'multi', true, ARRAY['예매', '현장 결제', '나갈 때 자율 모금', '무료', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_drink', 'live_club', 1, 'single', true, ARRAY['1드링크 필수', '사 마실 수 있음(필수 아님)', '판매하지 않음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_drink_price', 'live_club', 1, 'number', false, NULL, NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_minor', 'live_club', 1, 'single', true, ARRAY['들어올 수 있음', '보호자와 함께면 됨', '공연마다 다름', '들어올 수 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club', 'music_bar']::text[], 'public'),
('l_id', 'live_club', 1, 'single', false, ARRAY['확인함', '확인 안 함', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('l_stand', 'live_club', 1, 'single', true, ARRAY['서서', '앉아서', '둘 다', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('l_bands', 'live_club', 1, 'text', false, NULL, 40, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_reentry', 'live_club', 1, 'single', false, ARRAY['됨(손등 도장 등)', '안 됨', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_locker', 'live_club', 1, 'single', false, ARRAY['물품보관함·옷 맡기는 곳 있음', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_earplug', 'live_club', 1, 'single', false, ARRAY['무료로 줌', '판매함', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_open_stage', 'live_club', 1, 'single', false, ARRAY['정기적으로 있음', '가끔 있음', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('m_genre', 'live_club', 1, 'multi', true, ARRAY['인디·록', '재즈', '힙합·전자', '포크·어쿠스틱', '클래식', '국악', '월드뮤직']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club', 'music_bar']::text[], 'public'),
('b_hours', 'music_bar', 1, 'text', false, NULL, 50, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_cover', 'music_bar', 1, 'single', true, ARRAY['입장할 때 정해진 금액', '공연 뒤 자율로', '없음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_cover_price', 'music_bar', 1, 'number', false, NULL, NULL, NULL, 1000000, NULL, ARRAY['music_bar']::text[], 'public'),
('b_min_order', 'music_bar', 1, 'single', false, ARRAY['1인 1음료', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_nonalc', 'music_bar', 1, 'single', false, ARRAY['무알코올 음료가 있어요', '술만 있어요']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_sets', 'music_bar', 1, 'text', false, NULL, 40, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_set_ticket', 'music_bar', 1, 'single', false, ARRAY['한 번 내면 끝까지', '셋마다 따로', '해당 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_reserve', 'music_bar', 1, 'single', false, ARRAY['예약하는 게 좋음', '그냥 와도 됨', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_bar_seat', 'music_bar', 1, 'single', false, ARRAY['바 자리가 있어요', '테이블만 있어요']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_talk', 'music_bar', 1, 'single', false, ARRAY['조용히 들어 주세요', '작게는 괜찮아요', '편하게 이야기해도 돼요']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('b_jam', 'music_bar', 1, 'text', false, NULL, 40, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('k_form', 'salon_classical', 1, 'single', true, ARRAY['집·작은 방', '카페·살롱', '작은 연주홀', '교회·성당 등 빌린 공간']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_shoes', 'salon_classical', 1, 'single', false, ARRAY['벗고 들어감', '신고 들어감']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_seat', 'salon_classical', 1, 'single', false, ARRAY['바닥 방석', '의자', '둘 다']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_distance', 'salon_classical', 1, 'single', false, ARRAY['1~2m', '3~5m', '그보다 멀어요']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_talk', 'salon_classical', 1, 'single', false, ARRAY['대부분 함', '가끔', '거의 안 함']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_after', 'salon_classical', 1, 'single', false, ARRAY['대부분 있음', '가끔', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('k_kids', 'salon_classical', 1, 'text', false, NULL, 30, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('m_applause', 'salon_classical', 1, 'single', false, ARRAY['악장 사이에는 치지 않도록 안내함', '따로 안내하지 않음(편하게)', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('m_dress', 'salon_classical', 1, 'single', false, ARRAY['편한 옷 괜찮음', '공연마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('g_walkin', 'gallery', 1, 'single', true, ARRAY['네, 누구나', '초인종을 누르거나 문을 두드리고', '예약한 사람만']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_door', 'gallery', 1, 'single', false, ARRAY['열어 둠', '닫혀 있지만 열고 들어오면 됨', '잠겨 있음(연락 후 입장)']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_hours', 'gallery', 1, 'text', true, NULL, 40, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_closed', 'gallery', 1, 'multi', true, ARRAY['월', '화', '수', '목', '금', '토', '일', '공휴일', '전시마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_fee', 'gallery', 1, 'single', true, ARRAY['늘 무료', '전시마다 다름', '유료']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_buy_pressure', 'gallery', 1, 'single', true, ARRAY['네, 대부분 보기만 하고 감', '판매가 목적인 전시가 많음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_price', 'gallery', 1, 'single', false, ARRAY['가격표가 있음', '물어보면 알려 줌', '판매하지 않음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_staff', 'gallery', 1, 'single', false, ARRAY['늘 있음', '작가·기획자가 있을 때만', '무인']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_talk', 'gallery', 1, 'single', false, ARRAY['청하면 해 줌', '먼저 말을 걸어 설명함', '설명 자료만 있음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_photo', 'gallery', 1, 'single', true, ARRAY['자유롭게 찍어도 됨', '플래시 없이 됨', '안 됨', '전시마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_stay', 'gallery', 1, 'single', false, ARRAY['15분 안팎', '30분 안팎', '1시간 이상']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_opening', 'gallery', 1, 'single', false, ARRAY['전시마다 거의 엶', '가끔 엶', '열지 않음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_opening_open', 'gallery', 1, 'single', false, ARRAY['누구나 와도 돼요', '초대한 분만', '행사마다 달라요']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_artist_day', 'gallery', 1, 'text', false, NULL, 40, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('g_kids_note', 'gallery', 1, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('x_what', 'special', 1, 'multi', true, ARRAY['영화 상영', '마술·서커스 공연', '책방·북토크', '카페에서 공연·전시', '작업실 공개', '공방 체험', '레지던시(작가 머무는 곳)', '모임·강연', '대관']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_visit', 'special', 1, 'single', true, ARRAY['운영 시간에는 언제든', '예약하면 됨', '행사 때만 엶']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_hours', 'special', 1, 'text', false, NULL, 40, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_do', 'special', 1, 'multi', true, ARRAY['구경만 해도 됨', '음료 주문', '책·물건 사기', '체험 참여', '모임 참여', '행사 관람']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_regular', 'special', 1, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_fee', 'special', 1, 'single', true, ARRAY['무료', '음료 주문이 입장료 대신', '행사마다 다름', '입장료 있음']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_capacity', 'special', 1, 'number', false, NULL, NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_late', 'special', 1, 'single', false, ARRAY['들어갈 수 있음', '10분 안쪽까지만', '들어갈 수 없음', '행사마다 다름']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('x_after_talk', 'special', 1, 'single', false, ARRAY['자주 있음', '가끔 있음', '없음']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('c_intro', 'intro', 1, 'text', false, NULL, 250, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_publish_consent', 'intro', 1, 'check', false, NULL, NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('c_respondent', 'submit', 1, 'text', true, NULL, 40, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('c_contact', 'submit', 1, 'text', true, NULL, 80, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('c_consent', 'submit', 1, 'check', true, NULL, NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('s_oneline', 'story', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('s_story', 'story', 2, 'text', false, NULL, 300, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('s_first_q', 'story', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('s_tip', 'story', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('th_works', 'theater_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['theater']::text[], 'stat'),
('th_days', 'theater_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['theater']::text[], 'stat'),
('th_shows', 'theater_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['theater']::text[], 'stat'),
('th_own', 'theater_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['theater']::text[], 'stat'),
('th_audience', 'theater_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['theater']::text[], 'stat'),
('th_first_ratio', 'theater_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'stat'),
('th_solo_ratio', 'theater_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'stat'),
('th_worry', 'theater_2', 2, 'multi', false, ARRAY['배우와 너무 가까울 것 같다', '관객을 무대로 불러낼 것 같다', '늦으면 못 들어갈 것 같다', '아는 사람만 가는 곳 같다', '혼자 가면 어색할 것 같다', '연극을 이해 못 할 것 같다']::text[], NULL, NULL, NULL, NULL, ARRAY['theater']::text[], 'stat'),
('th_worry_answer', 'theater_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('th_first_work', 'theater_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['theater']::text[], 'public'),
('rh_shows', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_days', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_pct_classic', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 100, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_pct_pop', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 100, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_pct_theater', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 100, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_pct_event', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 100, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_audience', 'rental_hall_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_worry', 'rental_hall_2', 2, 'multi', false, ARRAY['공연이 있는 날인지 모르겠다', '입구를 못 찾을 것 같다', '표를 어디서 받는지 모르겠다']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_worry_answer', 'rental_hall_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'public'),
('rh_renters', 'rental_hall_2', 2, 'multi', false, ARRAY['개인 연주자', '공연 단체', '학원·학교', '기업·기관', '기타']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'stat'),
('rh_rental_public', 'rental_hall_2', 2, 'single', false, ARRAY['누리집·인스타에 공개', '문의하면 알려 줌', '공개하지 않음']::text[], NULL, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'public'),
('rh_best_seat', 'rental_hall_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['rental_hall']::text[], 'public'),
('lc_days', 'live_club_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_teams', 'live_club_2', 2, 'number', false, NULL, NULL, NULL, 99, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_debut', 'live_club_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_audience', 'live_club_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_first_ratio', 'live_club_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_solo_ratio', 'live_club_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_worry', 'live_club_2', 2, 'multi', false, ARRAY['무서울 것 같다', '너무 시끄러울 것 같다', '아는 노래가 없으면 어색할 것 같다', '혼자 가면 어색할 것 같다', '서 있기 힘들 것 같다']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'stat'),
('lc_worry_answer', 'live_club_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('lc_first_day', 'live_club_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('lc_meet', 'live_club_2', 2, 'single', false, ARRAY['자주 있음', '가끔 있음', '거의 없음']::text[], NULL, NULL, NULL, NULL, ARRAY['live_club']::text[], 'public'),
('mb_live_days', 'music_bar_2', 2, 'number', false, NULL, NULL, NULL, 7, NULL, ARRAY['music_bar']::text[], 'stat'),
('mb_sets', 'music_bar_2', 2, 'number', false, NULL, NULL, NULL, 20, NULL, ARRAY['music_bar']::text[], 'stat'),
('mb_guests', 'music_bar_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['music_bar']::text[], 'stat'),
('mb_solo_ratio', 'music_bar_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'stat'),
('mb_worry', 'music_bar_2', 2, 'multi', false, ARRAY['비쌀 것 같다', '술을 못 마시면 안 될 것 같다', '재즈를 몰라서 지루할 것 같다', '혼자 가면 어색할 것 같다', '조용히만 있어야 할 것 같다']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'stat'),
('mb_worry_answer', 'music_bar_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('mb_first_time', 'music_bar_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('mb_regulars', 'music_bar_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('mb_request', 'music_bar_2', 2, 'single', false, ARRAY['받음', '가끔', '안 받음']::text[], NULL, NULL, NULL, NULL, ARRAY['music_bar']::text[], 'public'),
('sc_concerts', 'salon_classical_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_talk_concerts', 'salon_classical_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_audience', 'salon_classical_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_first_ratio', 'salon_classical_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_worry', 'salon_classical_2', 2, 'multi', false, ARRAY['박수 타이밍을 몰라서', '옷을 차려입어야 할 것 같다', '곡을 몰라서', '아이와 가면 방해될 것 같다', '집(작은 방)이라 어색할 것 같다']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_worry_answer', 'salon_classical_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('sc_invite', 'salon_classical_2', 2, 'single', false, ARRAY['공간이 초청', '연주자가 대관', '둘 다']::text[], NULL, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'stat'),
('sc_after_scene', 'salon_classical_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('sc_first', 'salon_classical_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['salon_classical']::text[], 'public'),
('ga_shows', 'gallery_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_days', 'gallery_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_own', 'gallery_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_visitors_show', 'gallery_2', 2, 'number', false, NULL, NULL, NULL, 99999, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_visitors_day', 'gallery_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_first_ratio', 'gallery_2', 2, 'single', false, ARRAY['거의 없음', '4명 중 1명쯤', '절반쯤', '절반 넘음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_worry', 'gallery_2', 2, 'multi', false, ARRAY['작품을 사야 할 것 같다', '조용히 해야 해서 불편할 것 같다', '그림을 몰라서', '문이 닫혀 있어서', '사람이 지키고 있어서 말 걸까 봐']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_worry_answer', 'gallery_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('ga_local', 'gallery_2', 2, 'single', false, ARRAY['거의 전부', '절반 넘음', '절반쯤', '적음']::text[], NULL, NULL, NULL, NULL, ARRAY['gallery']::text[], 'stat'),
('ga_first_time', 'gallery_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['gallery']::text[], 'public'),
('sp_events', 'special_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['special']::text[], 'stat'),
('sp_audience', 'special_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['special']::text[], 'stat'),
('sp_daily', 'special_2', 2, 'number', false, NULL, NULL, NULL, 9999, NULL, ARRAY['special']::text[], 'stat'),
('sp_worry', 'special_2', 2, 'multi', false, ARRAY['뭘 하는 곳인지 몰라서', '사지 않고 구경만 해도 될지', '모임이 아는 사람끼리일 것 같아서']::text[], NULL, NULL, NULL, NULL, ARRAY['special']::text[], 'stat'),
('sp_worry_answer', 'special_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('sp_first', 'special_2', 2, 'text', false, NULL, 60, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('sp_only', 'special_2', 2, 'text', false, NULL, 80, NULL, NULL, NULL, ARRAY['special']::text[], 'public'),
('n_open_year', 'ops', 2, 'number', false, NULL, NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('n_operator', 'ops', 2, 'single', false, ARRAY['개인', '회사(법인)', '협동조합', '비영리 단체·법인', '극단·단체가 직접 운영', '기타']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('n_staff', 'ops', 2, 'single', false, ARRAY['상근 없음(겸업·자원봉사)', '1명', '2~3명', '4명 이상']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('n_age', 'ops', 2, 'multi', false, ARRAY['10대', '20대', '30대', '40대', '50대', '60대 이상', '고르게']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('n_channel', 'ops', 2, 'multi', false, ARRAY['인스타그램', '네이버 검색·지도', '지인 소개', '현수막·전단', '예매처', '단골', '피카']::text[], NULL, 3, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('n_hardest', 'ops', 2, 'multi', false, ARRAY['관객 모으기', '홍보', '임대료·운영비', '일할 사람', '공연·작품 섭외', '시설', '기타']::text[], NULL, 2, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'stat'),
('p_cooperate', 'together', 2, 'multi', false, ARRAY['공간 사진 제공', '피카가 찍으러 방문', '짧은 인터뷰', '소개 글 미리 보고 고쳐 주기', '지금은 어려움']::text[], NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('p_want', 'together', 2, 'text', false, NULL, 100, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin'),
('c_photos', 'together', 2, 'photo', false, NULL, NULL, NULL, NULL, 10, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public'),
('c_photo_consent', 'together', 2, 'check', false, NULL, NULL, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'admin');
UPDATE public.venue_survey_meta_v2 SET version = '2026-12-19b';
