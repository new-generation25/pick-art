-- 관리자 «출처·단체 › 부산·경남 외» 화면이 읽을 수 있게(2026-12-23 운영자). RLS 는 켜져 있었고 정책이 없어 아무도 못 읽던 표. 읽기만, 관리자만.
create policy "Admin read" on public.expansion_sources for select to authenticated using (public.is_admin());
