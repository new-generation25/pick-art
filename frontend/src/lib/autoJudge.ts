// 공개 판단 «자동판단»의 규칙(specs/025). 운영자 2026-11-29 «api만 작동하도록해» — 판단은 서버 API(/api/admin/auto-judge)가
// 버튼을 누른 그 자리에서 Claude API 로 한다(PC 예약작업 pick-art-auto-judge 는 꺼 둠).
// 대상 고르기·결과 검사·저장 값은 collector/tools/auto_judge.py(targets·validate·apply_one)와 같게 둔다. 규칙을 바꾸면 둘 다 고친다.

export const BY = "claude:auto_judge";
export const PREFIX = "Claude 자동판단: ";
export const LIMIT = 40;
const ISO = /^20\d\d-\d\d-\d\d$/;
const BUCKET_ORDER: Record<string, number> = { candidate: 0, human: 1, consent: 2 };

type C = Record<string, unknown>;
export type Row = { id: string; status: string; source?: string | null; source_url?: string | null; content: C | null; image_urls?: string[] | null; collected_at?: string | null };
export type Decision = { decision: "publish" | "reject" | "hold"; reason: string; date_start: string; date_end: string; evidence: string; official_url: string };

export const todayKST = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

/** 운영자(또는 앞선 판단)가 승인해 다음 정기 실행을 기다리는 글 */
export function waiting(c: C): boolean {
    const ok = str(c.publish_approved_at);
    if (!ok) return false;
    const failed = str(c.publish_failed_at);
    return !(failed && failed >= ok);
}

/** 판단 대상: 공개 후보·사람 판단·동의 필요 중 승인 대기가 아닌 것. 아직 자동판단을 받지 않은 것부터, 갈래 순, 오래된 것부터 */
export function targets<T extends Row>(rows: T[]): T[] {
    return rows
        .filter(r => { const c = r.content || {}; return str(c.review_bucket) in BUCKET_ORDER && !waiting(c); })
        .sort((a, b) => {
            const ca = a.content || {}, cb = b.content || {};
            return (ca.auto_judge ? 1 : 0) - (cb.auto_judge ? 1 : 0)
                || BUCKET_ORDER[str(ca.review_bucket)] - BUCKET_ORDER[str(cb.review_bucket)]
                || str(a.collected_at).localeCompare(str(b.collected_at));
        });
}

type Note = { at?: string; by?: string; text?: string };
/** 운영자가 쓴 코멘트만(세션·자동판단의 처리 기록 [처리]·[조치]·[검토], by «세션»·claude 는 뺀다) */
export function operatorNotes(c: C): { at: string; text: string }[] {
    const notes = Array.isArray(c.admin_notes) ? (c.admin_notes as Note[]) : [];
    return notes
        .filter(n => n && typeof n === "object" && str(n.text).trim()
            && !/^(세션|claude)/.test(str(n.by)) && !/^(\[처리\]|\[조치\]|\[검토\])/.test(str(n.text).trimStart()))
        .map(n => ({ at: str(n.at), text: str(n.text).trim() }));
}

/** 이미 공개된 행사와 견줄 느슨한 제목(dedupe.loose 와 같은 생각): [지역]·연극/뮤지컬/오페라 접두·연도·기호·공백을 뺀다 */
export function loose(title: string): string {
    let t = (title || "").replace(/\[[^\]]*\]/g, " ").trim();
    t = t.replace(/^(연극|뮤지컬|오페라)\s*/, "").replace(/(?<!\d)20\d\d(?!\d)/g, "").replace(/×/g, "x");
    const out = t.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
    return out || (title || "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
}

/** 느슨한 제목이 같거나, 짧은 쪽(3글자 이상)이 긴 쪽에 들어 있으면 같은 행사 후보(dedupe.similar) */
export function similar(a: string, b: string): boolean {
    if (!a || !b) return false;
    const [s, l] = a.length <= b.length ? [a, b] : [b, a];
    return s === l || (s.length >= 3 && l.includes(s));
}

