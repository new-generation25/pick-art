-- 공간 안내 설문 ↔ 파트너십 신청을 서로 잇는다 (운영자 2026-12-24 «파트너십 맺을때 공간이면 공간응답 받기 설문 추가 연결 / 공간응답 받기에서도 파트너십 맺기에 대해 안내»).
--  1) get_venue_survey_v2: 그 공간의 파트너십 상태(partner)와 인스타·주소를 함께 돌려준다 — 이미 맺었거나 신청한 곳에는 다시 부탁하지 않고, 신청 칸을 채운다
--  2) my_space_survey_states: 로그인한 사람이 «자기가 보낸 신청»의 공간이 설문에 이미 답했는지·DM 으로 링크를 받았는지. 링크(토큰)는 돌려주지 않는다
-- 비공개 연락처는 어느 쪽에서도 돌려주지 않는다(has_contact 만).

-- 이름 맞추기용 글자. frontend/src/lib/partnerAgreement.ts orgNormName 과 같은 규칙
CREATE OR REPLACE FUNCTION public._space_name_key(p text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
    SELECT nullif(lower(regexp_replace(
        regexp_replace(coalesce(p, ''), '\((재|사|주|유|합|사단|재단)\)|㈜|㈔|재단법인|사단법인|주식회사|유한회사', '', 'g'),
        '[^0-9A-Za-z가-힣]', '', 'g')), '')
$$;
REVOKE ALL ON FUNCTION public._space_name_key(text) FROM PUBLIC, anon, authenticated;

-- 인스타 계정: 계정 칸이 비었으면(2026-12-18 전 신청) 공식 주소에서 읽는다
CREATE OR REPLACE FUNCTION public._space_insta_key(p_handle text, p_url text DEFAULT NULL) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
    SELECT lower(coalesce(nullif(ltrim(btrim(coalesce(p_handle, '')), '@'), ''), substring(p_url from 'instagram\.com/@?([A-Za-z0-9._]+)')))
$$;
REVOKE ALL ON FUNCTION public._space_insta_key(text, text) FROM PUBLIC, anon, authenticated;

-- 같은 공간인가: 계정을 둘 다 알면 계정으로만, 한쪽이라도 모르면 이름으로 본다(lib/spaceHandoff.ts sameSpace 와 같은 규칙 — 이름만 같은 다른 공간을 섞지 않는다)
CREATE OR REPLACE FUNCTION public._space_same(h1 text, n1 text, h2 text, n2 text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
    SELECT coalesce(CASE WHEN h1 IS NOT NULL AND h2 IS NOT NULL THEN h1 = h2 ELSE n1 = n2 END, false)
$$;
REVOKE ALL ON FUNCTION public._space_same(text, text, text, text) FROM PUBLIC, anon, authenticated;

-- confirmed(맺음) > new(신청해서 확인 중) > withdrawn(철회) > null
CREATE OR REPLACE FUNCTION public._space_partner_state(p_handle text, p_name text, p_venue uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    WITH k AS (SELECT public._space_insta_key(p_handle) AS h, public._space_name_key(p_name) AS n),
    a AS (SELECT CASE WHEN x.withdraw_requested_at IS NOT NULL THEN 'withdrawn' ELSE x.status END AS st
          FROM public.partner_agreements x, k
          WHERE x.status IN ('new', 'confirmed', 'withdrawn')
            AND public._space_same(public._space_insta_key(x.insta_handle, x.official_url), public._space_name_key(x.org_name), k.h, k.n)),
    w AS (SELECT x.consent FROM public.whitelist x, k WHERE public._space_insta_key(NULL, x.value) = k.h)
    SELECT CASE
        WHEN EXISTS (SELECT 1 FROM a WHERE st = 'confirmed') THEN 'confirmed'
        WHEN EXISTS (SELECT 1 FROM a WHERE st = 'new') THEN 'new'
        WHEN EXISTS (SELECT 1 FROM a WHERE st = 'withdrawn') THEN 'withdrawn'
        WHEN EXISTS (SELECT 1 FROM public.orgs o, k WHERE o.partner_since IS NOT NULL
                     AND public._space_same(public._space_insta_key(o.insta_handle), public._space_name_key(o.name), k.h, k.n)) THEN 'confirmed'
        WHEN EXISTS (SELECT 1 FROM public.venues v WHERE v.id = p_venue AND v.partner_since IS NOT NULL) THEN 'confirmed'
        -- 신청 이름이 달라도(관객문화협동조합 모퉁이극장) 운영자가 그 계정을 «상시 동의»로 둔 곳은 맺은 곳이다
        WHEN EXISTS (SELECT 1 FROM w WHERE consent = 'standing') THEN 'confirmed'
        WHEN EXISTS (SELECT 1 FROM w WHERE consent = 'withdrawn') THEN 'withdrawn'
        ELSE NULL END
$$;
REVOKE ALL ON FUNCTION public._space_partner_state(text, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.get_venue_survey_v2(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'part2_at', s.part2_at,
        'handle', inv.handle,
        'address', inv.address,
        'partner', public._space_partner_state(inv.handle, inv.target_name, inv.venue_id)
    );
END $function$;

CREATE OR REPLACE FUNCTION public.my_space_survey_states() RETURNS TABLE (agreement_id uuid, state text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
    SELECT a.id,
        CASE WHEN bool_or(i.part1_at IS NOT NULL) THEN 'answered'
             WHEN bool_or(i.sent_at IS NOT NULL) THEN 'sent'
             ELSE 'none' END
    FROM public.partner_agreements a
    LEFT JOIN public.venue_survey_invites i ON NOT i.revoked AND i.source <> 'test'
        AND public._space_same(public._space_insta_key(i.handle), public._space_name_key(i.target_name),
                               public._space_insta_key(a.insta_handle, a.official_url), public._space_name_key(a.org_name))
    WHERE auth.uid() IS NOT NULL AND a.user_id = auth.uid() AND a.status IN ('new', 'confirmed')
    GROUP BY a.id
$$;
REVOKE ALL ON FUNCTION public.my_space_survey_states() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_space_survey_states() TO authenticated;
