/**
 * 공간 안내 설문 (specs/033-venue-survey). 문항 원본: docs/partner/venue_survey_items.json
 * (화면은 그 복사본 src/content/venue_survey_items.json 을 읽는다 — 두 파일이 같은지 시험이 본다).
 * 서버 검사는 DB 함수 submit_venue_survey(supabase/migrations/20261217120000_venue_survey.sql)가 한 번 더 한다.
 * 이 파일은 순수 함수만 둔다(문항 정의를 인자로 받는다) — node 시험에서 그대로 부른다.
 */

export type TypeId = "theater" | "gallery" | "music" | "special";
export type Kind = "single" | "multi" | "text" | "number" | "check" | "url" | "photo";
export type Item = {
    id: string; q: string; kind: Kind; required: boolean;
    options?: string[]; max_len?: number; max_pick?: number; max_count?: number;
    example?: string; note?: string; show_if?: Record<string, string | string[]>;
    publish: "public" | "stat" | "admin"; use: string[];
};
export type Section = { id: string; part: 1 | 2; label: string; applies: TypeId[]; intro?: string; items: Item[] };
export type SurveyDef = { version: string; types: { id: TypeId; label: string; desc: string }[]; sections: Section[] };
export type Answers = Record<string, unknown>;

export const TYPE_IDS: TypeId[] = ["theater", "gallery", "music", "special"];
export const PUBLISH_LABEL = { public: "공개", stat: "합계만", admin: "운영자만" } as const;

/** c_type 보기 → 유형 id (보기 순서가 theater·gallery·music·special 과 같다) */
export function typeFromAnswer(def: SurveyDef, v: unknown): TypeId | null {
    const opts = itemById(def, "c_type")?.options || [];
    const i = typeof v === "string" ? opts.indexOf(v) : -1;
    return i >= 0 ? TYPE_IDS[i] ?? null : null;
}
export function typeOption(def: SurveyDef, t: TypeId | null | undefined): string | undefined {
    if (!t) return undefined;
    return itemById(def, "c_type")?.options?.[TYPE_IDS.indexOf(t)];
}
export function typeLabel(def: SurveyDef, t: string | null | undefined): string {
    return def.types.find(x => x.id === t)?.label || "-";
}

export function itemById(def: SurveyDef, id: string): Item | undefined {
    for (const s of def.sections) for (const it of s.items) if (it.id === id) return it;
    return undefined;
}

export function isEmpty(v: unknown): boolean {
    return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "string" && v.trim() === "");
}

/** show_if: {문항: 값 | [값…]} 이 모두 맞아야 보인다 */
export function shown(it: Item, a: Answers): boolean {
    if (!it.show_if) return true;
    return Object.entries(it.show_if).every(([k, want]) => {
        const v = a[k];
        return Array.isArray(want) ? want.includes(v as string) : v === want;
    });
}

/** 그 부(part)에서 지금 보여 줄 묶음과 문항. 유형을 아직 안 골랐으면 모든 유형에 걸친 묶음만 */
export function visibleSections(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers): Section[] {
    return def.sections
        .filter(s => s.part === part && (type ? s.applies.includes(type) : s.applies.length === TYPE_IDS.length))
        .map(s => ({ ...s, items: s.items.filter(it => shown(it, a)) }))
        .filter(s => s.items.length > 0);
}

export type FieldError = { id: string; msg: string };

