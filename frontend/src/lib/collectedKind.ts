// 웹·블로그·KOPIS 수집분(raw_posts COLLECTED·PENDING)이 관리자 «공개 판단»의 어느 자리에 가는지.
// 화면(inbox/CollectedQueue.tsx)과 메뉴 숫자(lib/adminCounts.ts collectedHuman)가 같은 기준을 쓴다.

export type Kind = "ready" | "nodate" | "poster" | "stuck" | "unchecked" | "ended";

/** 정기 실행이 공개하지 않은 수집분에 남기는 이유(collector/tools/publish_verified.py) */
export type PublishHold = { reason?: string; detail?: string; at?: string };
type Post = { content?: Record<string, unknown> | null; image_urls?: string[] | null };

export const ISO = /^20\d\d-\d\d-\d\d$/;
export const WINDOW_DAYS = 60;   // 정기 실행의 공개 범위(오늘~60일 뒤, collector/main.py)
export const POSTER_HOLDS = ["no_poster", "poster_unreachable", "placeholder_only"];
export const READY = "ready_waiting_date";

export function holdOf(p: Post): PublishHold | null {
    const h = p.content?.publish_hold;
    if (!h || typeof h !== "object") return null;
    const hold = h as PublishHold;
    // 검사한 뒤에 다봄 포스터를 받아 붙인 글(collector/tools/dabom_posters.py)은 다음 정기 실행 전까지 «포스터 없음» 기록이 남는다.
    // 그림이 있으니 «쉬는 출처»로 본다 — 운영자가 원문을 보고 승인하면 공개된다(다음 정기 실행이 남길 이유와 같다)
    const f = p.content?.poster_fetch as { result?: string; at?: string } | undefined;
    if (hold.reason === "no_poster" && f?.result === "ok" && (p.image_urls || []).length && (f.at || "") > (hold.at || ""))
        return { reason: "paused_source", detail: "포스터는 받아 둠", at: f.at };
    // 수집기가 적은 설명(«쉬는 출처(주소) — 다시 읽기 시작하면 검증») 대신 화면에는 포스터가 있는지만 덧붙인다
    if (hold.reason === "paused_source") return { ...hold, detail: (p.image_urls || []).length ? "포스터는 받아 둠" : undefined };
    return hold;
}

export function addDays(day: string, n: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

export function kindOf(p: Post, today: string): Kind {
    const a = (p.content?.ai_suggestion || {}) as Record<string, string | undefined>;
    const s = a.date_start || "", e = a.date_end || "";
    if (!ISO.test(s) || !ISO.test(e)) return "nodate";
    if (e < today) return "ended";
    const r = holdOf(p)?.reason || "";
    if (r === READY) return "ready";
    // 공개 범위(오늘~60일) 밖이면 아직 판단할 때가 아니다 → «아직 검사 전»
    // · 쉬는 출처라 검사하지 않은 글(운영자 2026-12-05 «둘 다 고쳐» — 창원문화재단 2027년 공연 68건이 «검증에서 멈춤»에 있었다)
    // · 미리 검사했더니 원문에 아직 포스터가 없는 글(2026-12-24 운영자 «사람판단에 포스터가 왜이리 많이 없는지» — 창원문화재단을
    //   다시 읽기 시작하자 2027년 3~6월 공연 85건이 «포스터 없음»으로 올라왔다). 정기 실행이 원문에 포스터가 올라왔는지 계속 본다.
    //   운영자가 승인한 글은 그대로 보인다
    const far = s > addDays(today, WINDOW_DAYS);
    if (far && (r === "paused_source" || (POSTER_HOLDS.includes(r) && !p.content?.publish_approved_at))) return "unchecked";
    if (POSTER_HOLDS.includes(r)) return "poster";
    // 쉬는 출처인데 받아 둔 그림이 없으면(부산 공공데이터 API 다봄 자료) 승인해도 공개되지 않는다 → «포스터 없음»
    if (r === "paused_source" && !(p.image_urls || []).length && !a.poster_url) return "poster";
    if (r) return "stuck";
    return far ? "unchecked" : "stuck";
}

/** 사람 판단에 들어가는 수집분인가(자동 공개 대기·끝난 것·아직 검사 전 빼고).
 *  «아직 검사 전(60일 뒤 행사)»은 공개 범위 밖이라 사람이 할 일이 없다 — 운영자 2026-12-06 «사람판단도 1차적으로 선별이 되서 올라와야지» */
export const needsHuman = (k: Kind) => k !== "ready" && k !== "ended" && k !== "unchecked";
