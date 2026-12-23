// «동의 필요» 글에 붙일 허락 DM 표시 — 계정 기준 (2026-12-23 운영자 «이전에 dm을 보냈는데 왜 보낸걸로 표시가 안돼»)
// 자료 둘: ① 물어본 게시물에 적힌 content.consent_ask ② 계정별 DM 기록(ops_snapshots.insta_dm_contacts, collector/tools/insta_state.py dm_contacts)
// «DM 보낼 차례»의 기준은 insta_state.py consent-queue 와 같아야 한다(오늘 이미 연락한 계정을 하루 미루는 것만 다르다).
// 계정 이름과 연락 기록이 들어 있으므로 관리자 화면에서만 쓴다.

export const CONTACTS_SNAPSHOT = "insta_dm_contacts";

export interface DmContact {
    state: "ok" | "waiting" | "failed" | "no" | "withdrawn" | null;
    at?: string;
    event?: string;
    replied?: boolean;
    no_dm?: boolean;
    survey_at?: string;
    asked?: Record<string, string | null>;
}
export type AskTone = "wait" | "yes" | "no" | "off" | "todo";
export interface AskLabel { text: string; tone: AskTone; hint?: string }

type Post = { source_url: string; content: unknown };

const ISO = /^20\d\d-\d\d-\d\d$/;
const handle = (v: unknown) => String(v || "").replace(/\/+$/, "").split("/").pop()!.replace(/^@/, "").toLowerCase();
const codeOf = (url: string) => url.match(/\/(?:p|reel)\/([^/?#]+)/)?.[1] || "";
/** ISO 시각이나 날짜 → 한국 날짜 «12/5» */
function md(v?: string): string {
    if (!v) return "";
    const t = Date.parse(v);
    if (Number.isNaN(t)) return "";
    const k = new Date(t + 9 * 3600e3);
    return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
}
const plusDays = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);

/** 글 하나의 표시. contacts 를 못 읽었으면 게시물에 적힌 것만 보이고, 없으면 null */
export function askState(post: Post, contacts: Record<string, DmContact> | null, today: string): AskLabel | null {
    const c = (post.content || {}) as Record<string, unknown>;
    const ask = c.consent_ask as { status?: string; first_at?: string; at?: string } | undefined;
    const ai = (c.ai_suggestion || {}) as Record<string, unknown>;
    // 제보 계정 글은 공연하는 쪽(performer)에게 묻는다
    const who = contacts?.[handle(ai.performer || ai.account)];
    const status = ask?.status || who?.asked?.[codeOf(post.source_url)];
    const day = md(ask?.first_at || ask?.at || who?.at);
    const sent = day ? ` · ${day} 보냄` : "";

    if (who?.state === "withdrawn") return { text: "허락 철회", tone: "no" };
    if (status === "yes" || status === "posted" || status === "covered") return { text: "허락받음", tone: "yes" };
    if (status === "no") return { text: "거절", tone: "no" };
    if (status === "failed") return { text: "DM 못 받는 계정", tone: "off", hint: "상대가 메시지 요청을 막아 두어 DM 이 가지 않았습니다" };
    if (status) return { text: `답장 받는 중${sent}`, tone: "wait" };
    if (!contacts) return null;

    // 여기부터는 이 글로는 아직 묻지 않은 것
    const start = String(ai.date_start || ""), end = String(ai.date_end || ai.date_start || "");
    if (who?.state === "failed") return { text: "DM 못 받는 계정", tone: "off", hint: "상대가 메시지 요청을 막아 두어 DM 이 가지 않았습니다" };
    if (who?.no_dm) return { text: "DM 제외", tone: "off", hint: "운영자가 DM 대상에서 뺀 계정입니다" };
    if (who?.state === "no") return { text: `전에 거절${md(who.at) ? ` · ${md(who.at)}` : ""}`, tone: "no", hint: who.event };
    if (who?.state === "waiting") {
        return { text: `전에 DM 보냄 · ${md(who.at)} · ${who.replied ? "답장 있음(허락 아님)" : "답 없음"}`, tone: "wait", hint: who.event ? `그때 물은 행사: ${who.event}` : undefined };
    }
    if (!ISO.test(start)) return { text: "날짜 찾는 중", tone: "off", hint: "날짜를 다시 찾고, 그래도 없으면 DM·댓글로 날짜도 함께 묻습니다" };
    if (end < today) return { text: "끝난 행사", tone: "off" };
    // 끝나 가는 행사는 먼저 묻는다(2026-12-23 운영자 «끝나가는 행사면 급하니까 우선적으로 dm을 보내야지», consent-queue urgent 와 같은 3일)
    if (end <= plusDays(today, 3)) return { text: `DM 먼저 보낼 차례 · ${md(end)} 끝남`, tone: "todo", hint: "3일 안에 끝나는 행사라 가장 먼저 묻습니다" };
    return { text: "DM 보낼 차례", tone: "todo" };
}

/** 한 계정의 글들에서 보일 표시: 답 기다림이 있으면 그것만, 아니면 «허락받음»과 «보낼 차례», 둘 다 없으면 앞선 순서로 하나 */
export function askLabels(list: (AskLabel | null)[]): AskLabel[] {
    const all = list.filter((x): x is AskLabel => !!x);
    const first = (t: AskTone) => all.find(x => x.tone === t);
    const wait = first("wait");
    if (wait) return [wait];
    const main = [first("yes"), first("todo")].filter((x): x is AskLabel => !!x);
    return main.length ? main : [first("no") || first("off")].filter((x): x is AskLabel => !!x);
}

/** 공간 설문 DM 은 허락 DM 과 다른 연락이라 따로 보인다 */
export function surveyLabel(who?: DmContact): AskLabel | null {
    return who?.survey_at ? { text: `공간 설문 보냄 · ${md(who.survey_at)}`, tone: "off", hint: "허락 DM 이 아니라 공간 안내 설문입니다" } : null;
}
