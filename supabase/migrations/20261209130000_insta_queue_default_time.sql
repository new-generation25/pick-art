-- 올릴 시각 기본값 11:00 (운영자 2026-12-09 «시작 시간이 왜 입력이 안되어 있어 11:00 로 기본 입력이 되어있어야지»)
-- 새 줄은 11:00 으로 들어가고, 아직 올리지 않은 줄(queued·approved·hold·skipped)의 빈 시각도 11:00 으로 채운다. 게시한 줄은 그대로.
alter table public.insta_queue alter column planned_time set default '11:00';
update public.insta_queue set planned_time = '11:00'
 where planned_time is null and status in ('queued', 'approved', 'hold', 'skipped');
