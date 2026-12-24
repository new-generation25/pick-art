// 공간 페이지(/venues/<id>)에 싣는 «공간이 직접 알려 준 정보» (2026-12-23, 요청서 «공간페이지_제작요청» 1·7절, 시안 docs/partner/venue_page_mock.html).
// 공간 안내 설문(venue_surveys)·초대(venue_survey_invites)의 줄을 받아 공개해도 되는 칸만 골라 낸다. 순수 함수만 둔다(노드 시험이 이 파일만 바로 읽는다).
// 서버에서 읽는 쪽은 lib/venueProfileServer.ts. 비공개 담당자 연락처(contact_private·c_contact)는 읽지도 넘기지도 않는다.
//
// 싣는 규칙
//  - 문항 publish 가 "public" 인 것만. 소개 글·한마디(절 intro·story 와 2부의 글 문항)는 answers.c_publish_consent === true 일 때만
//  - 사진은 photo_consent 가 참일 때만. 순서: 대표(2번째 칸, «안») → 나머지 → 입구(1번째 칸). 입구 사진은 «찾아올 때»에도 둔다
//  - 미리 찾은 값(prefill)은 공간이 «맞아요»로 확인했거나(confirmed) 고쳐 적은 값(corrected + value)만. 고친 값이 앞선다
//    · 공간이 문항에 직접 답했으면 답이 앞선다. «모르겠어요»(unknown) 줄은 싣지 않는다. «공연마다 달라요»(varies)는 «행사마다 달라요» 줄로
//    · 미리 찾은 값에 확인 필요 메모(note)·부분 값(partial)이 있으면 싣지 않는다. 미리 찾은 글에 전화번호·이메일이 있으면 싣지 않는다
//      (전화는 공간이 공개하겠다고 적은 c_phone_public 만 싣는다 — 요청서 3절)
//  - «처음 오시는 분께» 문장은 문장 표(content/venue_page_sentences.json)로만 만든다. 답을 모르는 칸은 문장을 만들지 않는다
//  - 시험 응답(초대 source=test, 이름 «ㅇ»), 회수한 초대, 페이지를 원하지 않는 공간(no_page_note)은 싣지 않는다
import type { Answers, Confirm, Item, PrefillField, SurveyDef, TypeId } from "./venueSurveyV2";

export type SentenceTable = {
    note: { 기본정보로: string[] };
    steps: { title: string; items: string[] }[];
    sentences: Record<string, string | Record<string, string | null>>;
    vary_names: Record<string, string>;
};
export type InviteRow = {
    token: string; handle: string | null; source: string | null; target_name: string | null;
    prefill: Record<string, unknown> | null; no_page_note: string | null; revoked: boolean | null;
};
export type SurveyRow = {
    invite_token: string | null; venue_id: string | null; type: string | null; answers: Answers | null; confirm: Confirm | null;
    photos: string[] | null; photo_consent: boolean | null; self_name: string | null; self_insta: string | null;
    part1_at: string | null; part2_at: string | null;
    /** 사진 {cover, entrance, order} — photos 의 0부터 센 자리(2026-12-23). 없으면 첫 사진이 대표, 입구 표시 없음 */
    photo_meta?: { cover?: number | null; entrance?: number | null; order?: number[] | null } | null;
    /** 설문 밖에서 받은 내용. public 이 참인 항목만 싣는다(12/23 운영자가 확정한 DM: 모퉁이극장 «기타» 6건) */
    extra?: { label?: string; value?: string; public?: boolean }[] | null;
};
export type PublicFact = { label: string; value: string; href?: string; external?: boolean; note?: string };
export type PublicStep = { title: string; lines: string[]; entrance: boolean };
export type PublicSay = { title: string; text: string };
export type VenueProfile = {
    kind: string | null;
    oneline: string | null;
    intro: string | null;
    facts: PublicFact[];
    steps: PublicStep[];
    vary: string | null;
    /** vary 문장에 든 이름들. 공간이 그 칸을 직접 적으면 문장에서 뺀다 */
    varyNames?: string[];
    say: PublicSay[];
    /** 공개 사본 이름(venue-photos 버킷, 무작위 이름 — 설문 링크 토큰이 든 원본 경로는 오지 않는다). 주소는 venuePhotoUrl */
    photoPaths: string[];
    /** photoPaths 중 입구 사진의 자리(없으면 null) */
    entrance: number | null;
    /** 공간이 답한 날(한국 날짜, 2026.12.23) */
    at: string;
    /** 공간이 비운 기본 정보 칸의 이름(specs/036). 공간 페이지가 장소 표의 값(휴관일)을 대신 채우지 않게 한다 */
    hidden?: string[];
    /** 공간이 알려 준 것이 하나도 없고 운영자가 고친 것만 있다 — «직접 알려 준 정보»라고 적지 않는다 */
    byPica?: boolean;
    /** 공간이 알려 준 것에 운영자가 고친 칸이 섞여 있다 */
    partPica?: boolean;
    /** 소개를 운영자가 고쳤다 */
    introByPica?: boolean;
    /** 공간이 적은 주소와 피카 좌표의 주소가 다르면 길찾기를 숨긴다(서버가 venues.address 와 견줘 채운다) */
    hideRoute?: boolean;
};

