// DM 용 짧은 주소 https://picka.news/partner (2026-12-23 운영자 «붙여»). /partners 로 임시 이동(307 — 나중에 이름표를 바꿀 수 있게).
// 국내 접속에만 utm(instagram/dm/partners)을 붙인다. 메타 서버가 DM 링크를 보낼 때마다 해외에서 열어 보므로(12/19·12/23 확인) 숫자에 섞지 않는다.
// 기존 /partners 는 그대로(이미 보낸 DM).
import { NextResponse } from "next/server";
import { partnerTarget } from "@/lib/shareUrl";

export const dynamic = "force-dynamic";

export function GET(req: Request) {
    const to = new URL(partnerTarget(req.headers.get("x-vercel-ip-country")), req.url);
    return NextResponse.redirect(to, { status: 307, headers: { "Cache-Control": "no-store" } });
}
