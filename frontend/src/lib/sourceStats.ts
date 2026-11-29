// 관리자 «출처» › 통계 (운영자 2026-11-29 «소스 db 에 있는 데이터를 피카앱에서 통합적으로 확인하도록»).
// 예전 docs/plan/sources_db.html(collector/tools/build_sources_page.py)의 그래프 탭과 같은 규칙으로 센다.
//   - 소규모 = role 이 group(단체)·artist(작가)
//   - 구분: 인스타가 아닌 출처(누리집·블로그)는 role 이 비어 있으면 «기관»
//   - 분야: 비어 있는 누리집·블로그는 «복합». 전시·공예 계정은 판단 근거의 «전시세부:갈래(…)»로 세부 갈래를 쓴다
//   - 지역: whitelist.region·district (collector/tools/fill_source_region.py 가 같은 규칙으로 채움)
//   - 날짜: 등록일(created_at)을 한국 시간으로 센다
// 이 파일은 순수 함수만 둔다(node 시험: src/lib/__tests__/sourceStats.test.mjs).

export interface SourceRow {
    type: string;
    role?: string | null;
    field?: string | null;
    score_detail?: string | null;
    created_at: string;
    consent?: string | null;
    region?: string | null;
    district?: string | null;
}

export const ROLE_KO: Record<string, string> = { group: "단체", artist: "작가", official: "기관", informant: "제보", dormant: "휴면" };
export const TYPE_KO: Record<string, string> = { instagram: "인스타", webpage: "누리집", naver_blog: "블로그", facebook: "페이스북" };
export const CONSENT_KO: Record<string, string> = { standing: "상시 동의(협약)", temporary: "임시 동의(한 건)", none: "동의 기록 없음", withdrawn: "철회" };

export const EXSUB = ["회화·드로잉", "사진", "조각·설치", "미디어", "공예", "디자인·건축", "서예", "역사·박물관", "여러 갈래(미술관·갤러리)", "기타", "검토 필요"];
export const FIELDS = ["연극", "뮤지컬", "음악", "무용", "전통", ...EXSUB, "축제", "문학", "영화", "복합"];
/** 앱 행사 분류(공연·전시·축제·행사, docs/plan/genre_taxonomy_2026-11-26.md)의 대분류 */
export const BIG: Record<string, string> = {
    연극: "공연", 뮤지컬: "공연", 음악: "공연", 무용: "공연", 전통: "공연", 축제: "축제", 문학: "행사", 영화: "행사",
    ...Object.fromEntries(EXSUB.map(k => [k, "전시"])),
};
export const FLABEL: Record<string, string> = { "여러 갈래(미술관·갤러리)": "여러 갈래", "검토 필요": "갈래 검토", 전통: "국악·전통", 문학: "문학(북토크)", 영화: "상영회" };
export const BIG_ORDER = ["공연", "전시", "축제", "행사"];
export const GN = ["창원", "김해", "진주", "양산", "거제", "통영", "사천", "밀양", "거창", "함안", "창녕", "고성", "하동", "합천", "남해", "함양", "산청", "의령"];

export const isSmall = (r: Pick<SourceRow, "role">) => r.role === "group" || r.role === "artist";

export function roleOf(r: Pick<SourceRow, "role" | "type">): string {
    if (r.role && ROLE_KO[r.role]) return ROLE_KO[r.role];
    return r.type === "instagram" ? "미분류" : "기관";
}

/** 출처 하나의 분야(세부). 비어 있으면 "" */
export function fieldOf(r: Pick<SourceRow, "field" | "type" | "score_detail">): string {
    let f = r.field || (r.type !== "instagram" ? "복합" : "");
    const d = r.score_detail || "";
    const sub = EXSUB.find(k => d.includes(`전시세부:${k}(`));
    if ((f === "전시" || f === "공예") && sub) f = sub;
    return f;
}

/** 대분류(공연·전시·축제·행사). 복합·미기록은 "" */
export const bigOf = (f: string) => BIG[f] || "";
export const fieldLabel = (f: string) => FLABEL[f] || f;

/** 지역 한 줄: «부산 해운대구» · «부산(구 미상)» · «창원» · «경남(시군 미상)» · «지역 미상» */
export function regionLabel(r: Pick<SourceRow, "region" | "district">): string {
    if (r.region === "부산") return r.district ? `부산 ${r.district}` : "부산(구 미상)";
    if (r.region === "경남") return "경남(시군 미상)";
    return r.region || "지역 미상";
}

/** 목록 지역 거르기 값: "b:" 부산 전체 · "b:해운대구" · "b:-" 구 미상 · "g:" 경남 전체 · "g:창원" · "g:-" 시군 미상 · "none" 모름 */
export function matchRegion(r: Pick<SourceRow, "region" | "district">, key: string): boolean {
    if (!key) return true;
    if (key === "none") return !r.region;
    const [side, name] = [key.slice(0, 2), key.slice(2)];
    if (side === "b:") return r.region === "부산" && (!name || (name === "-" ? !r.district : r.district === name));
    if (side === "g:") return !!r.region && r.region !== "부산" && (!name || (name === "-" ? r.region === "경남" : r.region === name));
    return true;
}

