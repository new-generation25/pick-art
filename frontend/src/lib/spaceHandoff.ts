/**
 * 공간 안내 설문 ↔ 파트너십 신청 사이에서 겹치는 내용을 넘긴다 (운영자 2026-12-24 «중복내용은 자동으로 채워지도록»).
 *  - 같은 탭의 sessionStorage 로만 넘긴다. 이름·연락처를 주소창에 싣지 않는다
 *  - 빈칸만 채운다. 이미 적은 값은 그대로 둔다. 동의 체크는 넘기지 않는다(그 양식에서 직접 눌러야 한다)
 *  - 채운 칸은 화면에 이름을 적어 알린다(filled)
 */
import { BUSAN_DISTRICTS } from "./regions";
import { ACTIVITY_FIELDS, GN_CITIES, normInsta, orgNormName, type AgreementInput } from "./partnerAgreement";

const TO_SURVEY = "pica-survey-from-agreement";   // 신청 번호만(내용은 로그인한 본인의 신청 줄에서 읽는다)
const TO_AGREEMENT = "pica-agreement-from-survey";

/** 파트너십 상태: 맺음·확인 중·철회·없음(null) */
export type PartnerState = "confirmed" | "new" | "withdrawn" | null;
/** 신청 → 설문으로 넘기는 값 */
export type SurveyFill = {
    name: string; insta: string; address: string;
    answers: { c_respondent?: string; c_contact?: string; c_phone_public?: string; c_programs?: string[] };
};
/** 설문에서 읽은 공간(설문 → 신청) */
export type SurveySpace = {
    name: string; insta?: string | null; address?: string | null; type?: string | null;
    respondent?: unknown; contact?: unknown; phonePublic?: unknown; programs?: unknown;
};
export type AgreementFill = Partial<Pick<AgreementInput,
    "applicant_type" | "fields" | "org_name" | "insta_handle" | "region" | "district" | "runs_space" | "space_address" | "contact_name" | "contact_private" | "contact_email" | "contact_public">>;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const isPhone = (v: string) => /^[0-9+()\-\s]+$/.test(v) && v.replace(/\D/g, "").length >= 7;
const isEmail = (v: string) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v);

/** «부산 수영구 광남로 102», «경상남도 김해시 가야로 219» → 지역·구군. 길 이름(«남해로»)에 속지 않게 낱말째 견준다 */
export function placeOf(address: string): { region: string; district: string } {
    const w = str(address).split(/[\s,()]+/);
    if (/^부산/.test(w[0] || "")) return { region: "부산", district: BUSAN_DISTRICTS.find(d => w.slice(1, 3).includes(d.name))?.name || "" };
    return { region: GN_CITIES.find(c => w.slice(0, 2).includes(c.label))?.value || "", district: "" };
}

// 설문 «여는 행사» ↔ 신청 «활동 분야». 재즈는 신청 쪽에 따로 없어 대중음악으로 넣는다
const PROGRAM_FIELD: [string, string][] = [
    ["연극", "연극"], ["뮤지컬", "뮤지컬"], ["마술·서커스", "서커스·마술"], ["클래식", "클래식·오페라"], ["밴드·대중음악", "대중음악"], ["재즈", "대중음악"], ["국악", "국악·전통연희"],
    ["전시", "전시"], ["영화 상영", "상영회"], ["강연·북토크", "강연·북토크"], ["워크숍·체험", "체험·워크숍"], ["마켓", "마켓"],
];

