-- 공간 설문 1부 «공개 전화번호»(c_phone_public)를 서버 문항표에 넣는다 (2026-12-24).
-- 12/23 화면(a80e52c)에는 문항을 넣었는데 이 표에는 넣지 않아, 번호를 적으면 submit_venue_survey_v2 가
-- unknown_item:c_phone_public 으로 1부 전체를 거절했다. 값은 frontend/src/content/venue_survey_items.json 과 같다.
INSERT INTO public.venue_survey_items_v2 (id, section, part, kind, required, options, max_len, max_pick, max_num, max_count, applies, publish) VALUES
('c_phone_public', 'common', 1, 'text', false, NULL, 20, NULL, NULL, NULL, ARRAY['theater', 'rental_hall', 'live_club', 'music_bar', 'salon_classical', 'gallery', 'special']::text[], 'public')
ON CONFLICT (id) DO NOTHING;
