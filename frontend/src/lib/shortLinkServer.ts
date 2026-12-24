// 짧은 주소 /e·/v·/f 의 응답(규칙은 lib/shortLink). 307 로 옮긴다 — 나중에 이름표를 바꿀 수 있게.
// 익명으로 읽으므로 공개되지 않은 행사·좌표를 확인하지 못한 공간은 상세 화면과 똑같이 404 다.
// 이름표(utm)는 국내에서 사람이 연 접속에만. 해외 서버(메타)와 미리보기 로봇(카카오톡은 국내에서 읽는다)은 이름표 없는 원래 주소로 보내
// 포스터·제목을 그대로 읽게 한다(robots 가 «?» 붙은 주소를 막는다). 방문은 옮겨 간 화면이 브라우저에서 한 번만 센다. 여기서는 세지 않는다.
import { NextResponse } from "next/server";
import { findShort, shortCode, shortTarget, type Door, type Finder } from "./shortLink";
import { supabase } from "./supabase";
import { countsFromCountry, isBotAgent } from "./usageRules";

const HEADERS = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

const find: Finder = async (table, from, to) => {
    const { data, error } = table === "events"
        ? await supabase.from("events").select("id").eq("status", "PUBLISHED").gte("id", from).lte("id", to).limit(2)
        : await supabase.from("public_venues").select("id").gte("id", from).lte("id", to).limit(2);
    if (error) throw new Error(error.message);
    return (data as { id: string }[]).map(r => r.id);
};

const page = (status: number, title: string, body: string) => new Response(`<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} | 피카 pica</title></head>
<body style="margin:0;background:#f3eee6;color:#1f1d1a;font-family:system-ui,sans-serif"><main style="max-width:32rem;margin:0 auto;padding:22vh 20px 0"><h1 style="font-size:26px;margin:0">${title}</h1><p style="font-size:16px;line-height:1.6">${body}</p><a href="/" style="display:inline-block;padding:13px 22px;border-radius:99px;background:#1f1d1a;color:#f3eee6;font-weight:700;text-decoration:none">홈으로</a></main></body></html>`,
    { status, headers: { ...HEADERS, "Content-Type": "text/html; charset=utf-8", ...(status === 503 && { "Retry-After": "60" }) } });

export async function shortResponse(req: Request, door: Door, raw: string): Promise<Response> {
    const code = shortCode(raw);
    let hit: Awaited<ReturnType<typeof findShort>> = null;
    try {
        if (code) hit = await findShort(door, code, find);
    } catch (e) {
        console.error("짧은 주소", e instanceof Error ? e.message : e);
        return page(503, "지금은 열지 못했어요", "잠시 뒤에 다시 눌러 주세요.");
    }
    if (!hit) return page(404, "찾을 수 없는 페이지예요", "주소가 바뀌었거나, 행사 정보가 내려갔을 수 있어요.");
    const tag = countsFromCountry(req.headers.get("x-vercel-ip-country")) && !isBotAgent(req.headers.get("user-agent"));
    return NextResponse.redirect(new URL(shortTarget(door, hit.table, hit.id, tag), req.url), { status: 307, headers: HEADERS });
}
