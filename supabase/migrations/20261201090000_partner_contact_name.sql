-- 협약 신청에 «담당자 이름»(필수)을 받는다 (specs/016 덧붙임)
--   운영자 2026-12-01 «협약시 협약하는 사람 이름도 입력칸을 만들어. 전화번호만 있고 이름이 없네» (문화정보 수집 세션에서 받아 넘김).
--   1) partner_agreements.contact_name text: 담당자 이름(1~60자). 담당 연락처(contact_private)와 같이 본인과 관리자만 읽는다
--      (같은 표의 RLS «Member read own agreement»). 공개 화면·단체 페이지에 내보내지 않는다.
--      이미 받은 신청은 비어 있다(NULL) — 관리자 화면은 «—»로 보인다.
--   2) submit_partner_agreement(): contact_name 이 비면 'name_required' 로 막는다. 나머지는 20261128050000 과 같다.
-- 되돌리기: supabase/migrations/20261128050000_partner_fields.sql 의 함수 정의를 다시 실행하고
--           ALTER TABLE public.partner_agreements DROP COLUMN contact_name;
ALTER TABLE public.partner_agreements
    ADD COLUMN IF NOT EXISTS contact_name text CHECK (contact_name IS NULL OR char_length(btrim(contact_name)) BETWEEN 1 AND 60);

COMMENT ON COLUMN public.partner_agreements.contact_name IS
    '담당자 이름(신청서 필수, 2026-12-01부터). 본인·관리자만 읽는다. 공개하지 않는다';

CREATE OR REPLACE FUNCTION public.submit_partner_agreement(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
    uid uuid := auth.uid();
    new_id uuid;
    contact text := btrim(coalesce(p->>'contact_private', ''));
    cname text := btrim(coalesce(p->>'contact_name', ''));
    oname text := btrim(coalesce(p->>'org_name', ''));
    atype text := CASE WHEN p->>'applicant_type' IN ('person', 'org') THEN p->>'applicant_type' ELSE NULL END;
    allowed text[] := ARRAY['공연', '전시', '연극', '뮤지컬', '클래식·오페라', '국악·전통연희', '대중음악', '무용', '서커스·마술',
                            '회화·드로잉', '사진', '조각·설치', '미디어', '공예', '디자인·건축', '서예',
                            '축제', '강연·북토크', '상영회', '마켓', '체험·워크숍', '교육·강좌', '기획', '기타'];
    picked text[] := ARRAY[]::text[];
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001';
    END IF;
    IF cname = '' THEN
        RAISE EXCEPTION 'name_required' USING ERRCODE = 'P0001';
    END IF;
    IF (SELECT count(*) FROM public.partner_agreements WHERE user_id = uid AND created_at > now() - interval '1 day') >= 3 THEN
        RAISE EXCEPTION 'daily_limit' USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.partner_agreements
               WHERE lower(contact_private) = lower(contact) AND lower(org_name) = lower(oname)
                 AND created_at > now() - interval '1 day') THEN
        RAISE EXCEPTION 'duplicate' USING ERRCODE = 'P0001';
    END IF;
    IF jsonb_typeof(p->'fields') = 'array' THEN
        SELECT coalesce(array_agg(a ORDER BY array_position(allowed, a)), ARRAY[]::text[]) INTO picked
        FROM (SELECT DISTINCT x AS a FROM jsonb_array_elements_text(p->'fields') AS x WHERE x = ANY (allowed)) s;
    END IF;
    INSERT INTO public.partner_agreements (
        user_id, org_name, representative, reg_no, official_url, insta_handle, region, contact_private, contact_public,
        agree_listing, agree_collect, image_use, agree_confirm, agree_privacy, extras, terms_version, applicant_type, fields, contact_name)
    VALUES (
        uid, oname, nullif(btrim(coalesce(p->>'representative', '')), ''), nullif(btrim(coalesce(p->>'reg_no', '')), ''),
        btrim(coalesce(p->>'official_url', '')), nullif(p->>'insta_handle', ''), nullif(p->>'region', ''), contact,
        nullif(btrim(coalesce(p->>'contact_public', '')), ''),
        coalesce((p->>'agree_listing')::boolean, false), coalesce((p->>'agree_collect')::boolean, false),
        coalesce(p->>'image_use', ''), coalesce((p->>'agree_confirm')::boolean, false), coalesce((p->>'agree_privacy')::boolean, false),
        CASE WHEN jsonb_typeof(p->'extras') = 'object' THEN p->'extras' ELSE '{}'::jsonb END,
        coalesce(p->>'terms_version', ''), atype, picked, cname)
    RETURNING id INTO new_id;   -- 필수 동의·칸 길이는 표의 CHECK 가 막는다
    RETURN new_id;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_partner_agreement(jsonb) FROM public;
REVOKE EXECUTE ON FUNCTION public.submit_partner_agreement(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.submit_partner_agreement(jsonb) TO authenticated;
