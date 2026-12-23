/**
 * 공간 안내 설문 v2 (2026-12-19, 판 2026-12-19) — 순수 함수만 둔다(문항 정의를 인자로 받는다). node 시험에서 그대로 부른다.
 * 문항 원본: docs/partner/venue_survey_items.json (콘텐츠 질 세션이 관리) → 화면용 복사본 src/content/venue_survey_items.json
 * 설계: docs/partner/venue_survey_confirm_design_2026-12-18.md · 참고 화면 docs/partner/venue_survey_v2_mock.html
 *
 * 1부 맨 앞 «피카가 찾은 우리 공간 정보»는 개요 한 장(confirm_ui)이다.
 *  - 미리 찾은 값을 묶음(찾아오기·예약·입장·공간)별 줄로 보여 주고, 줄마다 «고치기»
 *  - «고치기»를 누르면 그 줄 아래에 원래 문항이 열리고 «이 줄은 모르겠어요»(예매처 공연 단위 값이면 «공연마다 달라요»도)
 *  - 1부 필수는 맨 아래 «위 내용이 맞아요» 한 번. 누르면 고치지 않은 줄은 모두 confirmed
 *  - 줄이 맡은 문항은 아래 빈칸 질문에서 빠진다. 2부 칸(운영 주체·문 연 해)은 2부 그 섹션 안에 줄로
 */

export type TypeId = "theater" | "rental_hall" | "live_club" | "music_bar" | "salon_classical" | "gallery" | "special";
export const TYPE_IDS: TypeId[] = ["theater", "rental_hall", "live_club", "music_bar", "salon_classical", "gallery", "special"];
export type Kind = "single" | "multi" | "text" | "number" | "check" | "url" | "photo";
export type Item = {
    id: string; q: string; kind: Kind; required: boolean;
    options?: string[]; max_len?: number; max_pick?: number; max_count?: number;
    example?: string; note?: string; show_if?: Record<string, string | string[]>;
    publish: "public" | "stat" | "admin"; use: string[];
    unit?: string; approx?: boolean; max_num?: number; pica?: string | string[];
};
export type Section = { id: string; part: 1 | 2; label: string; applies: TypeId[]; intro?: string; items: Item[] };
export type PrefillDef = { key: string; label: string; items: string[] };
export type ConfirmUi = {
    title: string; intro: string; groups: { label: string; keys: string[] }[]; per_show_keys: string[]; per_show_note: string;
    row_action: string; confirm_all: string; part2_keys: string[];
};
export type SurveyDef = {
    version: string;
    types: { id: TypeId; label: string; desc?: string; photo_slots?: string[] }[];
    sections: Section[];
    prefill_fields: PrefillDef[];
    confirm_ui: ConfirmUi;
};
export type Answers = Record<string, unknown>;

/** 사전조사로 찾은 값 한 칸 (venue_survey_invites.prefill 의 한 키) */
export type PrefillField = { value: string; kind?: string; source_url?: string; source_date?: string; quote?: string };
export type Prefill = Record<string, unknown>;
/** 개요 한 줄 = 찾은 값 하나. items = 이 유형·이 부에서 그 값을 묻는 원래 문항 id(«고치기»로 열린다. 없으면 글칸) */
export type Row = { key: string; label: string; field: PrefillField; items: string[]; perShow: boolean };
export type FixStatus = "corrected" | "unknown" | "varies";
export type Fixes = Record<string, { status: FixStatus; value?: string }>;
export type ConfirmStatus = "confirmed" | FixStatus;
export type Confirm = Record<string, { status: ConfirmStatus; value?: string }>;
export type FieldError = { id: string; msg: string };

export function itemById(def: SurveyDef, id: string): Item | undefined {
    for (const s of def.sections) for (const it of s.items) if (it.id === id) return it;
    return undefined;
}
/** c_type 보기(= types[].label) → 유형 id */
export function typeFromAnswer(def: SurveyDef, v: unknown): TypeId | null {
    return def.types.find(t => t.label === v)?.id ?? null;
}
export function typeOption(def: SurveyDef, t: TypeId | null | undefined): string | undefined {
    return t ? def.types.find(x => x.id === t)?.label : undefined;
}
export function isEmpty(v: unknown): boolean {
    return v === undefined || v === null || v === "" || v === false || (Array.isArray(v) && v.length === 0) || (typeof v === "string" && v.trim() === "");
}
/** show_if: {문항: 값 | [값…]} 이 모두 맞아야 보인다. 답이 여러 개(multi)면 하나라도 맞으면 된다 */
export function shown(it: Item, a: Answers): boolean {
    if (!it.show_if) return true;
    return Object.entries(it.show_if).every(([k, want]) => {
        const v = a[k];
        const ws = Array.isArray(want) ? want : [want];
        return Array.isArray(v) ? v.some(x => ws.includes(x as string)) : ws.includes(v as string);
    });
}

