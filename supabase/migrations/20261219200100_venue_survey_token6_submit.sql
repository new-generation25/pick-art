-- 공간 설문 셀프 등록이 새 토큰을 6자로 만든다(2026-12-19 운영자 «6자로»). 바뀐 줄은 tok := 한 줄뿐(22자 base64url → _venue_survey_new_token()).
-- 순서: 20261219200000(제약·기존 토큰) 다음, 주소 검사 {6,64} 가 main 에 배포된 뒤에 적용한다.
--   배포 전에 적용하면 라이브 화면이 6자 링크를 «잘못된 링크»로 막아 셀프 응답자가 이어 쓰기 링크를 잃는다.
CREATE OR REPLACE FUNCTION public.submit_venue_survey(p_token text, p_part integer, p_answers jsonb, p_venue jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        contact := coalesce(clean ->> 'c_contact', s.contact_private);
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
                status = 'new', confirmed_at = NULL, confirmed_by = NULL,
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
END $function$;