const TYPES: TypeId[] = ["theater", "rental_hall", "live_club", "music_bar", "salon_classical", "gallery", "special"];
const KIND: Record<TypeId, string> = {
    theater: "소극장", rental_hall: "공연장", live_club: "라이브클럽", music_bar: "음악 바", salon_classical: "살롱·하우스콘서트", gallery: "갤러리", special: "문화공간",
};
const VARY_OPT = /^(공연|행사|전시)마다 다(름|르|를)/;

const empty = (v: unknown) => v === undefined || v === null || v === false || (typeof v === "string" && !v.trim()) || (Array.isArray(v) && !v.length);
/** 전화번호(051-711-8215, 010-3285-3207, 01032853207, 1588-1234 모양)나 이메일이 들어 있는 글 */
export function hasContact(s: string): boolean {
    return /[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(s) || /\b0\d{1,2}[\s\-.)]?\d{3,4}[\s\-.]?\d{4}\b/.test(s) || /\b1[5-9]\d{2}-\d{4}\b/.test(s);
}
/** 시험 응답: source 가 test 이거나 이름이 «ㅇ» (lib/venueSurveyReport 와 같은 규칙 — 시험이 이 파일만 읽도록 따로 둔다) */
export function isTest(source: string | null | undefined, name: string | null | undefined): boolean {
    return source === "test" || (name || "").trim() === "ㅇ";
}
/** 마지막 글자 받침 여부로 은/는 */
export function topic(word: string): string {
    const c = word.trim().charCodeAt(word.trim().length - 1);
    if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? "은" : "는";
    return "은(는)";
}
/** ISO 시각 → 한국 날짜 2026.12.23 */
export function kstDate(iso: string): string {
    return new Date(new Date(iso).getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10).replace(/-/g, ".");
}

/** 그 장소에 이어진 설문 중 실을 응답 하나: 시험·회수·답 없는 것을 빼고 가장 최근(1부 낸 시각) 것. 페이지를 원하지 않는 공간이면 null */
export function pickSurvey(invites: InviteRow[], surveys: SurveyRow[]): { survey: SurveyRow; invite: InviteRow | null } | null {
    const byTok = new Map(invites.map(i => [i.token, i]));
    if (invites.some(i => i.no_page_note && !isTest(i.source, i.target_name))) return null;
    const ok = surveys.flatMap(s => {
        if (!s.part1_at) return [];
        const iv = s.invite_token ? byTok.get(s.invite_token) ?? null : null;
        if (iv?.revoked) return [];
        if (isTest(iv?.source, iv?.target_name || s.self_name)) return [];
        return [{ survey: s, invite: iv }];
    });
    ok.sort((a, b) => String(b.survey.part1_at).localeCompare(String(a.survey.part1_at)));
    return ok[0] ?? null;
}

function sectionsOf(def: SurveyDef, t: TypeId | null) {
    return def.sections.filter(s => !t || s.applies.includes(t));
}

/** 공개해도 되는 답만 남긴다: 이 유형의 publish public 문항, 글 문항 중 소개·한마디는 c_publish_consent 가 참일 때만 */
export function publicAnswers(def: SurveyDef, type: TypeId | null, a: Answers): Answers {
    const consent = a.c_publish_consent === true;
    const out: Answers = {};
    for (const s of sectionsOf(def, type)) {
        for (const it of s.items) {
            if (it.publish !== "public" || it.kind === "photo" || empty(a[it.id])) continue;
            const story = it.kind === "text" && (s.id === "intro" || s.id === "story" || s.part === 2);
            if (story && !consent) continue;
            out[it.id] = a[it.id];
        }
    }
    return out;
}

/** 실을 수 있는 «피카가 찾은 값» 줄: 고친 값(corrected + value) 또는 맞다고 확인한 값(confirmed, 확인 필요 메모·부분 값·연락처 없음) */
export function rowTexts(def: SurveyDef, type: TypeId | null, prefill: Record<string, unknown> | null, confirm: Confirm | null): {
    text: Map<string, string>; unknown: Set<string>; varies: Set<string>;
} {
    const text = new Map<string, string>(), unknown = new Set<string>(), varies = new Set<string>();
    const ids = new Set(sectionsOf(def, type).flatMap(s => s.items.map(i => i.id)));
    for (const p of def.prefill_fields) {
        const c = confirm?.[p.key];
        if (!c || typeof c !== "object") continue;
        const items = p.items.filter(id => ids.has(id));
        if (p.items.length && !items.length) continue;
        // 운영 주체·문 연 해는 지역 통계용(stat) 문항에 걸린 줄이라 싣지 않는다
        if (items.length && items.every(id => def.sections.some(s => s.items.some(i => i.id === id && i.publish !== "public")))) continue;
        if (c.status === "unknown") { unknown.add(p.key); continue; }
        if (c.status === "varies") { varies.add(p.key); continue; }
        if (c.status === "corrected") {
            const v = String(c.value || "").trim();
            if (v && !hasContact(v)) text.set(p.key, v);
            continue;
        }
        if (c.status === "confirmed") {
            const f = prefill?.[p.key] as (PrefillField & { note?: string; partial?: boolean }) | undefined;
            const v = typeof f?.value === "string" ? f.value.trim() : "";
            if (!v || f?.note || f?.partial || hasContact(v) || RESEARCH_NOTE.test(v)) continue;
            text.set(p.key, v);
        }
    }
    return { text, unknown, varies };
}

