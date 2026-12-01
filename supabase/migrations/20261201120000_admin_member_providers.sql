-- 관리자 «회원 › 가입자»에 회원마다 가입 방식(구글 로그인 / 카카오 로그인)을 보인다
--   운영자 2026-12-01 «가입자는 구글로그인인지 카카오 로그인인지 표시» (문화정보 수집 세션에서 받아 넘김).
--   로그인 방식은 auth.identities 에만 있어 화면(profiles)이 읽지 못한다 → 관리자만 부를 수 있는 읽기 함수.
--   돌려주는 것: 회원 id 와 로그인 방식 이름 목록(처음 연결한 순서). 이메일·계정 번호 같은 다른 값은 내주지 않는다.
-- 되돌리기: DROP FUNCTION public.admin_member_providers();
CREATE OR REPLACE FUNCTION public.admin_member_providers() RETURNS TABLE (user_id uuid, providers text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
    SELECT i.user_id, array_agg(i.provider ORDER BY i.created_at, i.provider)
    FROM auth.identities i
    WHERE public.is_admin()
    GROUP BY i.user_id;
$$;
REVOKE ALL ON FUNCTION public.admin_member_providers() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.admin_member_providers() TO authenticated;
