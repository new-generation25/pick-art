-- 리플렛 제출 화면의 «이미지 자동인식»(운영자 2026-12-02 «'이미지 자동인식' 버튼 api로 연결해», «넣자마자 인식하도록»)
--   /api/leaflet/read 가 Claude 로 이미지 글자를 읽기 전에 한 줄씩 남긴다. 한 사람이 하루(24시간) 20번까지만 부를 수 있게 세는 데 쓴다.
--   이미지·읽은 글자는 남기지 않는다(언제 누가 불렀는지만). 본인 줄만 쓰고 읽는다.
-- 되돌리기: DROP TABLE public.leaflet_reads;
CREATE TABLE IF NOT EXISTS public.leaflet_reads (
    id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS leaflet_reads_user_idx ON public.leaflet_reads (user_id, created_at DESC);
ALTER TABLE public.leaflet_reads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Own leaflet reads insert" ON public.leaflet_reads;
CREATE POLICY "Own leaflet reads insert" ON public.leaflet_reads FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
DROP POLICY IF EXISTS "Own leaflet reads select" ON public.leaflet_reads;
CREATE POLICY "Own leaflet reads select" ON public.leaflet_reads FOR SELECT TO authenticated USING (user_id = auth.uid());
COMMENT ON TABLE public.leaflet_reads IS '리플렛 이미지 자동인식(/api/leaflet/read) 부른 기록 — 하루 횟수 제한용. 이미지·결과는 남기지 않는다';