// 미리 찾을 때 조사한 사람이 값에 붙인 말(«상시 운영시간은 못 찾음» 등) — 공간이 «맞아요»를 눌렀어도 그대로 싣지 않는다
const RESEARCH_NOTE = /못 ?찾|확인 ?(필요|못)|추정/;

const FACT_ROWS: { key: string; label: string }[] = [
    { key: "address", label: "주소" }, { key: "hours", label: "운영 시간" }, { key: "closed_days", label: "쉬는 날" }, { key: "fee", label: "관람료" },
    { key: "booking", label: "예약·예매" }, { key: "booking_url", label: "예약 안내" }, { key: "payment", label: "결제" }, { key: "discounts", label: "할인" },
    { key: "seats_or_capacity", label: "객석·수용 인원" }, { key: "what", label: "하는 일" }, { key: "regular_program", label: "정기 프로그램" },
    { key: "sets", label: "셋 수·시작 시각" }, { key: "jam_session", label: "잼 세션" },
];
// 문항 답 → 기본 정보 칸. 순서가 화면 순서다(같은 label 은 앞의 것 하나만)
const FACT_ITEMS: { id: string; label: string; row?: string; unit?: string; fmt?: (v: unknown) => string | null }[] = [
    { id: "g_hours", label: "운영 시간", row: "hours" }, { id: "x_hours", label: "운영 시간", row: "hours" }, { id: "b_hours", label: "영업 시간", row: "hours" },
    { id: "g_closed", label: "쉬는 날", row: "closed_days", fmt: v => days(v) },
    { id: "c_booking", label: "예약·예매", row: "booking" }, { id: "c_booking_url", label: "예약 안내", row: "booking_url" },
    { id: "c_payment", label: "결제", row: "payment" }, { id: "l_entry", label: "입장료 내는 법" }, { id: "t_discount", label: "할인", row: "discounts" },
    { id: "m_drink_price", label: "1드링크", unit: "원" }, { id: "b_cover_price", label: "음악 감상료", unit: "원" },
    { id: "t_seats", label: "객석", unit: "석", row: "seats_or_capacity" }, { id: "h_seats", label: "객석", unit: "석", row: "seats_or_capacity" },
    { id: "m_capacity", label: "수용 인원", unit: "명", row: "seats_or_capacity" }, { id: "x_capacity", label: "수용 인원", unit: "명", row: "seats_or_capacity" },
    { id: "c_programs", label: "여는 행사" }, { id: "x_what", label: "하는 일", row: "what" }, { id: "x_do", label: "처음 와서 할 수 있는 것" },
    { id: "m_genre", label: "음악" }, { id: "t_genre", label: "주로 올리는 공연" }, { id: "mb_regulars", label: "자주 연주하는 팀·장르" },
    { id: "l_bands", label: "한 밤 공연" }, { id: "b_sets", label: "셋 수·시작 시각", row: "sets" }, { id: "b_jam", label: "잼 세션", row: "jam_session" },
    { id: "x_regular", label: "정기 프로그램", row: "regular_program" }, { id: "g_artist_day", label: "작가가 나와 있는 날" },
    { id: "k_kids", label: "아이 입장" }, { id: "g_kids_note", label: "아이와 올 때" },
    { id: "t_access", label: "해 본 관람 지원", fmt: v => list(v, ["해 본 적 없음"]) },
    { id: "rh_rental_public", label: "대관", fmt: v => ({ "누리집·인스타에 공개": "누리집·인스타그램에 안내", "문의하면 알려 줌": "문의하면 알려 줘요" } as Record<string, string>)[String(v)] ?? null },
];
const DAY = ["월", "화", "수", "목", "금", "토", "일"];
function days(v: unknown): string | null {
    const a = ([] as unknown[]).concat(v).map(String);
    const d = DAY.filter(x => a.includes(x)).map(x => `${x}요일`);
    if (a.includes("공휴일")) d.push("공휴일");
    if (d.length) return d.join(", ") + (a.some(x => VARY_OPT.test(x)) ? " (전시마다 달라요)" : "");
    return a.some(x => VARY_OPT.test(x)) ? "전시마다 달라요" : null;
}
/** 여러 개 고르는 답: «현장 결제 없음»은 다른 값이 있으면 빼고, «공연마다 다름»은 괄호로 뒤에 */
function list(v: unknown, drop: string[] = []): string | null {
    const a = ([] as unknown[]).concat(v).map(String).filter(x => !drop.includes(x));
    const vary = a.find(x => VARY_OPT.test(x));
    let rest = a.filter(x => !VARY_OPT.test(x));
    if (rest.length > 1) rest = rest.filter(x => x !== "현장 결제 없음");
    if (!rest.length) return vary ? vary.replace(/다름$/, "달라요") : null;
    return rest.join(", ") + (vary ? ` (${vary})` : "");
}
// 기본 정보 칸 순서(전화·인스타그램은 맨 뒤에 붙인다)
const FACT_ORDER = ["주소", "운영 시간", "영업 시간", "쉬는 날", "관람료", "입장료 내는 법", "1드링크", "음악 감상료", "예약·예매", "예약 안내", "결제", "할인",
    "객석", "수용 인원", "객석·수용 인원", "여는 행사", "하는 일", "음악", "주로 올리는 공연", "자주 연주하는 팀·장르", "처음 와서 할 수 있는 것", "정기 프로그램",
    "셋 수·시작 시각", "잼 세션", "한 밤 공연", "작가가 나와 있는 날", "아이 입장", "아이와 올 때", "해 본 관람 지원", "대관"];
