-- «올라갈 것» 예약 완료 카드의 «예약 수정»(운영자 2026-12-23 «인스타/ 올라갈것 에서 예약 수정버튼도 만들어»).
-- 화면은 kind=reschedule 줄에 바꿀 시각(target_at)을 적고, PC 작업(now_requests.py check)이 Business Suite 예약 시각을 바꾼다.
-- kind 제약에 memo 도 넣는다 — 화면의 «바로 처리»(MemoNowButton)가 kind=memo 를 적는데 제약이 make·schedule 만 받아 넣지 못하고 있었다.
alter table public.insta_now_requests drop constraint if exists insta_now_requests_kind_check;
alter table public.insta_now_requests add constraint insta_now_requests_kind_check
    check (kind in ('make', 'schedule', 'memo', 'reschedule'));
alter table public.insta_now_requests add column if not exists target_at timestamptz;   -- reschedule: 바꿀 예약 시각