/** 신청 화면은 분야를 한 묶음(공연·전시·그 밖)만 보여 준다 — 안 보이는 값이 함께 보내지지 않게 한 묶음만 넘긴다 */
export function fieldsFromPrograms(programs: unknown, type?: string | null): string[] {
    const all = new Set((Array.isArray(programs) ? programs : []).map(p => PROGRAM_FIELD.find(([a]) => a === p)?.[1]).filter((v): v is string => !!v));
    const inGroup = (g: string) => (ACTIVITY_FIELDS.find(x => x.group === g)?.items || []).filter(v => all.has(v));
    const stage = inGroup("공연");
    if (all.has("전시") && (type === "gallery" || !stage.length)) return ["전시"];
    return stage.length ? stage : inGroup("그 밖");
}
export function programsFromFields(fields: string[]): string[] {
    const out = PROGRAM_FIELD.filter(([p, f]) => p !== "재즈" && f !== "전시" && fields.includes(f)).map(([p]) => p);
    const show = ["전시", ...(ACTIVITY_FIELDS.find(g => g.group === "전시")?.items || [])];
    return fields.some(f => show.includes(f)) ? [...out, "전시"] : out;
}

type FillRow = { [K in "org_name" | "insta_handle" | "space_address" | "contact_name" | "contact_private" | "contact_email" | "contact_public" | "official_url"]?: string | null } & { fields?: string[] | null };
/** 계정 칸이 비었으면(2026-12-18 전 신청) 공식 주소에서 읽는다 */
const instaOf = (a: FillRow) => normInsta(a.insta_handle || "") || (/instagram\.com\//i.test(a.official_url || "") ? normInsta(a.official_url || "") : null) || "";
/** 보낸 신청(양식 값 또는 DB 의 내 신청 줄) → 설문에 채울 값 */
export function surveyFillFrom(a: FillRow): SurveyFill {
    const pub = str(a.contact_public), programs = programsFromFields(a.fields || []);
    const respondent = str(a.contact_name).slice(0, 40), contact = (str(a.contact_private) || str(a.contact_email)).slice(0, 80);
    return {
        name: str(a.org_name).slice(0, 60), insta: instaOf(a), address: str(a.space_address).slice(0, 120),
        answers: {
            ...(respondent && { c_respondent: respondent }), ...(contact && { c_contact: contact }),
            ...(pub.length <= 20 && isPhone(pub) && { c_phone_public: pub }), ...(programs.length > 0 && { c_programs: programs }),
        },
    };
}

/** 설문 답 → 신청 칸. 설문에 답한 곳은 직접 운영하는 공간이다 */
export function agreementFillFrom(s: SurveySpace): AgreementFill {
    const contact = str(s.contact), address = str(s.address), place = placeOf(address), pub = str(s.phonePublic);
    const fields = fieldsFromPrograms(s.programs, s.type);
    const out: AgreementFill = {
        applicant_type: "org", runs_space: true, org_name: str(s.name), insta_handle: normInsta(s.insta || "") ? `@${normInsta(s.insta || "")}` : "",
        space_address: address, region: place.region, district: place.district, contact_name: str(s.respondent),
        contact_private: isPhone(contact) ? contact : "", contact_email: isEmail(contact) ? contact : "", contact_public: pub, fields,
    };
    return Object.fromEntries(Object.entries(out).filter(([, v]) => (Array.isArray(v) ? v.length > 0 : !!v))) as AgreementFill;
}

const LABEL: [keyof AgreementFill, string][] = [
    ["org_name", "이름"], ["fields", "활동 분야"], ["insta_handle", "인스타그램"], ["region", "활동하는 곳"], ["space_address", "공간 주소"],
    ["contact_name", "담당자 이름"], ["contact_private", "전화"], ["contact_email", "이메일"], ["contact_public", "공개 연락처"],
];
/** 신청 양식의 빈칸만 채운다. filled = 화면에 알릴 칸 이름 */
export function fillAgreement(form: AgreementInput, fill: AgreementFill): { form: AgreementInput; filled: string[] } {
    const next = { ...form } as Record<string, unknown>, empty = (v: unknown) => v === false || v === "" || v == null || (Array.isArray(v) && !v.length);
    const done = new Set<string>();
    for (const [k, v] of Object.entries(fill)) {
        // 구·군은 지역과 한 짝이다. 지역을 이미 고른 사람의 값에 설문의 구·군을 섞지 않는다
        if (k === "district" && !done.has("region")) continue;
        if (empty(next[k])) { next[k] = v; done.add(k); }
    }
    return { form: next as AgreementInput, filled: LABEL.filter(([k]) => done.has(k)).map(([, l]) => l) };
}

/** 내 신청 한 줄(설문 화면에서 읽는 칸) */
export type MyAgreement = FillRow & { id: string; org_name: string; status: string; runs_space: boolean | null; withdraw_requested_at: string | null };
export const MY_AGREEMENT_COLUMNS = "id, org_name, insta_handle, official_url, space_address, contact_name, contact_private, contact_email, contact_public, fields, status, runs_space, withdraw_requested_at";
export function partnerStateOf(m: Pick<MyAgreement, "status" | "withdraw_requested_at">): PartnerState {
    if (m.status === "withdrawn" || (m.withdraw_requested_at && m.status !== "rejected")) return "withdrawn";
    return m.status === "confirmed" || m.status === "new" ? m.status : null;
}
/** 내 신청 가운데 이 공간의 것(맺음 > 확인 중 > 철회) */
export function myAgreementFor(mine: MyAgreement[], space: { name?: string | null; insta?: string | null }): MyAgreement | null {
    const same = mine.filter(m => partnerStateOf(m) && sameSpace(space, { name: m.org_name, insta: instaOf(m) }));
    return ["confirmed", "new", "withdrawn"].map(s => same.find(m => partnerStateOf(m) === s)).find(Boolean) || null;
}
/** 설문에 채울 신청 고르기. 공간별 링크면 그 공간의 신청만, 공용 링크면 방금 눌러 온 신청이나 하나뿐인 «직접 운영하는 공간» 신청 */
export function pickForSurvey(mine: MyAgreement[], space: { name?: string | null; insta?: string | null } | null, cameFrom: string | null): MyAgreement | null {
    const live = mine.filter(m => partnerStateOf(m) === "confirmed" || partnerStateOf(m) === "new");
    if (space) return myAgreementFor(live, space);
    const own = live.filter(m => m.runs_space);
    return live.find(m => m.id === cameFrom) || (own.length === 1 ? own[0] : null);
}

/** 같은 공간인가: 인스타 계정이 같거나 이름(띄어쓰기·법인 표시 빼고)이 같다 */
export function sameSpace(a: { name?: string | null; insta?: string | null }, b: { name?: string | null; insta?: string | null }): boolean {
    const ia = normInsta(a.insta || ""), ib = normInsta(b.insta || "");
    if (ia && ib) return ia === ib;
    const na = orgNormName(a.name || "");
    return !!na && na === orgNormName(b.name || "");
}

/** 이미 적은 이름·계정·주소가 채울 값과 다르면 다른 공간이다 — 그때는 하나도 채우지 않는다(칸마다 섞이지 않게) */
export function fitsFill(typed: { name?: string; insta?: string; address?: string }, fill: { name?: string; insta?: string; address?: string }): boolean {
    const n = str(typed.name), i = str(typed.insta), a = str(typed.address), flat = (v: unknown) => str(v).replace(/\s+/g, "");
    return (!n || orgNormName(n) === orgNormName(fill.name || "")) && (!i || !fill.insta || normInsta(i) === normInsta(fill.insta)) && (!a || !fill.address || flat(a) === flat(fill.address));
}

function put(key: string, v: unknown) { try { sessionStorage.setItem(key, JSON.stringify(v)); } catch { /* 못 넣으면 다시 적는다 */ } }
function take<T>(key: string): T | null { try { const s = sessionStorage.getItem(key); return s ? (JSON.parse(s) as T) : null; } catch { return null; } }
function drop(key: string) { try { sessionStorage.removeItem(key); } catch { /* 무시 */ } }

export const surveyHandoff = { put: (id: string) => put(TO_SURVEY, id), read: () => take<string>(TO_SURVEY), clear: () => drop(TO_SURVEY) };
export const agreementHandoff = { put: (v: AgreementFill) => put(TO_AGREEMENT, v), read: () => take<AgreementFill>(TO_AGREEMENT), clear: () => drop(TO_AGREEMENT) };
