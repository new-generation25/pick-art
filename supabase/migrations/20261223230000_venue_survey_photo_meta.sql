-- 공간 페이지 사진 순서·대표·입구(2026-12-23). 공간 설문 세션이 사진을 직접 보고 고른 값 — 나중에 «로그인해서 고치기» 화면에서 공간이 고른다
-- {cover: 대표 사진 자리, entrance: 입구 사진 자리(없으면 null), order: [보여 줄 순서]} — 자리는 photos 배열의 0부터 센 번호
ALTER TABLE public.venue_surveys ADD COLUMN IF NOT EXISTS photo_meta jsonb;
COMMENT ON COLUMN public.venue_surveys.photo_meta IS '사진 {cover, entrance, order} — photos 배열 0부터 센 번호. 없으면 첫 사진이 대표, 입구 표시 없음';
-- venue_surveys.extra 의 항목마다 public(참이면 공간 페이지에 싣는다)을 둔다 — 칸 추가 없음(jsonb 안)
