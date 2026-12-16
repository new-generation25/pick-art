// 공개 화면 캐시(lib/publicCache.ts, 5분) 바로 비우기 — 관리자만.
// 행사 상세의 관리자 칸(메모·포스터·분야·어린이·협약)이 저장한 뒤 부른다. 그래야 «새로 고침»에 고친 값이 바로 보인다
// (운영자 2026-12-17 «내가 관리하는데에 문제가 생기지는 않지? 업데이트가 느린다던지»).
import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { createClient } from "@supabase/supabase-js";
import { PUBLIC_TAG } from "@/lib/publicCache";

export async function POST(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const { data: prof } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 쓸 수 있습니다" }, { status: 403 });
    revalidateTag(PUBLIC_TAG, { expire: 0 });
    return NextResponse.json({ ok: true });
}
