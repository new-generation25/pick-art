-- 인스타 업로드 대기열 (specs/032-insta-upload-queue, 운영자 2026-12-05 «인스타 업로드 대기열 기능을 피카에 넣어 거기서 검토하고 배정할수 있도록»)
-- 미배정 카드는 «자동 배정, 바꿀 수 있게»: PC(insta_state.py queue-push·queue-arrange)가 날짜·순서를 채우고(assigned_by='auto'),
-- 운영자가 관리자 «인스타 › 업로드 대기열»에서 바꾸면 assigned_by=운영자 이메일이 되어 PC 자동 배정이 다시 건드리지 않는다.
-- 1회차 「게시」는 queue-today(그날 queued·approved, slot 순)만 올리고 queue-mark 로 결과를 적는다. PC 는 service role, 화면은 관리자만.
create table if not exists public.insta_queue (
    id              uuid primary key default gen_random_uuid(),
    event_id        uuid references public.events(id) on delete set null,
    kind            text not null default 'feed' check (kind in ('feed', 'story')),
    title           text,
    region          text,
    source_account  text,                       -- 출처 계정(@…). 같은 출처 피드 7일 1건 규칙이 이것으로 센다
    mentions        text[] not null default '{}',
    caption         text,
    card_urls       text[] not null default '{}', -- posters 버킷 insta-cards/<만든 날>/<slug>/NN.jpg 공개 주소, 순서대로
    why             text,                       -- 만든 쪽 한 줄
    consent_basis   text,                       -- 올려도 되는 근거(insta_state.py can-post 의 why)
    -- 게시 우선순위를 정하는 정보(운영자 12/5 «상시동의, 임시동의, 출처 등. 게시 우선순위를 정하기 위한 정보도 같이 표시», spec 71f9816)
    consent_type    text check (consent_type is null or consent_type in ('standing', 'temporary', 'operator_pick', 'manual')),
    origin          text,                       -- 행사 출처(events.source)
    venue           text,
    event_start     date,
    event_end       date,
    scale           text,                       -- 소규모·공공
    urgency         text,                       -- 남은 날 설명(«시작 D-3» 등). 화면은 event_start/end 로 다시 센다
    status          text not null default 'queued'
                    check (status in ('queued', 'approved', 'hold', 'rejected', 'posted', 'skipped')),
    planned_date    date,
    slot            integer check (slot is null or slot >= 1),
    assigned_by     text not null default 'auto',
    note            text,                       -- 운영자 메모(반려 사유 포함)
    skipped_reason  text,
    posted_url      text,
    posted_at       timestamptz,
    created_by      text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now(),
    updated_by      text
);

-- 같은 행사·같은 kind 는 살아 있는(rejected 아닌) 줄이 하나만
create unique index if not exists insta_queue_live_event_kind
    on public.insta_queue (event_id, kind) where status <> 'rejected' and event_id is not null;
create index if not exists insta_queue_planned on public.insta_queue (planned_date, kind, slot);
create index if not exists insta_queue_status on public.insta_queue (status);

alter table public.insta_queue enable row level security;

drop policy if exists insta_queue_admin_select on public.insta_queue;
create policy insta_queue_admin_select on public.insta_queue for select using (public.is_admin());
drop policy if exists insta_queue_admin_insert on public.insta_queue;
create policy insta_queue_admin_insert on public.insta_queue for insert with check (public.is_admin());
drop policy if exists insta_queue_admin_update on public.insta_queue;
create policy insta_queue_admin_update on public.insta_queue for update using (public.is_admin()) with check (public.is_admin());
