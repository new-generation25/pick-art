-- 인스타 문안 (2026-11-29 운영자 «문안을 저장하고 이 인스타그램 문안이 들어갈 수 있는 피카앱 페이지를 만들어서 넣어(수정 가능하도록)»)
-- 관리자 앱 «인스타 › 문안»에서 고치고, 인스타 회차 에이전트는 collector/tools/insta_state.py template <key> 로 읽는다.
-- 〈행사명〉 은 보낼 때 그 행사의 실제 이름으로 바꾸는 자리다.
create table if not exists public.insta_templates (
    key         text primary key,
    title       text not null,
    body        text not null,
    note        text,                       -- 언제 쓰는지 · 바꿀 자리
    sort        integer not null default 0,
    updated_at  timestamptz not null default now(),
    updated_by  text
);

alter table public.insta_templates enable row level security;

drop policy if exists insta_templates_admin_select on public.insta_templates;
create policy insta_templates_admin_select on public.insta_templates for select using (public.is_admin());
drop policy if exists insta_templates_admin_update on public.insta_templates;
create policy insta_templates_admin_update on public.insta_templates for update using (public.is_admin()) with check (public.is_admin());
drop policy if exists insta_templates_admin_insert on public.insta_templates;
create policy insta_templates_admin_insert on public.insta_templates for insert with check (public.is_admin());

insert into public.insta_templates (key, title, body, note, sort, updated_by) values
('permission_dm', '허락 DM (한 통)',
'안녕하세요, 부산·경남의 작은 공연과 전시를 찾아다니는 피카(@picka.news)예요.
〈행사명〉 소식 반갑게 봤어요. 정성껏 준비하신 전시(공연)라 더 많은 분이 알면 좋겠다 싶어 연락드려요.
피카 인스타와 피카 앱에 소개해도 괜찮을까요? 올릴 때 계정 태그하고 출처도 꼭 밝혀 둘게요.
괜찮으시면 답장 한 줄만 주셔도 충분해요🙏

피카는 작은 극단·단체·작가분들이 준비한 공연과 전시를 몰라서 못 가는 일이 없었으면 하는 마음으로 시작했어요. 부산·경남 곳곳의 무대를 아직 모르는 관객에게 이어 드리고 있고, 소개는 무료예요.

다음에 여시는 공연·전시도 매번 여쭙지 않고 바로 소개해 드릴 수 있게, 아래 페이지 맨 아래에서 한 번만 동의해 주시면 돼요.
👉 picka.news/partners

늘 좋은 작업 응원할게요.',
'소규모 계정의 대상 게시물에 좋아요를 누른 뒤 보내는 첫 DM. 〈행사명〉을 실제 이름으로, «전시(공연)라»는 공연이면 «공연이라», 전시면 «전시라», 수업·워크숍이면 «수업이라»로 바꾼다. 줄바꿈은 Shift+Enter. 보낸 뒤 ask-mark --status sent. (11/29 운영자가 따뜻하게 고친 판)', 10, '세션: 피카 데이터'),
('permission_thanks', '허락 답장에 감사',
'감사합니다! 〈행사명〉은 계정 태그하고 출처 밝혀서 소개할게요🙏',
'허락 DM·댓글에 긍정 답이 왔을 때. 링크는 이미 보냈으므로 넣지 않는다.', 20, '세션: 피카 데이터'),
('partners_followup', '링크 이어 보내기',
'피카는 작은 극단·단체·작가분들이 준비한 공연과 전시를 몰라서 못 가는 일이 없었으면 하는 마음으로 시작했어요. 부산·경남 곳곳의 무대를 아직 모르는 관객에게 이어 드리고 있고, 소개는 무료예요.

다음에 여시는 공연·전시도 매번 여쭙지 않고 바로 소개해 드릴 수 있게, 아래 페이지 맨 아래에서 한 번만 동의해 주시면 돼요.
👉 picka.news/partners',
'링크 없는 첫 DM만 받은 계정에, 같은 대화에 한 번만 이어 보낸다.', 30, '세션: 피카 데이터')
on conflict (key) do nothing;