const rank = (l: string) => { const i = FACT_ORDER.indexOf(l); return i < 0 ? FACT_ORDER.length : i; };
const isUrl = (s: string) => /^https?:\/\/\S+$/i.test(s);
/** 링크 글자는 누리집 이름만(www. 빼고) */
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };
const insta = (h: string) => h.trim().replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/\/.*$/, "");

/** 기본 정보 칸 */
export function buildFacts(def: SurveyDef, pub: Answers, rows: Map<string, string>, handle: string | null): PublicFact[] {
    const out: PublicFact[] = [];
    const used = new Set<string>(), labels = new Set<string>();
    const push = (f: PublicFact) => { if (!labels.has(f.label)) { labels.add(f.label); out.push(f); } };
    const rowFact = (key: string) => {
        const r = FACT_ROWS.find(x => x.key === key), v = rows.get(key);
        if (!r || !v || used.has(key)) return;
        used.add(key);
        push(isUrl(v) ? { label: r.label, value: host(v), href: v, external: true } : { label: r.label, value: v });
    };
    rowFact("address");
    for (const f of FACT_ITEMS) {
        const v = pub[f.id];
        if (empty(v)) continue;
        const it = def.sections.flatMap(s => s.items).find(i => i.id === f.id) as Item | undefined;
        if (f.row) used.add(f.row);
        let s: string | null;
        if (f.fmt) s = f.fmt(v);
        // «공연마다 다름» 하나만 고른 칸은 싣지 않는다(무엇이 다른지 말해 주지 않는다). 예매처 보기의 예시 이름(NOL 티켓·예스24)은 그 공간 것이 아닐 수 있어 뺀다
        else if (Array.isArray(v)) s = v.every(x => VARY_OPT.test(String(x))) ? null : list(f.id === "c_booking" ? v.map(x => String(x).replace(/\(.*\)$/, "")) : v);
        else if (typeof v === "number") s = `${v.toLocaleString("ko-KR")}${f.unit || ""}`;
        else s = String(v).trim();
        if (!s) continue;
        if (it?.kind === "url" && isUrl(s)) push({ label: f.label, value: host(s), href: s, external: true });
        else push({ label: f.label, value: s });
    }
    // 문항 답이 없는 칸은 공간이 확인한 «피카가 찾은 값»으로
    for (const r of FACT_ROWS) rowFact(r.key);
    out.sort((a, b) => rank(a.label) - rank(b.label));
    const phone = typeof pub.c_phone_public === "string" ? pub.c_phone_public.trim() : "";
    if (phone && /^[0-9+()\-\s]+$/.test(phone) && phone.replace(/\D/g, "").length >= 7) push({ label: "전화", value: phone, href: `tel:${phone.replace(/[^\d+]/g, "")}` });
    const h = handle ? insta(handle) : "";
    if (/^[A-Za-z0-9._]{1,30}$/.test(h)) push({ label: "인스타그램", value: `@${h}`, href: `https://www.instagram.com/${h}/`, external: true });
    return out;
}