/** 그 부의 묶음(문항은 거르지 않음). 유형을 아직 안 골랐으면 모든 유형에 걸친 묶음만 */
export function partSections(def: SurveyDef, part: 1 | 2, type: TypeId | null): Section[] {
    return def.sections.filter(s => s.part === part && (type ? s.applies.includes(type) : s.applies.length === TYPE_IDS.length));
}

/** 개요 줄 목록(prefill_fields 순서). 값이 빈 칸, 이 유형·이 부에 묻는 문항이 없는 칸은 뺀다(문항 없는 칸은 1부에만) */
export function prefillRows(def: SurveyDef, prefill: Prefill | null | undefined, type: TypeId | null, part: 1 | 2): Row[] {
    if (!prefill) return [];
    const vis = new Set(partSections(def, part, type).flatMap(s => s.items.map(i => i.id)));
    const per = new Set(def.confirm_ui.per_show_keys);
    const out: Row[] = [];
    for (const p of def.prefill_fields) {
        const f = prefill[p.key] as PrefillField | undefined;
        if (!f || typeof f !== "object" || typeof f.value !== "string" || !f.value.trim()) continue;
        const items = p.items.filter(id => vis.has(id));
        if (p.items.length ? items.length === 0 : part !== 1) continue;
        out.push({ key: p.key, label: p.label, field: f, items, perShow: f.kind === "예매처" && per.has(p.key) });
    }
    return out;
}

/** 줄이 맡은 문항 id(아래 빈칸 질문에서 빠진다) */
export function coveredIds(rows: Row[]): Set<string> {
    return new Set(rows.flatMap(r => r.items));
}

/** 1부 개요의 묶음: confirm_ui.groups 순서대로, 줄이 있는 묶음만 */
export function rowGroups(def: SurveyDef, rows: Row[]): { label: string; rows: Row[] }[] {
    const by = new Map(rows.map(r => [r.key, r]));
    return def.confirm_ui.groups
        .map(g => ({ label: g.label, rows: g.keys.map(k => by.get(k)).filter((r): r is Row => !!r) }))
        .filter(g => g.rows.length > 0);
}

const KIND_WORD: Record<string, string> = {
    "공식": "누리집·공식 안내", "인스타": "인스타 소개글", "예매처": "예매처 안내", "KOPIS": "KOPIS 공연시설 정보", "피카": "피카에 올라온 행사",
    "기사": "기사", "후기": "후기", "링크페이지": "인스타 링크 페이지", "관광정보": "관광 안내", "검색요약": "검색 결과", "공공안내": "공공 안내",
};
/** 출처를 쉬운 말로(묶음 아래 «출처: …») */
export function kindWord(k: string | undefined): string {
    return (k && KIND_WORD[k]) || k || "자료";
}

/** 피카가 센 값(지난 1년 피카에 실린 행사). 키가 여럿이면 더한다. 없으면 null */
export function picaCount(prefill: Prefill | null | undefined, it: Item): number | null {
    const pc = prefill?.pica_counts as Record<string, number> | undefined;
    if (!pc || !it.pica) return null;
    let sum = 0, any = false;
    for (const k of Array.isArray(it.pica) ? it.pica : [it.pica]) if (typeof pc[k] === "number") { sum += pc[k]; any = true; }
    return any ? sum : null;
}

/** 지금 보여 줄 빈칸 질문: 그 부의 묶음에서 조건(show_if)에 맞고 줄이 맡지 않은 문항 */
export function questionSections(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers, covered: Set<string>): Section[] {
    return partSections(def, part, type).map(s => ({ ...s, items: s.items.filter(it => shown(it, a) && !covered.has(it.id)) }));
}

/** 그 부에서 검사·저장할 문항: 빈칸 질문 + «바르게 적기»로 연 줄의 원래 문항 */
function activeItems(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers, rows: Row[], fixes: Fixes): Item[] {
    const items = questionSections(def, part, type, a, coveredIds(rows)).flatMap(s => s.items);
    for (const r of rows) {
        if (fixes[r.key]?.status !== "corrected") continue;
        for (const id of r.items) { const it = itemById(def, id); if (it && shown(it, a)) items.push(it); }
    }
    return items;
}

