-- 공간 페이지 사진을 토큰 없는 이름으로(2026-12-23). 설문 사진 경로(venue-survey-photos/<설문 토큰>/<파일>)에 설문 링크 토큰이 들어 있어
-- 공개 함수가 그 경로를 돌려주면 토큰이 새었다(피카 Instagram 세션이 찾음). 사용 동의한 사진만 공개 버킷 venue-photos 에
-- 무작위 이름으로 복사하고(collector/tools/publish_venue_photos.py), 공개 함수는 그 이름만 돌려준다.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('venue-photos', 'venue-photos', true, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;
-- photos 와 같은 자리(0부터)에 공개 사본 이름. 동의가 없거나 아직 복사 안 한 자리는 null
ALTER TABLE public.venue_surveys ADD COLUMN IF NOT EXISTS public_photos text[];
COMMENT ON COLUMN public.venue_surveys.public_photos IS 'photos 와 같은 자리의 공개 사본 이름(venue-photos 버킷, 토큰 없음). 사용 동의가 있을 때만 채운다';
-- 앞서(20261224000000) 만든 «동의한 사진은 익명 서명» 정책과 확인 함수는 뺀다 — 공개 사본으로 대신한다
DROP POLICY IF EXISTS venue_survey_photos_public_read ON storage.objects;
DROP FUNCTION IF EXISTS public.venue_photo_is_public(text);

-- 공개 함수: 사진을 공개 사본 이름으로 돌려주게 다시 만든다(문항 목록 등 나머지는 20261224000000 과 같다)
CREATE OR REPLACE FUNCTION public.public_venue_profile(p_venue uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
WITH inv AS (
    SELECT 'i' || row_number() OVER (ORDER BY created_at, token) AS k, token, handle, source, target_name, no_page_note, revoked, prefill
    FROM venue_survey_invites WHERE venue_id = p_venue ORDER BY created_at, token LIMIT 20
), sv AS (
    SELECT s.*, inv.k FROM venue_surveys s LEFT JOIN inv ON inv.token = s.invite_token
    WHERE s.part1_at IS NOT NULL AND (s.venue_id = p_venue OR inv.k IS NOT NULL)
    ORDER BY s.part1_at DESC LIMIT 10
)
SELECT jsonb_build_object(
    'invites', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'token', k, 'handle', handle, 'source', source, 'target_name', target_name,
        'no_page_note', CASE WHEN no_page_note IS NOT NULL THEN 'y' END, 'revoked', revoked,
        'prefill', (SELECT coalesce(jsonb_object_agg(e.key, jsonb_build_object('value', e.value->'value', 'kind', e.value->'kind')), '{}'::jsonb)
                    FROM jsonb_each(coalesce(inv.prefill, '{}'::jsonb)) e
                    WHERE jsonb_typeof(e.value) = 'object'
                      AND coalesce(e.value->>'note', '') = '' AND coalesce(e.value->>'partial', 'false') <> 'true'
                      AND coalesce(e.value->>'value', '') !~* '[a-z0-9._+-]+@[a-z0-9-]+\.[a-z]{2,}'
                      AND coalesce(e.value->>'value', '') !~ '0[0-9]{1,2}[ .)-]?[0-9]{3,4}[ .-]?[0-9]{4}'
                      AND coalesce(e.value->>'value', '') !~ '1[5-9][0-9]{2}-[0-9]{4}')
    )) FROM inv), '[]'::jsonb),
    'surveys', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'invite_token', sv.k, 'venue_id', sv.venue_id, 'type', sv.type,
        'answers', (SELECT coalesce(jsonb_object_agg(a.key, a.value), '{}'::jsonb) FROM jsonb_each(coalesce(sv.answers, '{}'::jsonb)) a
                    WHERE a.key = ANY(ARRAY['b_bar_seat','b_cover','b_cover_price','b_hours','b_jam','b_min_order','b_nonalc','b_reserve','b_set_ticket','b_sets','b_talk','c_booking','c_booking_url','c_elevator','c_entrance','c_floor','c_food','c_kids','c_parking','c_payment','c_phone_public','c_programs','c_restroom','c_transit','c_wheelchair','g_artist_day','g_buy_pressure','g_closed','g_door','g_fee','g_hours','g_kids_note','g_opening','g_opening_open','g_photo','g_price','g_staff','g_stay','g_talk','g_walkin','h_seats','k_after','k_distance','k_form','k_kids','k_seat','k_shoes','k_talk','l_bands','l_entry','l_id','l_stand','lc_meet','m_applause','m_capacity','m_dress','m_drink','m_drink_price','m_earplug','m_genre','m_locker','m_minor','m_open_stage','m_photo','m_reentry','m_start','mb_request','rh_rental_public','t_access','t_after','t_coat','t_curtaincall','t_discount','t_distance','t_door','t_first_seat','t_genre','t_intermission','t_late','t_lobby','t_participation','t_participation_opt','t_photo','t_restroom_mid','t_running','t_seat_assign','t_seat_style','t_seats','t_ticket','t_ticket_start','x_after_talk','x_capacity','x_do','x_fee','x_hours','x_late','x_regular','x_visit','x_what']::text[])
                       OR (a.key = ANY(ARRAY['c_intro','ga_first_time','ga_worry_answer','lc_first_day','lc_worry_answer','mb_first_time','mb_regulars','mb_worry_answer','rh_best_seat','rh_worry_answer','s_first_q','s_oneline','s_story','s_tip','sc_after_scene','sc_first','sc_worry_answer','sp_first','sp_only','sp_worry_answer','th_first_work','th_worry_answer']::text[]) AND sv.answers->'c_publish_consent' = 'true'::jsonb))
                   || CASE WHEN sv.answers->'c_publish_consent' = 'true'::jsonb THEN '{"c_publish_consent": true}'::jsonb ELSE '{}'::jsonb END,
        'confirm', sv.confirm,
        -- 사진은 공개 사본 이름만(설문 사진 경로에는 설문 링크 토큰이 들어 있다). photos 와 같은 자리, 아직 복사 안 한 자리는 null
        'photos', CASE WHEN sv.photo_consent THEN coalesce(to_jsonb(sv.public_photos), '[]'::jsonb) ELSE '[]'::jsonb END,
        'photo_consent', sv.photo_consent, 'photo_meta', sv.photo_meta,
        'extra', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', x->'label', 'value', x->'value', 'public', true)), '[]'::jsonb)
                  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(sv.extra) = 'array' THEN sv.extra ELSE '[]'::jsonb END) x WHERE x->>'public' = 'true'),
        'self_name', sv.self_name, 'self_insta', sv.self_insta, 'part1_at', sv.part1_at, 'part2_at', sv.part2_at
    )) FROM sv), '[]'::jsonb),
    'venue_address', (SELECT address FROM venues WHERE id = p_venue)
);
$$;
REVOKE ALL ON FUNCTION public.public_venue_profile(uuid) FROM PUBLIC;
-- 실행 권한은 토큰이 새지 않는 것을 확인한 뒤 다시 준다(이 파일 끝)

GRANT EXECUTE ON FUNCTION public.public_venue_profile(uuid) TO anon, authenticated;
