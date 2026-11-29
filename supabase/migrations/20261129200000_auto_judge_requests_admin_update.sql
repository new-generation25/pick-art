-- specs/025 «자동판단»을 서버 API 가 처리한다(운영자 2026-11-29 «api만 작동하도록해»).
-- API 는 부른 관리자의 로그인 토큰으로 요청 상태를 바꾼다(queued → running → done/failed). 관리자만 바꿀 수 있다.
create policy "Admin update auto_judge_requests" on public.auto_judge_requests
    for update to authenticated
    using (is_admin())
    with check (is_admin() and status in ('queued', 'running', 'done', 'failed'));
