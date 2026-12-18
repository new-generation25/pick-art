-- /partners 신청 칸 개편(디자인 세션 시안 docs/design/partners_landing_2026-12-18, 운영자 12/18 «이대로 넘겨»).
-- 근거(DB 47건): 41건이 주소 칸에 인스타만 적어 홈페이지가 없고, 3건은 홈페이지만 적어 인스타가 비었다. 29건은 전화만 적어 이메일이 없다.
-- 새 칸: 홈페이지 · 이메일 · 부산 구·군 · 주로 쓰는 공연장 · 직접 운영하는 공간과 그 주소.
-- reg_no(고유번호) 칸은 화면에서 뺐지만 칼럼과 값(1건)은 지우지 않는다(지울지는 운영자 확인).
-- 옛 양식(official_url 하나·contact_private 하나)으로 보낸 것도 그대로 받는다 — 배포 사이에 옛 화면에서 보내도 실패하지 않게.

ALTER TABLE public.partner_agreements
    ADD COLUMN IF NOT EXISTS homepage text,
    ADD COLUMN IF NOT EXISTS contact_email text,
    ADD COLUMN IF NOT EXISTS district text,
    ADD COLUMN IF NOT EXISTS venue_name text,
    ADD COLUMN IF NOT EXISTS runs_space boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS space_address text;

COMMENT ON COLUMN public.partner_agreements.homepage IS '홈페이지 주소(인스타그램과 둘 중 하나 필수). official_url 은 홈페이지, 없으면 인스타 주소';
COMMENT ON COLUMN public.partner_agreements.contact_email IS '담당 이메일(전화와 둘 중 하나 필수, 공개 안 함). contact_private 는 전화, 없으면 이메일';
COMMENT ON COLUMN public.partner_agreements.district IS 'region=부산일 때 구·군(venues.district 와 같은 이름). 경남은 region 이 시군';
COMMENT ON COLUMN public.partner_agreements.venue_name IS '단체·공간: 주로 쓰는 공연장·전시장(선택)';
COMMENT ON COLUMN public.partner_agreements.runs_space IS '단체·공간: 직접 운영하는 공간이 있다';
COMMENT ON COLUMN public.partner_agreements.space_address IS '단체·공간: 직접 운영하는 공간 도로명 주소(runs_space 일 때)';

