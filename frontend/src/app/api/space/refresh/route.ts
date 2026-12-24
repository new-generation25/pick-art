// 공간이 자기 페이지를 고친 뒤 그 공간의 캐시만 비운다 (specs/036 FR-13). 관리자용 /api/revalidate-public 의 권한은 넓히지 않는다.
// 고칠 수 있는 사람인지는 그 사람의 로그인으로 DB 함수 can_edit_space 에 묻는다(서버에 모든 권한 열쇠를 두지 않는다).
import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { venueTag } from "@/lib/publicCache";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const body = (await request.json().catch(() => null)) as { venue?: unknown } | null;
    const venue = typeof body?.venue === "string" ? body.venue : "";
    if (!UUID.test(venue)) return NextResponse.json({ error: "공간을 알 수 없습니다" }, { status: 400 });
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await sb.rpc("can_edit_space", { p_venue: venue });
    if (error || data !== true) return NextResponse.json({ error: "이 공간을 고칠 수 있는 계정이 아닙니다" }, { status: 403 });
    revalidateTag(venueTag(venue), { expire: 0 });
    return NextResponse.json({ ok: true });
}
