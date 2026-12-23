// 관리자 «출처·단체 › 공간 설문» 결과 화면의 계산 (2026-12-23, 시안 docs/partner/venue_survey_report_mock.html 을 옮김).
// 응답마다 «확인·반려»를 누르지 않는다 — 공간이 쓰고 동의한 답은 바로 쓸 수 있는 답으로 보고, 그대로 실을 수 없는 것만 «살펴볼 것»에 모은다.
// 화면(app/admin/venue-survey/page.tsx)은 DB 에서 읽은 줄을 여기 넘겨 숫자·목록을 받는다. 숫자는 늘 DB 에서 센다.
// 타입만 가져온다(노드 시험이 이 파일만 바로 읽도록 — 다른 lib 시험과 같은 방식)
import type { Answers, Confirm, Item, SurveyDef, TypeId } from "./venueSurveyV2";

const isEmpty = (v: unknown) => v === undefined || v === null || v === false || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);

export type ExtraItem = { label: string; value: string; source?: string; at?: string; public?: boolean };
export type Resp = {
    id: string; nm: string; type: TypeId | null; region: string; p1: string; p2: string | null;
    photos: number; photoConsent: boolean; answers: Answers; confirm: Confirm; prefill: Record<string, { value?: string } | undefined>;
    extra: ExtraItem[]; venueAddress: string | null;
};
export type Sent = { nm: string; type: string | null; sentAt: string };
export type NoPage = { nm: string; note: string };
export type FixLine = { label: string; old: string; now: string };
export type Todo = { nm: string; what: string; detail: string; badge: string; tone: "ask" | "off" };

/** 시험 응답: source 가 test 이거나 이름이 «ㅇ» */
export function isTestResponse(source: string | null | undefined, name: string | null | undefined): boolean {
    return source === "test" || (name || "").trim() === "ㅇ";
}

const show = (v: unknown) => (Array.isArray(v) ? v.join(", ") : v === true ? "동의함" : String(v));
// 주소 견주기: «부산광역시»·«부산», «경상남도»·«경남»·생략, 띄어쓰기는 같은 것으로 본다. 한쪽이 다른 쪽에 층·호수만 더 붙인 것도 같은 곳
const squash = (s: string) => s.replace(/\s|[,·()]/g, "").replace(/(광역시|특별시|특별자치시|특별자치도)/g, "")
    .replace(/^(경상남도|경남|부산|서울|대구|울산|경상북도|경북)/, "").toLowerCase();
// 길 이름 + 건물 번호(도로명), 없으면 동·리 + 번지(지번). 건물 이름·층 설명이 붙어도 같은 곳으로 본다(솔트갤러리 12/23)
function addrKey(s: string): string | null {
    const road = s.match(/([가-힣A-Za-z0-9]+(?:로|길))\s*(\d+(?:-\d+)?)/);
    if (road) return `R:${road[1]}${road[2]}`;
    const lot = s.match(/([가-힣0-9]+(?:동|리|가))\s*(?:산\s*)?(\d+(?:-\d+)?)/);
    return lot ? `J:${lot[1]}${lot[2]}` : null;
}
export function sameAddress(a: string, b: string): boolean {
    const ka = addrKey(a), kb = addrKey(b);
    if (ka && kb) return ka === kb;
    const x = squash(a), y = squash(b);
    return !!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x));
}

function itemsOfType(def: SurveyDef, t: TypeId | null): Map<string, Item> {
    return new Map(def.sections.filter(s => !t || s.applies.includes(t)).flatMap(s => s.items.map(i => [i.id, i] as [string, Item])));
}

/** 개요 줄(prefill_fields) 중 이 공간 유형에 해당하는 연결 문항 */
export function itemsOfRow(def: SurveyDef, r: Pick<Resp, "type">, key: string): string[] {
    const its = itemsOfType(def, r.type);
    return (def.prefill_fields.find(p => p.key === key)?.items || []).filter(id => its.has(id));
}

/** 응답 하나를 풀어 둔다: 미리 채운 값을 맞다고 확인한 문항(pre), 고쳐 준 값(fixed), 고친다 했는데 값이 없는 줄(ask) */
export function analyze(def: SurveyDef, r: Resp): { pre: Record<string, string>; fixed: FixLine[]; ask: FixLine[] } {
    const pre: Record<string, string> = {}, fixed: FixLine[] = [], ask: FixLine[] = [];
    for (const [k, c] of Object.entries(r.confirm || {})) {
        if (!c || typeof c !== "object") continue;
        const label = def.prefill_fields.find(p => p.key === k)?.label || k;
        const old = String(r.prefill?.[k]?.value || "");
        const its = itemsOfRow(def, r, k);
        if (c.status === "confirmed") for (const id of its) if (isEmpty(r.answers[id])) pre[id] = old;
        if (c.status === "corrected") {
            const got = [its.filter(id => !isEmpty(r.answers[id])).map(id => show(r.answers[id])).join(" / "), String(c.value || "").trim()].filter(Boolean).join(" — ");
            (got ? fixed : ask).push({ label, old, now: got });
        }
    }
    return { pre, fixed, ask };
}

