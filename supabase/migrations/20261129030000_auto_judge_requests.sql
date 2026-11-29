-- specs/025 공개 판단 «자동판단»: 관리자가 버튼으로 남기는 판단 요청. 이 PC 의 Claude 예약작업이 집어 처리한다.
-- 관리자는 읽고(최근 상태 줄) 넣기만 한다(queued). 상태 바꾸기는 수집기(서비스 키)만 한다.
create table if not exists public.auto_judge_requests (
    id uuid primary key default gen_random_uuid(),
    requested_at timestamptz not null default now(),
    requested_by text,
    status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
    started_at timestamptz,
    finished_at timestamptz,
    summary jsonb,
    error text
);

-- 대기·진행 중 요청은 하나만(버튼을 여러 번 눌러도 한 줄)
create unique index if not exists auto_judge_requests_one_open
    on public.auto_judge_requests ((true)) where status in ('queued', 'running');

alter table public.auto_judge_requests enable row level security;

create policy "Admin read auto_judge_requests" on public.auto_judge_requests
    for select to authenticated using (is_admin());

create policy "Admin queue auto_judge_requests" on public.auto_judge_requests
    for insert to authenticated
    with check (is_admin() and status = 'queued' and started_at is null and finished_at is null and summary is null and error is null);
