-- 공간 페이지 공개용 읽기(2026-12-23 운영자 «DB 함수로 바꿔»). 서비스 키를 웹 서버에 두지 않고, 공개해도 되는 칸만 돌려주는 함수 하나로 읽는다.
-- 설문 표(venue_survey_invites·venue_surveys)는 계속 관리자만 읽는다(RLS 그대로). 이 함수가 돌려주는 것:
--  · 답: 문항 정의(frontend/src/content/venue_survey_items.json)의 publish=public 문항만. 소개·한마디 글(절 intro·story, 2부 글)은 c_publish_consent 가 참일 때만
--    — 아래 두 목록은 문항 파일에서 만든 것이고, 시험(src/lib/__tests__/venuePublic.test.mjs)이 문항 파일과 같은지 본다. 문항이 바뀌면 이 함수도 다시 만든다
--  · 미리 찾은 값(prefill): value·kind 만, 확인 필요 메모(note)·부분 값(partial)·전화번호·이메일이 든 칸은 뺀다
--  · 사진: 사용 동의(photo_consent)가 참일 때만. 기타(extra): public 이 참인 항목의 label·value 만
--  · 초대 링크 토큰(설문을 열고 고칠 수 있는 열쇠)·연락처·답한 사람·페이지 거절 사유는 돌려주지 않는다(초대는 i1, i2… 번호로만 잇는다)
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
        'photos', CASE WHEN sv.photo_consent THEN to_jsonb(sv.photos) ELSE '[]'::jsonb END,
        'photo_consent', sv.photo_consent, 'photo_meta', sv.photo_meta,
        'extra', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', x->'label', 'value', x->'value', 'public', true)), '[]'::jsonb)
                  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(sv.extra) = 'array' THEN sv.extra ELSE '[]'::jsonb END) x WHERE x->>'public' = 'true'),
        'self_name', sv.self_name, 'self_insta', sv.self_insta, 'part1_at', sv.part1_at, 'part2_at', sv.part2_at
    )) FROM sv), '[]'::jsonb),
    'venue_address', (SELECT address FROM venues WHERE id = p_venue)
);
$$;
REVOKE ALL ON FUNCTION public.public_venue_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_venue_profile(uuid) TO anon, authenticated;

-- 사진: 사용 동의한 응답의 사진만 누구나 읽을 수 있다(공간 페이지가 서명 주소를 만들 수 있게). 나머지는 지금처럼 관리자만
-- (venue_surveys 는 RLS 로 관리자만 보이므로, 정책 안에서 바로 찾으면 익명에게는 늘 «없음» — 확인은 SECURITY DEFINER 함수가 한다)
CREATE OR REPLACE FUNCTION public.venue_photo_is_public(p_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT EXISTS (SELECT 1 FROM venue_surveys s WHERE s.photo_consent AND p_name = ANY(s.photos));
$$;
REVOKE ALL ON FUNCTION public.venue_photo_is_public(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.venue_photo_is_public(text) TO anon, authenticated;
DROP POLICY IF EXISTS venue_survey_photos_public_read ON storage.objects;
CREATE POLICY venue_survey_photos_public_read ON storage.objects FOR SELECT TO anon, authenticated
    USING (bucket_id = 'venue-survey-photos' AND public.venue_photo_is_public(name));
