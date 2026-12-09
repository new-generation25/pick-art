-- 인스타 업로드 대기열: 올릴 시각 (specs/032, 운영자 2026-12-09 «업로드 시간도 설정할수 있도록 해»)
-- 운영자가 카드마다 올릴 시각(HH:MM, 한국 시각)을 정하면 게시 회차가 그 시각으로 Meta Business Suite 예약 게시를 걸어 둔다
-- (운영자 결정: «Business Suite 예약», 시각은 운영자가 정한 것을 그대로 등록). 시각이 없으면 지금처럼 회차가 바로 올린다.
-- 예약을 걸면 insta_queue.py mark --scheduled 가 status=posted, posted_at=예약 시각, scheduled_at=건 때로 적는다(posted_url 은 올라간 뒤 채움).
alter table public.insta_queue
    add column if not exists planned_time text check (planned_time is null or planned_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    add column if not exists scheduled_at timestamptz;