/** 목록 분야 거르기 값: "big:공연" 대분류 · "f:연극" 세부 · "f:" 미기록 */
export function matchField(r: Pick<SourceRow, "field" | "type" | "score_detail">, key: string): boolean {
    if (!key) return true;
    const f = fieldOf(r);
    if (key.startsWith("big:")) return bigOf(f) === key.slice(4);
    if (key.startsWith("f:")) return f === key.slice(2);
    return true;
}

/** ISO 시각 → 한국 날짜 'YYYY-MM-DD' */
export function kstDay(ts: string): string {
    const t = Date.parse(ts);
    return Number.isNaN(t) ? "" : new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
}

function addDays(day: string, n: number): string {
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

export type Count = [label: string, n: number];
export type RegionBar = { key: string; label: string; total: number; small: number };
export interface SourceStats {
    total: number;
    small: number;
    week: number;                 // 최근 7일(오늘 포함) 등록
    consented: number;            // 상시+임시
    trend: { day: string; added: number; total: number; byRole: Record<string, number> }[];   // 최근 win 일
    base: number;                 // trend 첫날 전까지 쌓인 수
    peak: { day: string; n: number } | null;
    roles: Count[]; types: Count[]; consents: Count[];
    busan: RegionBar[]; gyeongnam: RegionBar[]; unknownRegion: number;
    fields: { big: string; key: string; total: number; items: { label: string; n: number; key: string }[] }[];
    fieldItems: { big: string; field: string; label: string; n: number }[];
    mixed: number; noField: number;
}

const ordered = (c: Map<string, number>, order: string[]): Count[] =>
    [...order.filter(k => c.get(k)).map(k => [k, c.get(k)!] as Count), ...[...c].filter(([k]) => !order.includes(k)).sort((a, b) => b[1] - a[1])];

function bump(m: Map<string, number>, k: string, n = 1) { m.set(k, (m.get(k) || 0) + n); }

export function buildSourceStats(rows: SourceRow[], today: string, win = 21): SourceStats {
    const daily = new Map<string, number>(), dailyRole = new Map<string, Map<string, number>>();
    const roles = new Map<string, number>(), types = new Map<string, number>(), cons = new Map<string, number>();
    const bus = new Map<string, RegionBar>(), gn = new Map<string, RegionBar>();
    const fieldC = new Map<string, number>();
    let small = 0, unknownRegion = 0, mixed = 0, noField = 0;
    for (const r of rows) {
        const d = kstDay(r.created_at);
        if (d) {
            bump(daily, d);
            if (!dailyRole.has(d)) dailyRole.set(d, new Map());
            bump(dailyRole.get(d)!, roleOf(r));
        }
        const s = isSmall(r);
        if (s) small++;
        bump(roles, roleOf(r));
        bump(types, TYPE_KO[r.type] || r.type);
        bump(cons, r.consent && CONSENT_KO[r.consent] ? r.consent : "none");
        if (r.region === "부산") {
            const k = r.district || "-";
            const b = bus.get(k) || { key: `b:${k}`, label: r.district || "구 미상", total: 0, small: 0 };
            b.total++; if (s) b.small++; bus.set(k, b);
        } else if (r.region) {
            const k = r.region === "경남" ? "-" : r.region;
            const g = gn.get(k) || { key: `g:${k}`, label: r.region === "경남" ? "시군 미상" : r.region, total: 0, small: 0 };
            g.total++; if (s) g.small++; gn.set(k, g);
        } else unknownRegion++;
        const f = fieldOf(r);
        if (!f) noField++;
        else if (f === "복합") mixed++;
        else bump(fieldC, f);
    }
    const first = [...daily.keys()].sort()[0] || today;
    const days: string[] = [];
    for (let d = first; d <= today && days.length < 3660; d = addDays(d, 1)) days.push(d);
    let run = 0;
    const cum = days.map(d => (run += daily.get(d) || 0));
    const w = Math.min(win, days.length);
    const trend = days.slice(-w).map((day, i) => ({
        day, added: daily.get(day) || 0, total: cum[days.length - w + i],
        byRole: Object.fromEntries(dailyRole.get(day) || []),
    }));
    const base = days.length > w ? cum[days.length - w - 1] : 0;
    let peak: SourceStats["peak"] = null;
    for (const [day, n] of daily) if (!peak || n > peak.n) peak = { day, n };
    const week = days.slice(-7).reduce((t, d) => t + (daily.get(d) || 0), 0);
    const sortReg = (m: Map<string, RegionBar>) => [...m.entries()].sort((a, b) => Number(a[0] === "-") - Number(b[0] === "-") || b[1].total - a[1].total).map(e => e[1]);
    const fieldItems = FIELDS.filter(f => fieldC.get(f)).map(f => ({ big: bigOf(f), field: f, label: fieldLabel(f), n: fieldC.get(f)! }));
    const fields = BIG_ORDER.map(big => {
        const its = fieldItems.filter(x => x.big === big).sort((a, b) => b.n - a.n);
        return { big, key: `big:${big}`, total: its.reduce((t, x) => t + x.n, 0), items: its.map(x => ({ label: x.label, n: x.n, key: `f:${x.field}` })) };
    }).filter(g => g.total);
    return {
        total: rows.length, small, week,
        consented: (cons.get("standing") || 0) + (cons.get("temporary") || 0),
        trend, base, peak,
        roles: ordered(roles, ["단체", "작가", "기관", "제보"]),
        types: ordered(types, ["인스타", "누리집", "블로그"]),
        consents: ordered(new Map([...cons].map(([k, n]) => [CONSENT_KO[k], n])), [CONSENT_KO.standing, CONSENT_KO.temporary, CONSENT_KO.none]),
        busan: sortReg(bus), gyeongnam: sortReg(gn), unknownRegion,
        fields, fieldItems, mixed, noField,
    };
}

/** 지역(행) × 분야(열) 표. onlySmall 이면 단체·작가만 */
export function regionFieldTable(rows: SourceRow[], onlySmall = false) {
    const rs = onlySmall ? rows.filter(isSmall) : rows;
    const colOf = (r: SourceRow) => fieldOf(r) || "분야 미기록";
    const cols = [...FIELDS.filter(f => rs.some(r => fieldOf(r) === f)), ...(rs.some(r => !fieldOf(r)) ? ["분야 미기록"] : [])];
    const by = new Map<string, Map<string, number>>();
    for (const r of rs) {
        const k = r.region === "부산" ? `b:${r.district || "-"}` : r.region ? `g:${r.region === "경남" ? "-" : r.region}` : "none";
        if (!by.has(k)) by.set(k, new Map());
        bump(by.get(k)!, colOf(r));
    }
    const sum = (keys: string[]) => { const m = new Map<string, number>(); for (const k of keys) for (const [c, n] of by.get(k) || []) bump(m, c, n); return m; };
    const tot = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);
    const bKeys = [...by.keys()].filter(k => k.startsWith("b:")).sort((a, b) => Number(a === "b:-") - Number(b === "b:-") || tot(by.get(b)!) - tot(by.get(a)!));
    const gKeys = [...by.keys()].filter(k => k.startsWith("g:")).sort((a, b) => {
        const ia = a === "g:-" ? 99 : GN.indexOf(a.slice(2)), ib = b === "g:-" ? 99 : GN.indexOf(b.slice(2));
        return (ia < 0 ? 98 : ia) - (ib < 0 ? 98 : ib);
    });
    type Line = { key: string; label: string; kind: "sub" | "row" | "sum"; cells: Map<string, number>; total: number };
    const line = (key: string, label: string, kind: Line["kind"], cells: Map<string, number>): Line => ({ key, label, kind, cells, total: tot(cells) });
    const lines: Line[] = [];
    if (bKeys.length) {
        lines.push(line("b:", "부산 소계", "sub", sum(bKeys)));
        for (const k of bKeys) lines.push(line(k, k === "b:-" ? "구 미상" : k.slice(2), "row", by.get(k)!));
    }
    if (gKeys.length) {
        lines.push(line("g:", "경남 소계", "sub", sum(gKeys)));
        for (const k of gKeys) lines.push(line(k, k === "g:-" ? "시군 미상" : k.slice(2), "row", by.get(k)!));
    }
    if (by.has("none")) lines.push(line("none", "지역 미상", "row", by.get("none")!));
    lines.push(line("", "합계", "sum", sum([...by.keys()])));
    const groups: { big: string; span: number }[] = [];
    for (const c of cols) {
        const g = bigOf(c);
        if (groups.length && groups[groups.length - 1].big === g) groups[groups.length - 1].span++;
        else groups.push({ big: g, span: 1 });
    }
    return { cols, groups, lines };
}

// ── 수집 주기(whitelist.schedule) 읽기 — 값의 뜻은 collector/schedule_due.py 와 같다(2026-11-29 회차 변경) ──
const DAY_KO: Record<string, string> = { mon: "월", tue: "화", wed: "수", thu: "목", fri: "금", sat: "토", sun: "일" };
/** daily=매일, mon,thu=월·목, monthly=매월 첫 수요일, off=읽지 않음, 빈칸=매일(수집기도 빈칸은 매일 읽는다) */
export function scheduleLabel(v?: string | null): string {
    const s = (v || "").trim().toLowerCase();
    if (!s || s === "daily") return "매일";
    if (s === "off") return "읽지 않음";
    if (s === "monthly") return "매월 첫 수요일";
    const days = s.split(",").map(x => x.trim()).filter(Boolean);
    if (days.length && days.every(d => DAY_KO[d])) return days.map(d => DAY_KO[d]).join("·");
    return `매일(모르는 값 «${v}»)`;
}
