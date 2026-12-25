-- 찜한 공연이 끝난 다음 날 알림의 보낸 기록 (specs/035 FR-016, 운영자 2026-12-25 «알림 먼저 만들기»).
--  · push_sent 가 받는 종류에 show_after 를 더한다. collector/tools/send_push.py 가 2027-01-01 부터 쓴다
-- 되돌리기: DELETE FROM public.push_sent WHERE kind = 'show_after'; 뒤 아래 두 줄을 show_after 없이 다시 적용한다.
ALTER TABLE public.push_sent DROP CONSTRAINT IF EXISTS push_sent_kind_check;
ALTER TABLE public.push_sent ADD CONSTRAINT push_sent_kind_check CHECK (kind IN ('favorite_eve', 'weekend', 'venue_new', 'favorite_ending', 'show_after'));
