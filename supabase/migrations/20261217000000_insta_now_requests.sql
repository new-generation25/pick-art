-- 관리자 화면의 «지금 제작»·«예약 등록하기» 요청 (운영자 2026-12-16 «10분으로»).
-- 화면은 줄을 적기만 하고, PC 예약 작업(10분마다 collector/tools/now_requests.py check)이 읽어 Claude 로 처리한다.
create table if not exists public.insta_now_requests (
    id uuid primary key default gen_random_uuid(),
    kind text not null check (kind in ('make', 'schedule')),   -- make: 카드 만들기(raw_post_id/event_id), schedule: Business Suite 예약(queue_id)
    raw_post_id uuid,
    event_id uuid,
    queue_id uuid,
    title text,
    requested_at timestamptz not null default now(),
    requested_by text,
    status text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'cancelled')),
    started_at timestamptz,
    done_at timestamptz,
    result text
);
create index if not exists insta_now_requests_status_idx on public.insta_now_requests (status, requested_at);
alter table public.insta_now_requests enable row level security;
drop policy if exists insta_now_requests_admin_select on public.insta_now_requests;
drop policy if exists insta_now_requests_admin_insert on public.insta_now_requests;
drop policy if exists insta_now_requests_admin_update on public.insta_now_requests;
create policy insta_now_requests_admin_select on public.insta_now_requests for select using (is_admin());
create policy insta_now_requests_admin_insert on public.insta_now_requests for insert with check (is_admin());
create policy insta_now_requests_admin_update on public.insta_now_requests for update using (is_admin()) with check (is_admin());