/** Claude 가 낸 결정의 모양 검사(auto_judge.py validate 와 같은 규칙). 틀리면 이유 목록 */
export function validateDecision(d: Decision): string[] {
    const errs: string[] = [];
    if (!["publish", "reject", "hold"].includes(d.decision)) errs.push("decision 은 publish·reject·hold 중 하나");
    if (!d.reason.trim()) errs.push("reason 이 비었음");
    for (const k of ["date_start", "date_end"] as const) if (d[k] && !ISO.test(d[k])) errs.push(`${k} 는 YYYY-MM-DD`);
    if (!!d.date_start !== !!d.date_end) errs.push("date_start·date_end 는 함께 넣는다");
    if (d.date_start && !d.evidence.trim()) errs.push("날짜를 넣으면 evidence(근거 원문)가 필요");
    if (d.date_start && d.date_end && d.date_end < d.date_start) errs.push("date_end 가 date_start 보다 앞");
    if (d.official_url && !/^https?:\/\//.test(d.official_url)) errs.push("official_url 은 http(s) 주소");
    return errs;
}

/** 한 글의 결정을 반영할 값(auto_judge.py apply_one). status null 이면 반영하지 않는다 */
export function applyOne(d: Decision, cur: Row | null, reqId: string, now: string, today = todayKST()):
    { status: string | null; content: C | null; result: "publish" | "reject" | "hold" | "skipped"; note: string } {
    if (!cur || cur.status !== "REVIEW") return { status: null, content: null, result: "skipped", note: "이미 REVIEW 가 아님" };
    const c: C = { ...(cur.content || {}) };
    if (waiting(c)) return { status: null, content: null, result: "skipped", note: "그사이 공개 승인됨" };
    if ((c.auto_judge as C | undefined)?.request_id === reqId) return { status: null, content: null, result: "skipped", note: "이번 요청에서 이미 판단함" };
    const bucket = str(c.review_bucket);
    const a: C = { ...((c.ai_suggestion as C) || {}) };
    const start = d.date_start || str(a.date_start), end = d.date_end || str(a.date_end);
    let decision = d.decision, note = "";
    if (decision === "publish" && bucket === "consent") { decision = "hold"; note = "동의 필요 글은 허락 없이 공개하지 않음 — 공개 판단을 보류로 바꿈"; }
    else if (decision === "publish" && !(ISO.test(start) && ISO.test(end))) { decision = "hold"; note = "공개하려면 시작일·끝나는 날이 필요 — 보류로 바꿈"; }
    else if (decision === "publish" && !str(a.region).trim()) { decision = "hold"; note = "지역 칸이 비어 공개하면 «경남»으로 들어감 — 지역·장소를 넣은 뒤 승인 필요, 보류로 바꿈"; }
    else if (decision === "publish" && end < today) { decision = "reject"; note = "끝나는 날이 지남 — 제외로 바꿈"; }
    const reason = d.reason.trim();
    const judge: C = { decision, reason, at: now, request_id: reqId, by: "claude", via: "api" };
    if (note) judge.note = note;
    if (d.evidence.trim()) judge.evidence = d.evidence.trim();
    if (d.official_url) judge.official_url = d.official_url;
    c.auto_judge = judge;
    if (decision === "publish") {
        c.publish_approved_at = now;
        c.publish_approved_by = BY;
        if (d.date_start) {
            a.date_start = d.date_start; a.date_end = d.date_end;
            c.ai_suggestion = a;
            c.dates_set_by_claude = { at: now, start: d.date_start, end: d.date_end, evidence: d.evidence };
        }
        return { status: "REVIEW", content: c, result: "publish", note };
    }
    if (decision === "reject") {
        delete c.publish_approved_at; delete c.publish_failed_at;
        c.rejected_reason = PREFIX + reason;
        c.rejected_by = BY;
        c.rejected_at = now;
        c.rejected_from = { status: "REVIEW", bucket: c.review_bucket ?? null, review_reason: c.review_reason ?? null };
        return { status: "REJECTED", content: c, result: "reject", note };
    }
    return { status: "REVIEW", content: c, result: "hold", note };
}
