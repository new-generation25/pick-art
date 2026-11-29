-- specs/026 «바로 실행»을 서버 API(관리자 로그인 토큰으로 DB 를 씀)가 처리하므로, 관리자가 요청의 상태·결과를 바꿀 수 있게 한다.
-- (운영자 2026-11-29 «바로실행 누르면 API로 처리 하라니까») 익명·일반 회원은 여전히 읽지도 쓰지도 못한다.
create policy "Admin update event_url_requests" on public.event_url_requests
    for update to authenticated using (is_admin()) with check (is_admin());