/** 보내기 전 검사. hasContact = 연락처가 이미 저장돼 있음(다시 적지 않아도 됨) */
export function checkPart(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers, opts: { hasContact?: boolean } = {}): FieldError[] {
    const errs: FieldError[] = [];
    if (part === 1 && !type) errs.push({ id: "c_type", msg: "공간 유형을 골라 주세요." });
    for (const s of visibleSections(def, part, type, a)) {
        for (const it of s.items) {
            const v = a[it.id];
            if (it.kind === "photo") continue;
            if (it.id === "c_contact" && opts.hasContact && isEmpty(v)) continue;
            if (it.kind === "check") {
                if (it.required && v !== true) errs.push({ id: it.id, msg: "동의에 체크해 주세요." });
                continue;
            }
            if (isEmpty(v)) {
                if (it.required) errs.push({ id: it.id, msg: it.kind === "multi" ? "하나 이상 골라 주세요." : it.kind === "single" ? "하나 골라 주세요." : "적어 주세요." });
                continue;
            }
            if (it.kind === "text" && String(v).trim().length > (it.max_len || 300)) errs.push({ id: it.id, msg: `${it.max_len || 300}자 안으로 줄여 주세요.` });
            if (it.kind === "url" && !/^https?:\/\/\S+$/i.test(String(v).trim())) errs.push({ id: it.id, msg: "https:// 로 시작하는 주소를 넣어 주세요." });
            if (it.kind === "number") {
                const n = Number(String(v).replace(/[,\s]/g, ""));
                if (!Number.isInteger(n) || n < 0 || n > 1000000) errs.push({ id: it.id, msg: "숫자만 넣어 주세요." });
            }
            if (it.kind === "multi" && it.max_pick && Array.isArray(v) && v.length > it.max_pick) errs.push({ id: it.id, msg: `${it.max_pick}개까지 골라 주세요.` });
        }
    }
    return errs;
}

/**
 * 서버로 보낼 그 부의 답. 지금 보이는 문항만 담는다 — 서버는 그 부의 답을 통째로 바꾸므로
 * 유형을 바꿔 사라진 문항, 조건이 풀려 숨은 문항의 옛 값은 저장에서 빠진다. 사진 문항은 아직 보내지 않는다
 */
export function buildPayload(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers): Answers {
    const out: Answers = {};
    for (const s of visibleSections(def, part, type, a)) {
        for (const it of s.items) {
            const v = a[it.id];
            if (it.kind === "photo" || isEmpty(v)) continue;
            if (it.kind === "text" || it.kind === "url") out[it.id] = String(v).trim();
            else if (it.kind === "number") out[it.id] = Number(String(v).replace(/[,\s]/g, ""));
            else if (it.kind === "multi") out[it.id] = (it.options || []).filter(o => (v as string[]).includes(o));   // 보기 순서로
            else out[it.id] = v;
        }
    }
    return out;
}

/** DB 함수 오류 → 화면 문구 */
export function serverErrorText(message: string): string {
    const m = message || "";
    if (m.includes("daily_limit")) return "오늘은 더 받을 수 없어요. 내일 다시 보내 주시거나 인스타그램 @picka.news로 DM 주세요.";
    if (m.includes("invalid_token")) return "링크가 맞지 않거나 끊겼어요. 인스타그램 @picka.news로 DM 주세요.";
    if (m.includes("contact_required")) return "연락드릴 곳을 적어 주세요.";
    if (m.includes("consent_required")) return "동의에 체크해 주세요.";
    if (m.includes("respondent_required")) return "답한 분의 이름과 역할을 적어 주세요.";
    if (m.includes("type_required")) return "공간 유형을 골라 주세요.";
    if (m.includes("venue_name_required")) return "공간 이름을 적어 주세요.";
    if (m.includes("venue_address_required")) return "공간 주소를 적어 주세요.";
    if (m.includes("bad_insta")) return "인스타그램 계정은 @계정 모양으로 적어 주세요.";
    if (m.includes("part1_first")) return "1부를 먼저 보내 주세요.";
    if (m.includes("too_long") || m.includes("bad_value") || m.includes("unknown_item")) return "답 하나가 형식에 맞지 않아요. 표시된 칸을 확인해 주세요.";
    return "보내지 못했어요. 잠시 뒤 다시 해 주시거나 인스타그램 @picka.news로 DM 주세요.";
}

/** «12월 17일 14:05» (한국 시각) */
export function kstStamp(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(Date.parse(iso) + 9 * 3600e3);
    return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** 답 한 칸을 사람이 읽는 글로 */
export function showValue(v: unknown): string {
    if (Array.isArray(v)) return v.join(" · ");
    if (v === true) return "동의";
    if (v === false) return "동의 안 함";
    return v == null ? "" : String(v);
}