/**
 * 보내기 전 검사.
 *  - 1부에 개요가 있으면 «위 내용이 맞아요»를 눌러야 한다(오류 id = card-summary)
 *  - 줄이 맡은 필수 문항은 그 줄을 «바르게 적기»로 열었을 때만 검사한다. 문항 없는 줄을 고치면 글을 적어야 한다(card-<key>)
 *  - venue: 공용 링크(미리 찾은 답 없음)의 «어느 공간인가요» — 이름·주소 필수
 */
export function checkPart(
    def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers,
    opts: { rows?: Row[]; fixes?: Fixes; allOk?: boolean; venue?: { name: string; address: string } } = {},
): FieldError[] {
    const errs: FieldError[] = [];
    const rows = opts.rows || [], fixes = opts.fixes || {};
    if (part === 1 && opts.venue) {
        if (!opts.venue.name.trim()) errs.push({ id: "v_name", msg: "공간 이름을 적어 주세요." });
        if (opts.venue.address.trim().length < 2) errs.push({ id: "v_address", msg: "공간 주소를 적어 주세요." });
    }
    if (part === 1 && rows.length && !opts.allOk) errs.push({ id: "card-summary", msg: "고칠 줄을 고친 뒤 «위 내용이 맞아요»를 눌러 주세요." });
    // «바르게 적기»를 누른 줄: 글칸(value)이나 연결 문항 답 중 하나면 된다(12/23 — 연결 문항이 고르는 칸뿐이라
    // 구체적으로 고칠 곳이 없던 공간이 있었다: 봄날의책방 운영 시간, 모퉁이극장 관람료·예매). 글칸은 300자까지(서버와 같음)
    for (const r of rows) {
        if (fixes[r.key]?.status !== "corrected") continue;
        const val = String(fixes[r.key]?.value || "").trim();
        if (val.length > 300) errs.push({ id: `card-${r.key}`, msg: `300자까지 적어 주세요. 지금 ${val.length}자예요.` });
        else if (!r.items.length && !val) errs.push({ id: `card-${r.key}`, msg: "바른 값을 적어 주세요." });
    }
    if (part === 1 && !type) errs.push({ id: "c_type", msg: "공간 유형을 골라 주세요." });
    // 글칸에 바른 값을 적은 줄은 연결 문항을 꼭 답하지 않아도 된다
    const fixedIds = new Set(rows.filter(r => fixes[r.key]?.status === "corrected" && !String(fixes[r.key]?.value || "").trim()).flatMap(r => r.items));
    const textFixedIds = new Set(rows.filter(r => fixes[r.key]?.status === "corrected" && String(fixes[r.key]?.value || "").trim()).flatMap(r => r.items));
    for (const it of activeItems(def, part, type, a, rows, fixes)) {
        const v = a[it.id];
        if (it.kind === "photo") continue;
        if (isEmpty(v)) {
            // c_type 은 위에서 «공간 유형을 골라 주세요»로 이미 넣었다 — 두 번 넣으면 «답하지 않은 필수 문항 N개»가 하나 많아진다(12/19)
            if (errs.some(e => e.id === it.id)) continue;
            if (textFixedIds.has(it.id) && !fixedIds.has(it.id)) continue;
            if (it.required || fixedIds.has(it.id)) errs.push({ id: it.id, msg: it.kind === "check" ? "동의해 주셔야 보낼 수 있어요." : "답해 주세요." });
            continue;
        }
        if (it.kind === "text" && it.max_len && String(v).trim().length > it.max_len) errs.push({ id: it.id, msg: `${it.max_len}자까지 적어 주세요. 지금 ${String(v).trim().length}자예요.` });
        if (it.kind === "url" && !/^https?:\/\/\S+$/i.test(String(v).trim())) errs.push({ id: it.id, msg: "https:// 로 시작하는 주소를 넣어 주세요." });
        // 공개 전화번호(12/23 추가): 숫자·하이픈·괄호·+·띄어쓰기만, 숫자 7자 이상
        if (it.id === "c_phone_public" && (!/^[0-9+()\-\s]+$/.test(String(v).trim()) || String(v).replace(/\D/g, "").length < 7)) errs.push({ id: it.id, msg: "전화번호는 숫자와 - 로 적어 주세요. 예: 051-256-1895" });
        if (it.kind === "number") {
            const n = Number(String(v).replace(/[,\s]/g, ""));
            const max = it.max_num ?? 1000000;
            if (!Number.isInteger(n) || n < 0) errs.push({ id: it.id, msg: "숫자만 넣어 주세요." });
            else if (n > max) errs.push({ id: it.id, msg: `${max.toLocaleString("ko-KR")}까지 넣어 주세요.` });
        }
        if (it.kind === "multi" && it.max_pick && Array.isArray(v) && v.length > it.max_pick) errs.push({ id: it.id, msg: `${it.max_pick}개까지 골라 주세요.` });
    }
    return errs;
}

