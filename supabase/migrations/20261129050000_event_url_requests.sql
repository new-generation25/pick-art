-- specs/026 «새 행사는 주소만»: 관리자가 원본 안내 주소만 남기면 이 PC 의 Claude 예약작업이 다음 처리(10:00·16:00) 때
-- 원문을 읽어 칸을 채우고 기존 검증(add_curated → publish_verified --curated)을 거쳐 공개한다.
-- 관리자는 읽고 넣기만 한다(queued). 상태 바꾸기는 수집기(서비스 키)와 아래 함수(바로 실행·다시 시도)만.

-- 다음 정기 처리 시각(한국 시각 10:00 또는 16:00) — 넣을 때 due_at 기본값
create or replace function public.next_run_slot(t timestamptz default now())
returns timestamptz language sql stable set search_path = public as $$
    select min(s) from (
        select (date_trunc('day', t at time zone 'Asia/Seoul') + d * interval '1 day' + h * interval '1 hour') at time zone 'Asia/Seoul' as s
        from generate_series(0, 1) as d, unnest(array[10, 16]) as h
    ) x where s > t
$$;

create table if not exists public.event_url_requests (
    id uuid primary key default gen_random_uuid(),
    url text not null check (url ~ '^https?://' and length(url) <= 2000),
    note text check (note is null or length(note) <= 1000),          -- 제보에서 넘어온 참고(제목·날짜·장소) — 근거가 아니라 단서
    report_id uuid references public.reports(id) on delete set null,
    tip_credit text check (tip_credit is null or length(tip_credit) <= 40),  -- «제보: ○○» 표시 이름(운영자가 켜 둔 경우)
    requested_by text,
    created_at timestamptz not null default now(),
    due_at timestamptz not null default public.next_run_slot(now()),
    status text not null default 'queued' check (status in ('queued', 'running', 'done', 'held', 'failed')),
    started_at timestamptz,
    finished_at timestamptz,
    result jsonb,   -- {title, event_id, raw_id, reason, already}
    error text
);
create index if not exists event_url_requests_due on public.event_url_requests (status, due_at);

alter table public.event_url_requests enable row level security;

create policy "Admin read event_url_requests" on public.event_url_requests
    for select to authenticated using (is_admin());

create policy "Admin queue event_url_requests" on public.event_url_requests
    for insert to authenticated
    with check (is_admin() and status = 'queued' and started_at is null and finished_at is null and result is null and error is null
                and due_at >= now() - interval '1 minute');

-- 처리 전(대기)이거나 보류·실패한 요청은 관리자가 지울 수 있다(«취소»)
create policy "Admin cancel event_url_requests" on public.event_url_requests
    for delete to authenticated using (is_admin() and status in ('queued', 'held', 'failed'));

-- «바로 실행»: 대기 중인 요청(p_id 를 주면 그 하나, 보류·실패도 다시 대기로)의 처리 시각을 지금으로 당긴다. 바꾼 줄 수
create or replace function public.url_requests_run_now(p_id uuid default null)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
    if not is_admin() then raise exception 'admin only'; end if;
    if p_id is null then
        update event_url_requests set due_at = now() where status = 'queued' and due_at > now();
    else
        update event_url_requests set status = 'queued', due_at = now(), started_at = null, finished_at = null, error = null
        where id = p_id and status in ('queued', 'held', 'failed');
    end if;
    get diagnostics n = row_count;
    return n;
end $$;
revoke all on function public.url_requests_run_now(uuid) from public, anon;
grant execute on function public.url_requests_run_now(uuid) to authenticated;
