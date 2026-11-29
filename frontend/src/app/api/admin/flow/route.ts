// 관리자 «현황 › 수집·공개 흐름»이 읽는 흐름도 HTML(운영자 2026-11-29 «피카 수집공개 흐름도를 피카 관리자 페이지 안에 넣어», 문화정보 수집 세션이 전달).
// 정본: frontend/src/content/pipeline_flow.html — 흐름이 바뀌면 그 파일을 고친다. public/ 이나 화면 코드에 넣지 않고,
// 관리자 로그인 토큰을 확인한 뒤에만 이 API 가 내준다(관리자 아닌 사람은 주소를 알아도 볼 수 없다).

import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
    if (!token) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return NextResponse.json({ error: "로그인이 필요합니다" }, { status: 401 });
    const { data: prof } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (prof?.role !== "admin") return NextResponse.json({ error: "관리자만 볼 수 있습니다" }, { status: 403 });

    const html = await readFile(path.join(process.cwd(), "src", "content", "pipeline_flow.html"), "utf-8");
    return new NextResponse(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
