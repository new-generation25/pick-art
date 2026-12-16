import { supabase } from "@/lib/supabase";

/** 관리자가 공개 화면에서 값을 고친 뒤: 공개 화면 캐시(5분)를 비우고 화면을 다시 그린다. 캐시를 못 비워도 화면은 다시 그린다 */
export async function refreshPublic(router: { refresh: () => void }) {
    try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (token) await fetch("/api/revalidate-public", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
    } catch { /* 캐시는 5분 뒤 저절로 바뀐다 */ }
    router.refresh();
}
