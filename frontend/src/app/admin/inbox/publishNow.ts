// «공개 승인» 뒤 바로 공개(specs/031 A): 승인을 적은 글 id 를 서버 경로(/api/admin/publish-approved)에 넘기고 결과를 받는다.
// 서버가 날짜·중복·포스터·원문 링크를 정기 실행과 같은 기준으로 보고 공개한다. 걸린 글은 이유를 돌려주고 승인은 그대로 둔다.
import { supabase } from "@/lib/supabase";

export type PublishResult = { id: string; title: string; state: "published" | "duplicate" | "held" | "skipped"; reason: string; event_id?: string };

export async function publishNow(ids: string[]): Promise<PublishResult[]> {
    if (!ids.length) return [];
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    if (!token) throw new Error("로그인이 필요합니다");
    const out: PublishResult[] = [];
    for (let i = 0; i < ids.length; i += 20) {   // 서버가 한 번에 20건까지 받는다
        const r = await fetch("/api/admin/publish-approved", {
            method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ ids: ids.slice(i, i + 20) }),
        });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `서버 오류(${r.status})`);
        out.push(...((j.results || []) as PublishResult[]));
    }
    return out;
}

/** 결과 알림 글: 공개 n · 중복 n · 공개 안 함 n + 걸린 것의 이유 */
export function publishSummary(results: PublishResult[]): string {
    const n = (k: PublishResult["state"]) => results.filter(r => r.state === k).length;
    const lines = results.filter(r => r.state !== "published").slice(0, 8)
        .map(r => `- ${r.title || r.id.slice(0, 8)}: ${r.state === "duplicate" ? "중복 — " : r.state === "skipped" ? "건너뜀 — " : ""}${r.reason}`);
    return `공개 ${n("published")}건${n("duplicate") ? ` · 중복 ${n("duplicate")}건` : ""}${n("held") ? ` · 공개 안 함 ${n("held")}건` : ""}${n("skipped") ? ` · 건너뜀 ${n("skipped")}건` : ""}`
        + (lines.length ? `\n\n${lines.join("\n")}${n("held") ? "\n\n공개 안 한 글은 승인이 남아 있어 고친 뒤 다시 승인하거나, 정기 실행이 다시 확인합니다." : ""}` : "");
}

export const AFTER_APPROVE_NOW = "승인하면 바로 날짜·중복·포스터·원본 링크를 확인해 공개합니다. 확인에 걸리면 공개하지 않고 이유를 알려 드립니다.";