CREATE OR REPLACE FUNCTION public.submit_partner_agreement(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
    uid uuid := auth.uid();
    new_id uuid;
    phone text := btrim(coalesce(p->>'contact_private', ''));
    email text := lower(btrim(coalesce(p->>'contact_email', '')));
    contact text;
    cname text := btrim(coalesce(p->>'contact_name', ''));
    oname text := btrim(coalesce(p->>'org_name', ''));
    atype text := CASE WHEN p->>'applicant_type' IN ('person', 'org') THEN p->>'applicant_type' ELSE NULL END;
    insta text := nullif(btrim(coalesce(p->>'insta_handle', '')), '');
    home text := nullif(btrim(coalesce(p->>'homepage', '')), '');
    official text := btrim(coalesce(p->>'official_url', ''));
    reg text := nullif(btrim(coalesce(p->>'region', '')), '');
    dist text := nullif(btrim(coalesce(p->>'district', '')), '');
    regions text[] := ARRAY['창원', '김해', '진주', '통영', '거제', '양산', '밀양', '사천', '함안',
                            '고성', '합천', '거창', '함양', '창녕', '의령', '남해', '하동', '산청', '부산'];
    busan text[] := ARRAY['중구', '서구', '동구', '영도구', '부산진구', '동래구', '남구', '북구', '해운대구',
                          '사하구', '금정구', '강서구', '연제구', '수영구', '사상구', '기장군'];
    allowed text[] := ARRAY['공연', '전시', '연극', '뮤지컬', '클래식·오페라', '국악·전통연희', '대중음악', '무용', '서커스·마술',
                            '회화·드로잉', '사진', '조각·설치', '미디어', '공예', '디자인·건축', '서예',
                            '축제', '강연·북토크', '상영회', '마켓', '체험·워크숍', '교육·강좌', '기획', '기타'];
    picked text[] := ARRAY[]::text[];
    org boolean;
BEGIN
    IF uid IS NULL THEN
        RAISE EXCEPTION 'login_required' USING ERRCODE = 'P0001';
    END IF;
    IF cname = '' THEN
        RAISE EXCEPTION 'name_required' USING ERRCODE = 'P0001';
    END IF;
    -- 연락처: 전화·이메일 둘 중 하나. contact_private(NOT NULL)에는 전화, 없으면 이메일
    IF email <> '' AND email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
        RAISE EXCEPTION 'bad_email' USING ERRCODE = 'P0001';
    END IF;
    contact := CASE WHEN phone <> '' THEN phone ELSE email END;
    IF length(contact) < 3 THEN
        RAISE EXCEPTION 'contact_required' USING ERRCODE = 'P0001';
    END IF;
    -- 공식 계정: 인스타·홈페이지 둘 중 하나. official_url(NOT NULL)은 홈페이지, 없으면 옛 양식 값, 없으면 인스타 주소
    IF home IS NOT NULL AND home !~* '^https?://\S+\.\S+' THEN
        RAISE EXCEPTION 'bad_homepage' USING ERRCODE = 'P0001';
    END IF;
    IF insta IS NOT NULL AND insta !~ '^[a-z0-9._]{1,30}$' THEN
        RAISE EXCEPTION 'bad_insta' USING ERRCODE = 'P0001';
    END IF;
    official := coalesce(home, nullif(official, ''), CASE WHEN insta IS NOT NULL THEN 'https://www.instagram.com/' || insta || '/' END, '');
    IF official = '' THEN
        RAISE EXCEPTION 'official_required' USING ERRCODE = 'P0001';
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
    -- 지역: 목록에 있는 것만. 구·군은 부산일 때만
    IF reg IS NOT NULL AND NOT (reg = ANY (regions)) THEN reg := NULL; END IF;
    IF reg IS DISTINCT FROM '부산' OR NOT (dist = ANY (busan)) THEN dist := NULL; END IF;
    org := atype IS DISTINCT FROM 'person';
    INSERT INTO public.partner_agreements (
        user_id, org_name, representative, reg_no, official_url, insta_handle, region, contact_private, contact_public,
        agree_listing, agree_collect, image_use, agree_confirm, agree_privacy, extras, terms_version, applicant_type, fields, contact_name,
        homepage, contact_email, district, venue_name, runs_space, space_address)
    VALUES (
        uid, oname, nullif(btrim(coalesce(p->>'representative', '')), ''), nullif(btrim(coalesce(p->>'reg_no', '')), ''),
        official, insta, reg, contact,
        nullif(btrim(coalesce(p->>'contact_public', '')), ''),
        coalesce((p->>'agree_listing')::boolean, false), coalesce((p->>'agree_collect')::boolean, false),
        coalesce(p->>'image_use', ''), coalesce((p->>'agree_confirm')::boolean, false), coalesce((p->>'agree_privacy')::boolean, false),
        CASE WHEN jsonb_typeof(p->'extras') = 'object' THEN p->'extras' ELSE '{}'::jsonb END,
        coalesce(p->>'terms_version', ''), atype, picked, cname,
        home, nullif(email, ''), dist,
        CASE WHEN org THEN nullif(left(btrim(coalesce(p->>'venue_name', '')), 120), '') END,
        org AND coalesce((p->>'runs_space')::boolean, false),
        CASE WHEN org AND coalesce((p->>'runs_space')::boolean, false) THEN nullif(left(btrim(coalesce(p->>'space_address', '')), 200), '') END)
    RETURNING id INTO new_id;
    RETURN new_id;
END;
$function$;
