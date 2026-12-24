// 숫자·이용 기록 받는 곳 (2026-12-23 운영자 «재방문 카운트는 로그인 사용자 계정으로 … 머문 시간이나 검색어 같은것도 로그로 남기고»,
// «로봇이 들어오면 감지해서 통계에서 빼자»). 브라우저는 lib/track.ts 로 여기에 보낸다.
// 여기서 하는 일:
//   1) 나라: Vercel 이 붙여 주는 x-vercel-ip-country 가 KR 일 때만 DB 로 넘긴다(해외 서버의 링크 검사 등을 뺀다). 나라 값은 저장하지 않는다
//   2) 로봇 이름(User-Agent)이면 넘기지 않는다. 다른 사이트에서 보낸 요청(Origin 이 다름)도 넘기지 않는다
//   3) A 회원 방문(회원별 날짜·초)은 처리방침 새 판 시행일 전이면 넘기지 않는다(DB 함수도 한 번 더 막는다).
//      B 머문 시간·C 검색어·로그인 권유 창 숫자는 계정과 잇지 않는 합계라 바로 넘긴다(2026-12-23 운영자 결정)
//   4) 로그인 토큰이 오면 그대로 붙여 DB 함수를 부른다 — 관리자 접속을 빼고(is_admin), 회원 방문은 본인 계정에만 쓴다(auth.uid). 남의 id 는 받지 않는다
//   «자동 접속으로 보고 뺀 수»(skip)는 나라와 상관없이 센다(해외 자동 접속도 뺀 수에 들어간다)
// 무엇을 받았든 204 로 답한다(세었는지 알려 주지 않는다). IP·쿠키·나라는 남기지 않는다.
import { createClient } from "@supabase/supabase-js";
import { kstDay, usageLogOpen } from "@/lib/privacyVersion";
import { countsFromCountry, isBotAgent, parseTrack, waitsForPolicy, type TrackBody } from "@/lib/usageRules";

const done = () => new Response(null, { status: 204 });

function client(token: string | null) {
    return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || "", process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "", {
        global: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
        auth: { persistSession: false, autoRefreshToken: false },
    });
}

function rpcFor(b: TrackBody): [string, Record<string, unknown>] {
    switch (b.t) {
        case "event": return ["count_event", { p_event: b.e, p_kind: b.k }];
        case "dwell": return ["count_event_dwell", { p_event: b.e, p_bucket: b.b }];
        case "member": return ["touch_member_day", { p_seconds: b.s }];
        case "search": return ["count_search", { p_term: b.q, p_region: b.r, p_results: b.n }];
        case "nudge": return ["count_login_prompt", { p_kind: b.k }];
        case "site": return ["count_site", { p_kind: b.k }];
        case "skip": return ["count_filtered", { p_kind: b.k }];
    }
}

export async function POST(request: Request) {
    const origin = request.headers.get("origin");
    const host = request.headers.get("host");
    if (origin && host) {
        try { if (new URL(origin).host !== host) return done(); } catch { return done(); }
    }
    const raw = await request.text().catch(() => "");
    if (!raw || raw.length > 2000) return done();
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { return done(); }
    const body = parseTrack(parsed);
    if (!body) return done();

    if (body.t !== "skip") {
        if (!countsFromCountry(request.headers.get("x-vercel-ip-country"))) return done();
        if (isBotAgent(request.headers.get("user-agent"))) return done();
        if (waitsForPolicy(body) && !usageLogOpen(kstDay(Date.now()))) return done();
    }
    // 회원 방문(A)은 로그인 토큰이 있어야 한다. 나머지(행사 숫자·머문 시간·검색어·권유 창·뺀 수)는 관리자 접속을 빼려고만 붙인다
    const token = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "").trim() || null;
    if (body.t === "member" && !token) return done();
    const [fn, args] = rpcFor(body);
    try {
        const { error } = await client(token).rpc(fn, args);
        // 토큰 기한이 지나 거절되면 회원 방문이 아닌 숫자는 토큰 없이 한 번 더(관리자 기기는 브라우저에서 이미 뺐다)
        if (error && token && body.t !== "member") await client(null).rpc(fn, args);
    } catch { /* 숫자 하나가 빠져도 화면에는 영향이 없다 */ }
    return done();
}
