-- 공간 목록 (2026-12-24 운영자 «설문에 응답한 공간 페이지는 어디서 확인해?», «만들어 줘»).
-- 쓰는 곳: 공간 목록 /venues, 홈의 공간 칸, 공간 이름 찾기, 사이트맵.
-- 좌표가 확인된 장소의 번호·이름·지역·구와, 설문에 답했는지(told)만 돌려준다. 설문 표는 관리자만 읽으므로 토큰·연락처·답은 오지 않는다.
-- 페이지를 원하지 않는 공간(no_page_note)은 통째로 뺀다. 답 내용은 공간 페이지와 같은 public_venue_profile 로 따로 읽는다.
CREATE OR REPLACE FUNCTION public.public_space_list()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'region', v.region, 'district', v.district,
        'told', EXISTS (
            SELECT 1 FROM venue_surveys s LEFT JOIN venue_survey_invites i ON i.token = s.invite_token
            WHERE coalesce(i.venue_id, s.venue_id) = v.id AND s.part1_at IS NOT NULL
              AND coalesce(i.source, '') <> 'test' AND NOT coalesce(i.revoked, false))
    ) ORDER BY v.id), '[]'::jsonb)
    FROM venues v
    WHERE v.geo_status = 'confirmed'
      AND NOT EXISTS (SELECT 1 FROM venue_survey_invites n WHERE n.venue_id = v.id AND n.no_page_note IS NOT NULL);
$$;
REVOKE ALL ON FUNCTION public.public_space_list() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_space_list() TO anon, authenticated;