const varyLine = (v: string[]) => (v.length ? `${v.join(", ")}${topic(v[v.length - 1])} 행사마다 달라요. 보러 갈 행사의 안내를 확인해 주세요.` : null);
/** «처음 오시는 분께»: 문장 표 순서대로. 값이 «~»인 문항은 이름만 모아 vary 한 줄로 */
export function buildSteps(def: SurveyDef, table: SentenceTable, type: TypeId | null, pub: Answers, rows: ReturnType<typeof rowTexts>): { steps: PublicStep[]; vary: string | null; varyNames: string[] } {
    const vary: string[] = [];
    const addVary = (id: string) => { const n = table.vary_names[id]; if (n && !vary.includes(n)) vary.push(n); };
    // 문항 → 그 문항을 맡은 «찾은 값» 줄(이 유형에서)
    const ids = new Set(sectionsOf(def, type).flatMap(s => s.items.map(i => i.id)));
    const rowOf = new Map<string, string>();
    for (const p of def.prefill_fields) for (const id of p.items) if (ids.has(id) && !rowOf.has(id)) rowOf.set(id, p.key);
    const factRow = new Set(FACT_ROWS.map(r => r.key));
    const usedRow = new Set<string>();
    const entranceText = String(pub.c_entrance || (rowOf.get("c_entrance") && rows.text.get("entrance")) || "");

    const sentence = (id: string): string[] => {
        const v = pub[id];
        const rk = rowOf.get(id);
        if (empty(v)) {
            if (rk && rows.varies.has(rk)) addVary(id);
            if (rk && !factRow.has(rk) && !usedRow.has(rk) && rows.text.has(rk)) {
                usedRow.add(rk);
                // 글칸(가는 길·입구)은 공간·출처가 쓴 글 그대로, 고르는 문항 자리의 값은 무엇에 대한 값인지 앞에 붙인다(«화장실: 있음, 남녀 구분»)
                const t = rows.text.get(rk) as string;
                return [id === "c_transit" || id === "c_entrance" ? t : `${def.prefill_fields.find(p => p.key === rk)?.label}: ${t}`];
            }
            return [];
        }
        if (rk) usedRow.add(rk);
        if (id === "c_transit" || id === "c_entrance") return [String(v).trim()];
        if (id === "c_food") return food(([] as unknown[]).concat(v).map(String));
        const s = table.sentences[id];
        if (s === undefined) return [];
        if (typeof s === "string") return typeof v === "string" && v.trim() ? [s.replace("{}", v.trim())] : [];
        const out = s[String(v)];
        if (out === "~") { addVary(id); return []; }
        return out ? [out] : [];
    };

    const steps: PublicStep[] = [];
    for (const st of table.steps) {
        const lines: string[] = [];
        for (const id of st.items) {
            if (id === "c_floor" && entranceText) continue;
            if (id === "c_elevator" && pub.c_elevator === "없음(계단만)" && entranceText.includes("계단")) continue;
            for (const l of sentence(id)) {
                // «1층에 있어요»·«지하에 있어요»는 같은 묶음에 이미 층이 적혀 있으면 빼고(입구 글 «1층»과 겹침), 같은 줄은 한 번만
                const fl = /^(1층|지하|2층 이상)에 있어요/.exec(l)?.[1];
                if (fl && lines.some(x => x.includes(fl === "2층 이상" ? "층" : fl))) continue;
                if (!lines.includes(l)) lines.push(l);
            }
        }
        // 문항 없는 줄(입장 순서)은 «들어갈 때» 끝에
        if (st.title === "들어갈 때" && rows.text.has("entry_order")) lines.push(rows.text.get("entry_order") as string);
        steps.push({ title: st.title, lines, entrance: false });
    }
    return { steps: steps.filter(s => s.lines.length), vary: varyLine(vary), varyNames: vary };
}

/** 음료·음식(여러 개 고름) → 문장 표 note.c_food 규칙 */
export function food(a: string[]): string[] {
    const buy = a.includes("안에서 사서 마실 수 있음"), cup = a.includes("뚜껑 있는 음료는 들고 들어와도 됨");
    const noFood = a.includes("음식은 들고 들어올 수 없음"), none = a.includes("음료·음식 모두 들고 들어올 수 없음");
    if (buy && none) return ["음료는 안에서 사서 마실 수 있고, 밖에서 산 것은 들고 들어갈 수 없어요."];
    const out: string[] = [];
    if (buy) out.push("음료를 안에서 사서 마실 수 있어요.");
    if (cup) out.push(`뚜껑 있는 음료는 들고 들어가도 돼요.${noFood ? " 음식은 안 돼요." : ""}`);
    else if (none) out.push("음료와 음식은 들고 들어갈 수 없어요.");
    return out;
}

const SAY: { ids: string[]; title: string }[] = [
    { ids: ["s_first_q"], title: "처음 온 분이 가장 많이 묻는 말" },
    { ids: ["th_worry_answer", "rh_worry_answer", "lc_worry_answer", "mb_worry_answer", "sc_worry_answer", "ga_worry_answer", "sp_worry_answer"], title: "처음이라 망설여진다면" },
    { ids: ["lc_first_day", "mb_first_time", "ga_first_time"], title: "처음 오기 좋은 날" },
    { ids: ["th_first_work"], title: "처음 보기 좋은 작품" },
    { ids: ["sc_first"], title: "처음 오기 좋은 연주회" },
    { ids: ["sp_first"], title: "처음 해 보기 좋은 프로그램" },
    { ids: ["sp_only"], title: "여기서만 할 수 있는 것" },
    { ids: ["sc_after_scene"], title: "연주가 끝나면" },
    { ids: ["s_tip"], title: "꼭 알려 주고 싶은 것" },
    { ids: ["s_story"], title: "이 공간을 연 이유" },
];

