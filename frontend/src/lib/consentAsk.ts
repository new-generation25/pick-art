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

// ── «끝난 행사» 탭 (운영자 2026-12-25 «행사가 끝나면 없어지니까 … 탭으로 끝난행사 만들어서 숫자도 보이게해. 상황은 버튼으로») ──
// 허락 DM 에 답이 없는데 «동의 필요»에 남은 글이 없는 계정. 행사가 끝난 것 말고 중복·제외·이미 공개로 빠진 것도 있어 까닭을 함께 보인다.

/** 물어본 게시물의 지금 상태(raw_posts) */
export interface AskedPost { status: string; source_url: string; title?: string | null; dstart?: string | null; dend?: string | null }
export interface ClosedAsk {
    account: string; at: string; days: number; replied: boolean; survey: boolean;
    event: string; url: string | null; labels: AskLabel[];
}
export type ClosedFilter = "all" | "over7" | "over14" | "replied" | "survey";

/** 물어본 게시물 주소(저장된 모양 두 가지). 사라진 계정 것만 읽으려고 미리 만든다 */
export function askedUrls(contacts: Record<string, DmContact> | null, live: Set<string>): string[] {
    return Object.entries(contacts || {}).filter(([a, c]) => c.state === "waiting" && !live.has(a))
        .flatMap(([, c]) => Object.keys(c.asked || {})).flatMap(k => [`https://www.instagram.com/p/${k}/`, `https://www.instagram.com/reel/${k}/`]);
}

/** 물어볼 때 적은 행사 이름 속 기간의 끝나는 날(«2026-12-02~2027-02-23», «2026.12.9~2027.1.31», «~12/31»). 해가 없으면 물은 해(시작보다 이르면 다음 해) */
export function eventEnd(event: string | undefined, at: string | undefined): string {
    const m = (event || "").match(/(?:(\d{1,2})[-./](\d{1,2})\s*)?[~–]\s*(?:(20\d\d)[-./]\s*)?(\d{1,2})[-./](\d{1,2})(?!\d)/);
    if (!m) return "";
    const [, sm, , y, mo, d] = m, year = Number((at || "").slice(0, 4));
    if (!y && !year) return "";
    if (+mo < 1 || +mo > 12 || +d < 1 || +d > 31) return "";
    const yy = y ? +y : sm && +mo < +sm ? year + 1 : year;
    return `${yy}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}`;
}

function whyClosed(p: AskedPost | undefined, today: string, told: string): AskLabel {
    // 수집할 때 끝나는 날을 잘못 읽어 닫힌 글이 있다(소울아트스페이스 12/2~2/23 전시가 12/2 에 끝난 것으로) — 적어 둔 기간이 남았으면 끝났다고 하지 않는다
    if (told >= today && (!p || p.status === "EXPIRED")) return { text: `아직 열리는 중 · ${md(told)}까지`, tone: "todo", hint: "수집한 글은 닫혔지만, 물어볼 때 적은 기간이 남아 있습니다" };
    if (!p) return { text: "수집한 글 없음", tone: "off", hint: "물어본 게시물이 수집 목록에 없어 행사가 끝났는지 알 수 없습니다" };
    const end = p.dend || p.dstart || "";
    if (p.status === "EXPIRED" || (ISO.test(end) && end < today)) return { text: `행사 끝남${md(end) ? ` · ${md(end)}` : ""}`, tone: "off" };
    if (p.status === "PUBLISHED") return { text: "이미 공개됨", tone: "yes", hint: "답을 받기 전에 다른 근거나 승인으로 공개된 행사입니다" };
    if (p.status === "DUPLICATE") return { text: "중복으로 정리", tone: "off", hint: "같은 행사가 다른 글이나 출처로 들어와 이 글은 닫았습니다" };
    if (p.status === "REJECTED") return { text: "제외함", tone: "off", hint: "다루지 않는 글이라 반영하지 않았습니다" };
    return { text: "공개 판단에 있음", tone: "off", hint: "동의 필요가 아닌 다른 갈래에 있습니다" };
}

/** 답이 없는 채로 «동의 필요»에서 빠진 계정. 오래 기다린 순 */
export function closedAsks(contacts: Record<string, DmContact> | null, live: Set<string>, posts: AskedPost[], today: string): ClosedAsk[] {
    const byCode = new Map(posts.map(p => [codeOf(p.source_url), p]));
    return Object.entries(contacts || {}).filter(([a, c]) => c.state === "waiting" && !live.has(a)).map(([account, c]) => {
        const asked = Object.keys(c.asked || {}).map(k => byCode.get(k)).filter((x): x is AskedPost => !!x);
        // 여러 번 물었으면 가장 늦게 끝나는 행사로 까닭을 본다
        const post = asked.sort((x, y) => (y.dend || y.dstart || "").localeCompare(x.dend || x.dstart || ""))[0];
        const days = c.at ? Math.max(0, Math.round((Date.parse(today) - Date.parse(c.at.slice(0, 10))) / 864e5)) : 0;
        const survey = surveyLabel(c);
        const labels: AskLabel[] = [
            c.replied ? { text: `답장 있음(허락 아님) · ${md(c.at)} 보냄`, tone: "todo", hint: "답장은 왔지만 허락한다는 말은 없었습니다. 대화를 열어 확인하세요" }
                : { text: `답 없음 · ${md(c.at)} 보냄 · ${days}일째`, tone: "wait" },
            whyClosed(post, today, eventEnd(c.event, c.at)),
            ...(c.no_dm ? [{ text: "DM 제외", tone: "off" as const, hint: "운영자가 DM 대상에서 뺀 계정입니다" }] : []),
            ...(survey ? [survey] : []),
        ];
        return { account, at: c.at || "", days, replied: !!c.replied, survey: !!survey, event: c.event || post?.title || "", url: post?.source_url || null, labels };
    }).sort((x, y) => x.at.localeCompare(y.at) || x.account.localeCompare(y.account));
}

export const closedPick: Record<ClosedFilter, (x: ClosedAsk) => boolean> = {
    all: () => true, over7: x => !x.replied && x.days > 7, over14: x => !x.replied && x.days > 14, replied: x => x.replied, survey: x => x.survey,
};
