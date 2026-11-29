-- 출처의 지역(부산·경남 시·군)과 부산 구·군. 관리자 «출처» 통계·필터가 읽는다
-- (2026-11-29 운영자 «소스 db 데이터를 피카앱에서 통합적으로»). 채우는 쪽: collector/tools/fill_source_region.py
alter table public.whitelist add column if not exists region text;
alter table public.whitelist add column if not exists district text;
comment on column public.whitelist.region is '부산 또는 경남 시·군 이름(창원·김해…), 경남인데 시·군을 모르면 «경남». 모르면 null';
comment on column public.whitelist.district is '부산 구·군(해운대구…). 부산이 아니거나 모르면 null';
