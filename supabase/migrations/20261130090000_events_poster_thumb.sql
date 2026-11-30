-- 목록 카드용 작은 포스터(운영자 2026-11-30 «작은 포스터부터»). 홈 첫 화면이 원본 포스터 25장(2.7MB)을 받았다.
-- collector/tools/poster_thumbs.py 가 가로 480px WebP 사본을 posters 버킷 thumbs/ 에 올리고 주소를 여기에 적는다.
-- 원본이 이미 작으면 원본 주소를 그대로 적는다. 비어 있으면 화면은 원본(poster_image_url)을 쓴다.
alter table public.events add column if not exists poster_thumb_url text;

comment on column public.events.poster_thumb_url is
    '목록 카드용 작은 포스터 주소(가로 480px 안팎). 비면 poster_image_url 을 쓴다. 포스터 주소가 바뀌면 트리거가 비운다';

-- 포스터를 바꾸면(운영자 수정·안내 그림 바꾸기) 옛 사본이 남지 않게 비운다. 다음 정기 실행이 새로 만든다
create or replace function public.events_clear_poster_thumb() returns trigger
    language plpgsql set search_path = public as $$
begin
    if new.poster_image_url is distinct from old.poster_image_url then
        new.poster_thumb_url := null;
    end if;
    return new;
end $$;

drop trigger if exists events_clear_poster_thumb on public.events;
create trigger events_clear_poster_thumb
    before update of poster_image_url on public.events
    for each row execute function public.events_clear_poster_thumb();
