// «공개 승인» 뒤 바로 공개(specs/031 A): 승인을 적은 글 id 를 서버 경로(/api/admin/publish-approved)에 넘기고 결과를 받는다.
// 서버가 날짜·중복·포스터·원문 링크를 정기 실행과 같은 기준으로 보고 공개한다. 걸린 글은 이유를 돌려주고 승인은 그대로 둔다.
// 같은 장소·같은 기간에 이름이 다른 공개 행사가 있으면(서버 결과 «ask») 승인한 운영자에게 그 자리에서 «같은 행사입니까?»를 묻고
// 답을 서버에 다시 보낸다(운영자 2026-12-05 «종복검사를 먼저 하지 않고 사람확인으로 계속 올리지 않나» — 사람 판단으로 돌려보내지 않는다).
import { supabase } from "@/lib/supabase";
import { clearAdminReadCache } from "@/lib/adminReadCache";

export type AskEvent = { id: string; title: string; start: string | null; end: string | null; venue: string | null };
export type PublishResult = { id: string; title: string; state: "published" | "duplicate" | "held" | "skipped" | "ask"; reason: string; event_id?: string; ask?: AskEvent };
type Answers = { same_as?: Record<string, string>; not_same?: Record<string, string[]> };

async function call(ids: string[], answers: Answers = {}): Promise<PublishResult[]> {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("로그인이 필요합니다");
    const out: PublishResult[] = [];
    for (let i = 0; i < ids.length; i += 20) {   // 서버가 한 번에 20건까지 받는다
        const r = await fetch("/api/admin/publish-approved", {
            method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ ids: ids.slice(i, i + 20), ...answers }),
        });
        const j = await r.json().catch(() => ({}));
        clearAdminReadCache();   // 서버가 DB 를 바꿨다 — 관리자 읽기 기억을 비운다
        if (!r.ok) throw new Error(j.error || `서버 오류(${r.status})`);
        out.push(...((j.results || []) as PublishResult[]));
    }
    return out;
}

const when = (e: AskEvent) => `${e.start || "?"}${e.end && e.end !== e.start ? ` ~ ${e.end}` : ""}${e.venue ? ` · ${e.venue}` : ""}`;

/** 바로 공개. ask: 같은 장소·기간 행사를 물을 때 쓰는 창(기본 window.confirm — «확인» = 같은 행사) */
export async function publishNow(ids: string[], ask: (msg: string) => boolean = (m) => window.confirm(m)): Promise<PublishResult[]> {
    if (!ids.length) return [];
    let results = await call(ids);
    for (let round = 0; round < 3; round++) {   // 한 글에 같은 장소 행사가 여럿이면 하나씩 묻는다
        const asks = results.filter(r => r.state === "ask" && r.ask);
        if (!asks.length) break;
        const answers: Required<Answers> = { same_as: {}, not_same: {} };
        for (const r of asks) {
            const e = r.ask!;
            const same = ask(`«${r.title || "제목 없음"}»\n\n같은 장소·같은 기간에 이미 공개된 행사가 있습니다:\n- ${e.title} (${when(e)})\n\n같은 행사입니까?\n«확인»: 같은 행사 — 이 글은 중복으로 닫습니다.\n«취소»: 다른 공연·전시 — 이어서 공개합니다.`);
            if (same) answers.same_as[r.id] = e.id; else answers.not_same[r.id] = [e.id];
        }
        const again = await call(asks.map(r => r.id), answers);
        results = results.map(r => again.find(x => x.id === r.id) || r);
    }
    return results;
}

/** 결과 알림 글: 공개 n · 중복 n · 공개 안 함 n + 걸린 것의 이유 */
export function publishSummary(results: PublishResult[]): string {
    const n = (k: PublishResult["state"]) => results.filter(r => r.state === k).length;
    const lines = results.filter(r => r.state !== "published").slice(0, 8)
        .map(r => `- ${r.title || r.id.slice(0, 8)}: ${r.state === "duplicate" ? "중복 — " : r.state === "skipped" ? "건너뜀 — " : r.state === "ask" ? "같은 행사인지 답하지 않음 — " : ""}${r.reason}`);
    return `공개 ${n("published")}건${n("duplicate") ? ` · 중복 ${n("duplicate")}건` : ""}${n("held") + n("ask") ? ` · 공개 안 함 ${n("held") + n("ask")}건` : ""}${n("skipped") ? ` · 건너뜀 ${n("skipped")}건` : ""}`
        + (lines.length ? `\n\n${lines.join("\n")}${n("held") ? "\n\n공개 안 한 글은 승인이 남아 있어 고친 뒤 다시 승인하거나, 정기 실행이 다시 확인합니다." : ""}` : "");
}

export const AFTER_APPROVE_NOW = "승인하면 바로 날짜·중복·포스터·원본 링크를 확인해 공개합니다. 같은 장소·같은 기간 행사가 있으면 같은 행사인지 묻습니다. 확인에 걸리면 공개하지 않고 이유를 알려 드립니다.";