/** 사진 순서(2026-12-23 공간 설문 세션이 사진을 보고 고른 값, 나중에 고치기 화면에서 공간이 고른다).
 *  photo_meta.order 가 있으면 그 순서(없는 자리는 버림), 없으면 대표(cover, 기본 0)를 맨 앞에. 입구는 photo_meta.entrance 가 있을 때만 */
export function orderPhotos(survey: Pick<SurveyRow, "photos" | "photo_consent" | "photo_meta">): { photoPaths: string[]; entrance: number | null } {
    if (survey.photo_consent !== true) return { photoPaths: [], entrance: null };
    const all = (survey.photos || []).map(p => (typeof p === "string" && p && !p.includes("..") ? p : ""));
    const ok = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < all.length && !!all[i as number];
    const m = survey.photo_meta || {};
    let idx: number[] = Array.isArray(m.order) ? [...new Set(m.order.filter(ok))] : [];
    if (!idx.length) {
        const cover = ok(m.cover) ? m.cover : 0;
        idx = [cover, ...all.map((_, i) => i).filter(i => i !== cover)].filter(ok);
    }
    idx = idx.slice(0, 10);
    const ent = ok(m.entrance) ? idx.indexOf(m.entrance) : -1;
    return { photoPaths: idx.map(i => all[i]), entrance: ent >= 0 ? ent : null };
}

/** 다듬은 표시값(venue_page_text.data, 2026-12-23) — 공간 설문 세션이 동의한 답과 공식 안내로 다듬은 값. 운영자가 본 시안과 같다 */
export type DisplayText = {
    kind?: string; oneline?: string; intro?: string;
    facts?: { label?: string; value?: string; note?: string }[];
    steps?: { title?: string; lines?: string[] }[];
    varies?: string[]; words?: { title?: string; text?: string }[];
};

/** 표시값의 기본 정보 한 칸 → 누를 수 있는 칸(전화 tel:, 인스타그램·누리집 새 창). 이메일·휴대전화가 든 값은 싣지 않는다 */
export function displayFact(f: { label?: string; value?: string; note?: string }): PublicFact | null {
    const label = String(f?.label || "").trim(), value = String(f?.value || "").trim();
    if (!label || !value) return null;
    const note = String(f?.note || "").trim() || undefined;
    if (/[\w.+-]+@[\w-]+\.[a-z]{2,}/i.test(value) || /\b01[016789][\s\-.]?\d{3,4}[\s\-.]?\d{4}\b/.test(value)) return null;
    if (label === "전화" && /^[0-9+()\-\s]+$/.test(value)) return { label, value, note, href: `tel:${value.replace(/[^\d+]/g, "")}` };
    if (label === "인스타그램") { const h = value.replace(/^@/, ""); if (/^[A-Za-z0-9._]{1,30}$/.test(h)) return { label, value: `@${h}`, note, href: `https://www.instagram.com/${h}/`, external: true }; }
    if (/^https?:\/\/\S+$/i.test(value)) return { label, value: value.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), note, href: value, external: true };
    if (label === "누리집" && /^[a-z0-9.-]+\.[a-z]{2,}(\/\S*)?$/i.test(value)) return { label, value, note, href: `https://${value}`, external: true };
    return { label, value, note };
}

/** 설문 한 응답 → 공간 페이지에 싣는 내용. 실을 것이 하나도 없으면 null.
 *  display(다듬은 표시값)가 있으면 글(한 줄 소개·소개·기본 정보·처음 오시는 분께·전하는 말)은 그것을 싣고, 없으면 미리 찾은 글 값은 싣지 않는다(12/23) */