/** 서버로 보낼 그 부의 답: 지금 보이는(검사한) 문항의 값만. 사진은 따로 올린다 */
export function buildPayload(def: SurveyDef, part: 1 | 2, type: TypeId | null, a: Answers, rows: Row[] = [], fixes: Fixes = {}): Answers {
    const out: Answers = {};
    for (const it of activeItems(def, part, type, a, rows, fixes)) {
        const v = a[it.id];
        if (it.kind === "photo" || isEmpty(v)) continue;
        if (it.kind === "number") out[it.id] = Number(String(v).replace(/[,\s]/g, ""));
        else if (it.kind === "text" || it.kind === "url") out[it.id] = String(v).trim();
        else out[it.id] = v;
    }
    return out;
}

/** 줄마다의 확인 상태(confirm_status). «위 내용이 맞아요»를 눌렀으면 고치지 않은 줄은 confirmed */
export function buildConfirm(rows: Row[], fixes: Fixes, allOk: boolean): Confirm {
    const out: Confirm = {};
    for (const r of rows) {
        const f = fixes[r.key];
        // 고친 줄은 연결 문항이 있어도 글칸 값을 함께 남긴다(12/23 전에는 연결 문항이 있으면 버렸다)
        const val = String(f?.value || "").trim();
        if (f) out[r.key] = f.status === "corrected" && val ? { status: f.status, value: val.slice(0, 300) } : { status: f.status };
        else if (allOk) out[r.key] = { status: "confirmed" };
    }
    return out;
}

/** 저장해 둔 줄 확인 상태 → 화면의 고치기 상태(confirmed 는 «위 내용이 맞아요»로) */
export function fixesFromConfirm(confirm: Confirm | null | undefined): { fixes: Fixes; allOk: boolean } {
    const fixes: Fixes = {};
    let allOk = false;
    for (const [k, v] of Object.entries(confirm || {})) {
        if (!v || typeof v !== "object") continue;
        if (v.status === "confirmed") allOk = true;
        else if (v.status === "corrected" || v.status === "unknown" || v.status === "varies") fixes[k] = v.value ? { status: v.status, value: v.value } : { status: v.status };
    }
    return { fixes, allOk };
}

/** 서버 오류 → 읽을 글. field 는 표시할 칸 id(형식 오류일 때) */
export function serverErrorV2(message: string): { error: string; field?: string } {
    const m = message || "";
    const field = m.match(/(?:bad_value|too_long|unknown_item):(\w+)/)?.[1];
    if (m.includes("daily_limit")) return { error: "오늘은 더 받을 수 없어요. 내일 다시 보내 주시거나 인스타그램 @picka.news로 DM 주세요." };
    if (m.includes("invalid_token")) return { error: "링크가 맞지 않거나 끊겼어요. 인스타그램 @picka.news로 DM 주세요." };
    if (m.includes("contact_required")) return { error: "연락드릴 곳을 적어 주세요.", field: "c_contact" };
    if (m.includes("consent_required")) return { error: "동의에 체크해 주세요.", field: "c_consent" };
    if (m.includes("respondent_required")) return { error: "답한 분의 이름과 역할을 적어 주세요.", field: "c_respondent" };
    if (m.includes("type_required")) return { error: "공간 유형을 골라 주세요.", field: "c_type" };
    if (m.includes("venue_name_required")) return { error: "공간 이름을 적어 주세요.", field: "v_name" };
    if (m.includes("venue_address_required")) return { error: "공간 주소를 적어 주세요.", field: "v_address" };
    if (m.includes("bad_insta")) return { error: "인스타그램 계정은 @계정 모양으로 적어 주세요.", field: "v_insta" };
    if (m.includes("part1_first")) return { error: "1부를 먼저 보내 주세요." };
    if (m.includes("bad_photos")) return { error: "사진을 저장하지 못했어요. 사진을 다시 올려 주세요.", field: "c_photos" };
    if (m.includes("confirm")) return { error: "«피카가 찾은 정보»의 고친 값을 확인해 주세요." };
    if (field) return { error: "답 하나가 형식에 맞지 않아요. 표시된 칸을 확인해 주세요.", field };
    return { error: "보내지 못했어요. 잠시 뒤 다시 해 주시거나 인스타그램 @picka.news로 DM 주세요." };
}