/** «살펴볼 것»: ① 고친다 했는데 값·연결 문항 답이 없음 ② 소개 글이 있는데 싣는 데 동의 표시가 없음 ③ 공간이 고친 주소가 피카 주소와 다름 + 페이지를 원하지 않는 공간 */
export function todos(def: SurveyDef, rs: Resp[], noPage: NoPage[]): Todo[] {
    const out: Todo[] = [];
    for (const r of rs) {
        for (const x of analyze(def, r).ask)
            out.push({ nm: r.nm, what: `«${x.label}»을 고치겠다고 표시했지만 적은 값이 없습니다.`, detail: `미리 채웠던 값: ${x.old || "(없음)"}`, badge: "다시 물어보기", tone: "ask" });
        if (!isEmpty(r.answers.c_intro) && r.answers.c_publish_consent !== true)
            out.push({ nm: r.nm, what: "소개 글을 썼지만 싣는 데 동의 표시가 없습니다.", detail: "동의를 받기 전에는 소개 글을 싣지 않습니다.", badge: "동의 물어보기", tone: "ask" });
        const addr = r.confirm?.address;
        const newAddr = addr?.status === "corrected" ? String(addr.value || "").trim() : "";
        if (newAddr && r.venueAddress && !sameAddress(newAddr, r.venueAddress))
            out.push({ nm: r.nm, what: `공간이 적어 준 주소(${newAddr})와 피카에 있는 주소(${r.venueAddress})가 다릅니다.`, detail: "길찾기 위치에 쓰는 값이라 같은 곳인지 확인이 필요합니다.", badge: "주소 확인", tone: "ask" });
    }
    for (const n of noPage) out.push({ nm: n.nm, what: "공간 페이지를 만들지 않기를 원합니다.", detail: n.note, badge: "페이지 만들지 않음", tone: "off" });
    return out;
}

/** 날짜별 받은 답(첫 보낸 날 ~ 오늘, 한국 날짜) */
export function byDay(rs: Resp[], firstDay: string, today: string): { day: string; n: number }[] {
    const days = new Map<string, number>();
    for (let d = new Date(`${firstDay}T00:00Z`); d <= new Date(`${today}T00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) days.set(d.toISOString().slice(0, 10), 0);
    for (const r of rs) { const k = r.p1.slice(0, 10); if (days.has(k)) days.set(k, (days.get(k) || 0) + 1); }
    return [...days].map(([day, n]) => ({ day, n }));
}

/** 유형별 보낸 곳·답한 곳 */
export function byType(def: SurveyDef, rs: Resp[], sent: Sent[]): { label: string; sent: number; answered: number }[] {
    return def.types.map(t => ({ label: t.label, sent: sent.filter(s => s.type === t.id).length, answered: rs.filter(r => r.type === t.id).length }))
        .filter(t => t.sent || t.answered).sort((a, b) => b.sent - a.sent || b.answered - a.answered);
}

export const GROUPS: { label: string; types: TypeId[]; common?: boolean }[] = [
    { label: "공통", types: ["theater", "rental_hall", "live_club", "music_bar", "salon_classical", "gallery", "special"], common: true },
    { label: "갤러리", types: ["gallery"] },
    { label: "공연장", types: ["theater", "rental_hall"] },
    { label: "복합 문화공간", types: ["special"] },
    { label: "라이브클럽·재즈바·살롱", types: ["live_club", "music_bar", "salon_classical"] },
];

export type QStat = { id: string; q: string; multi: boolean; answered: number; options: { option: string; who: string[] }[]; pre: { nm: string; value: string }[]; missing: string[] };

/** 문항별 집계(고르는 문항만). 공통 묶음은 모든 유형에 걸린 절, 나머지는 그 유형에만 걸린 절 */
export function questionStats(def: SurveyDef, rs: Resp[], group: (typeof GROUPS)[number]): { section: string; qs: QStat[] }[] {
    const all = def.types.length;
    const inG = rs.filter(r => r.type && group.types.includes(r.type));
    const pres = new Map(inG.map(r => [r.id, analyze(def, r).pre]));
    const out: { section: string; qs: QStat[] }[] = [];
    for (const s of def.sections) {
        const common = s.applies.length === all;
        if (!!group.common !== common || !s.applies.some(t => group.types.includes(t))) continue;
        const qs: QStat[] = [];
        for (const it of s.items) {
            if (!["single", "multi"].includes(it.kind) || it.id === "c_type") continue;
            const who = inG.filter(r => r.type && s.applies.includes(r.type));
            const a = who.filter(r => !isEmpty(r.answers[it.id]));
            const pre = who.filter(r => pres.get(r.id)?.[it.id] !== undefined);
            if (!a.length && !pre.length) continue;
            const m = new Map<string, string[]>();
            for (const r of a) for (const o of ([] as unknown[]).concat(r.answers[it.id])) m.set(String(o), [...(m.get(String(o)) || []), r.nm]);
            qs.push({
                id: it.id, q: it.q, multi: it.kind === "multi", answered: a.length,
                options: [...m].map(([option, w]) => ({ option, who: w })).sort((x, y) => y.who.length - x.who.length),
                pre: pre.map(r => ({ nm: r.nm, value: pres.get(r.id)?.[it.id] || "" })),
                missing: who.filter(r => !a.includes(r) && !pre.includes(r)).map(r => r.nm),
            });
        }
        if (qs.length) out.push({ section: `${s.part}부 · ${s.label}`, qs });
    }
    return out;
}

/** 소개 글·한마디 문항(절 id intro·story 의 글 문항) */
export function storyItems(def: SurveyDef): Item[] {
    return def.sections.filter(s => ["intro", "story"].includes(s.id)).flatMap(s => s.items).filter(i => i.kind === "text");
}

export { show as showAnswer };