export function buildVenueProfile(def: SurveyDef, table: SentenceTable, invite: InviteRow | null, survey: SurveyRow, display?: DisplayText | null, displayAt?: string | null): VenueProfile | null {
    const type = (TYPES as string[]).includes(String(survey.type)) ? (survey.type as TypeId) : null;
    const pub = publicAnswers(def, type, survey.answers || {});
    // 다듬은 표시값이 없으면 미리 찾은(조사한) 글 값은 싣지 않는다 — 조사 메모 모양이 그대로 나왔다(12/23 대조). 공간이 고친 값은 싣는다
    const rows = rowTexts(def, type, display ? invite?.prefill || null : null, survey.confirm || null);
    const facts = buildFacts(def, pub, rows.text, invite?.handle || survey.self_insta || null);
    const { steps, vary, varyNames } = buildSteps(def, table, type, pub, rows);
    const say: PublicSay[] = [];
    for (const g of SAY) for (const id of g.ids) if (typeof pub[id] === "string") { say.push({ title: g.title, text: String(pub[id]).trim() }); break; }
    const { photoPaths, entrance } = orderPhotos(survey);
    // 설문 밖에서 받은 내용 중 공개 표시(public)가 있는 것만 기본 정보 끝에 붙인다
    for (const x of survey.extra || []) {
        const label = String(x?.label || "").trim(), value = String(x?.value || "").trim();
        if (x?.public === true && label && value && !hasContact(value)) facts.push({ label, value });
    }
    if (entrance !== null) { const s = steps.find(x => x.title === "찾아올 때"); if (s) s.entrance = true; else steps.unshift({ title: "찾아올 때", lines: [], entrance: true }); }
    if (display) {
        // 다듬은 표시값을 앞에(기타 줄은 표시값에 이미 들어 있어 겹쳐 싣지 않는다). 사진·입구는 설문에서
        const dFacts = (display.facts || []).map(displayFact).filter((f): f is PublicFact => !!f);
        const dSteps: PublicStep[] = (display.steps || []).map(st => ({ title: String(st?.title || "").trim(), lines: (st?.lines || []).map(l => String(l).trim()).filter(Boolean), entrance: false })).filter(st => st.title && st.lines.length);
        if (entrance !== null) { const st = dSteps.find(x => x.title === "찾아올 때"); if (st) st.entrance = true; else dSteps.unshift({ title: "찾아올 때", lines: [], entrance: true }); }
        const v = (display.varies || []).map(x => String(x).trim()).filter(Boolean);
        const dSay = (display.words || []).map(w => ({ title: String(w?.title || "").trim(), text: String(w?.text || "").trim() })).filter(w => w.title && w.text);
        // 기준 날짜는 실제로 보이는 글이 바뀐 때(specs/036 FR-07). 설문을 다시 내도 다듬은 글은 그대로인데 날짜만 새로워지던 것을 고친다
        const at0 = displayAt || ([survey.part2_at, survey.part1_at].filter(Boolean).sort().pop() as string);
        return {
            kind: String(display.kind || "").trim() || (type ? KIND[type] : null), oneline: String(display.oneline || "").trim() || null, intro: String(display.intro || "").trim() || null,
            facts: dFacts.length ? dFacts : facts, steps: dSteps, vary: varyLine(v), varyNames: v,
            say: dSay, photoPaths, entrance, at: kstDate(at0),
        };
    }
    const oneline = typeof pub.s_oneline === "string" ? pub.s_oneline.trim() : null;
    const intro = typeof pub.c_intro === "string" ? pub.c_intro.trim() : null;
    // 주소·인스타그램만 있는 응답은 «공간이 알려 준 정보»라 하기 어렵다 — 문장·소개·사진·다른 칸이 하나라도 있어야 싣는다
    const substantive = steps.some(s => s.lines.length) || !!intro || !!oneline || say.length > 0 || photoPaths.length > 0 || facts.some(f => f.label !== "주소" && f.label !== "인스타그램");
    if (!substantive) return null;
    const at = [survey.part2_at, survey.part1_at].filter(Boolean).sort().pop() as string;
    return { kind: type ? KIND[type] : null, oneline, intro, facts, steps, vary, varyNames, say, photoPaths, entrance, at: kstDate(at) };
}

// ───────────── 공간이 로그인해 고친 값 (specs/036) ─────────────
/** 고친 칸 {칸: {v: 값, at: 고친 때}}. v 가 null 이면 숨김. by 가 pica 면 운영자가 고친 칸. DB 함수 public_space_edits 가 돌려준다 */
export type SpaceEdits = Record<string, { v: unknown; at: string; by?: string }>;
/** 칸을 직접 적으면 «행사마다 달라요»에서 뺄 이름 */
const EDIT_VARY: Record<string, string[]> = { fee: ["관람료", "감상료"], booking: ["자리 예약", "예약", "예매", "예약·예매"] };
/** 페이지에 보일 내용이 하나라도 있는가(칸을 모두 비운 공간은 없다) */
export const hasContent = (p: VenueProfile | null | undefined): p is VenueProfile => !!p && !!(p.oneline || p.intro || p.facts.length || p.steps.length || p.vary || p.say.length || p.photoPaths.length);
/** 기본 정보 칸 → 페이지에 쓰인 이름들. 앞의 것이 새로 넣을 때의 이름 */
export const EDIT_FACTS: Record<string, string[]> = {
    address: ["주소"], hours: ["운영 시간", "영업 시간"], closed: ["쉬는 날"], fee: ["관람료"], booking: ["예약·예매", "예매", "예약"], phone: ["전화"], homepage: ["누리집"], insta: ["인스타그램"],
};
/** 처음 오시는 분께 네 묶음 */
export const EDIT_STEPS: Record<string, string> = { come: "찾아올 때", enter: "들어갈 때", inside: "안에서", after: "끝나고" };
const EDIT_RANK = [...FACT_ORDER.flatMap(l => (l === "예약·예매" ? [l, "예매", "예약"] : [l])), "누리집", "전화", "인스타그램"];
const editRank = (l: string) => { const i = EDIT_RANK.indexOf(l); return i < 0 ? EDIT_RANK.indexOf("누리집") - 0.5 : i; };

/** 고친 값 하나 → 기본 정보 한 줄. 첫 줄이 값, 나머지 줄이 덧붙임. 휴대전화는 공간이 공개 전화 칸에 직접 적은 때만 실린다(DB 가 다른 칸에서는 받지 않는다) */
function editFact(key: string, label: string, v: string, old?: PublicFact): PublicFact {
    if (key === "phone") return { label, value: v, note: old?.note, href: `tel:${v.replace(/[^\d+]/g, "")}` };
    if (key === "insta") return { label, value: `@${v}`, note: old?.note, href: `https://www.instagram.com/${v}/`, external: true };
    if (key === "homepage") return isUrl(v) ? { label, value: v.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""), note: old?.note, href: v, external: true } : { label, value: v, note: old?.note };
    const [first, ...rest] = v.split("\n");
    const note = rest.join("\n").trim() || undefined;
    return isUrl(first) ? { label, value: host(first), note, href: first, external: true } : { label, value: first, note };
}

/** 공간이 고친 값을 칸마다 얹는다. 고치지 않은 칸은 그대로 두고, 기준 날짜는 보이는 글이 마지막으로 바뀐 날. 설문이 없던 공간은 빈 바탕에서 시작한다 */
export function applyEdits(base: VenueProfile | null, edits: SpaceEdits | null | undefined): VenueProfile | null {
    const keys = Object.keys(edits || {});
    if (!edits || !keys.length) return base;
    const p: VenueProfile = base ? { ...base, facts: [...base.facts], steps: base.steps.map(s => ({ ...s })) }
        : { kind: null, oneline: null, intro: null, facts: [], steps: [], vary: null, say: [], photoPaths: [], entrance: null, at: "" };
    const hidden: string[] = [];
    for (const k of keys) {
        const { v, at } = edits[k];
        const day = kstDate(at);
        if (day > p.at) p.at = day;
        const s = typeof v === "string" ? v : null;
        if (k === "oneline") p.oneline = s;
        else if (k === "intro") p.intro = s;
        else if (k === "words") p.say = Array.isArray(v) ? (v as PublicSay[]).map(w => ({ title: String(w.title), text: String(w.text) })) : [];
        else if (EDIT_FACTS[k]) {
            const i = p.facts.findIndex(f => EDIT_FACTS[k].includes(f.label));
            const old = i >= 0 ? p.facts[i] : undefined;
            if (i >= 0) p.facts.splice(i, 1);
            if (s === null) { hidden.push(...EDIT_FACTS[k]); continue; }
            const f = editFact(k, old?.label || EDIT_FACTS[k][0], s, old);
            const j = i >= 0 ? i : p.facts.findIndex(x => editRank(x.label) > editRank(f.label));
            p.facts.splice(j < 0 ? p.facts.length : j, 0, f);
        } else if (EDIT_STEPS[k]) {
            const title = EDIT_STEPS[k], lines = Array.isArray(v) ? v.map(String) : [];
            const st = p.steps.find(x => x.title === title);
            if (st) st.lines = lines; else p.steps.push({ title, lines, entrance: false });
        } else if (k === "photos") {
            const x = (v && typeof v === "object" ? v : {}) as { names?: string[]; entrance?: string | null };
            p.photoPaths = (x.names || []).filter(n => typeof n === "string").slice(0, 10);
            const e = x.entrance ? p.photoPaths.indexOf(x.entrance) : -1;
            p.entrance = e >= 0 ? e : null;
        }
    }
    // 입구 사진은 «찾아올 때»에 붙는다. 글도 입구 사진도 없는 묶음은 뺀다
    for (const st of p.steps) st.entrance = p.entrance !== null && st.title === EDIT_STEPS.come;
    if (p.entrance !== null && !p.steps.some(st => st.entrance)) p.steps.push({ title: EDIT_STEPS.come, lines: [], entrance: true });
    const order = Object.values(EDIT_STEPS), at = (t: string) => { const i = order.indexOf(t); return i < 0 ? order.length : i; };
    p.steps = p.steps.filter(st => st.lines.length || st.entrance).sort((a, b) => at(a.title) - at(b.title));
    if (hidden.length) p.hidden = hidden;
    if (!base && !keys.some(k => edits[k].by !== "pica" && edits[k].v !== null)) p.byPica = true;
    else if (keys.some(k => edits[k].by === "pica" && edits[k].v !== null)) p.partPica = true;
    if (edits.intro?.by === "pica") p.introByPica = true;
    const off = keys.flatMap(k => EDIT_VARY[k] || []);
    if (p.varyNames?.some(n => off.includes(n))) { p.varyNames = p.varyNames.filter(n => !off.includes(n)); p.vary = varyLine(p.varyNames); }
    return p;
}

/** 공개 사본 주소(2026-12-23). 이름에 «/»·«..» 가 있으면(원본 경로 모양) 쓰지 않는다 */
export function venuePhotoUrl(name: string, base = process.env.NEXT_PUBLIC_SUPABASE_URL || ""): string {
    if (!/^[A-Za-z0-9_-]+\.(jpe?g|png|webp)$/i.test(name)) return "";
    return `${base}/storage/v1/object/public/venue-photos/${name}`;
}
