// 관리자 «출처·단체 › 단체·개인»을 공연장·전시장·분야로 다시 묶어 보는 규칙 (운영자 2026-11-29
// «단체나 개인은 공연장, 전시장, 분야 로 다시 볼수 있게»). 화면이 읽기만 하고 DB 에 적지 않는다.
//
// 개인: orgs.kind = 개인, 또는 이 단체로 이어진 협약 신청이 «개인»(applicant_type=person)
// 공간(공연장·전시장): 장소 목록(venues)의 이름·별칭과 이름이 같거나, 이름(괄호 안 글자는 빼고)에 공간을 뜻하는 말이 있을 때.
//   이름에 «재단»이 든 곳은 공간으로 가르지 않는다(운영자 2026-11-29 «재단은 빼») — «전체»·«분야별»에는 그대로 남는다.
//   다만 괄호와 «(재)»를 뺀 이름이 장소 목록과 같은 곳(예: (재)영화의전당)은 공간 그 자체라 가른다(운영자 «영화의전당은 다시 넣어»)
//   - 이름에 갤러리·미술관·전시관·박물관 → 전시장 / 극장·소극장·아트홀·공연장·씨어터·아트센터·문화회관·예술회관 → 공연장
//   - 이름으로 못 가르면 그 단체가 연 행사의 대분류가 더 많은 쪽(전시가 더 많으면 전시장, 아니면 공연장)
// 분야(묶음 제목): 먼저 협약 신청에 적은 활동 분야 → 연결된 행사의 갈래 중 가장 많은 것 → 출처(인스타 계정)의 분야.
//   셋 다 없으면 «분류 안 됨».
// 순수 함수만 둔다(node 시험: src/lib/__tests__/orgClass.test.mjs).

export const FIELD_GROUPS = ["연극", "뮤지컬", "음악", "무용", "국악·전통", "서커스·마술", "공연 기타", "전시", "축제", "행사", "체험"] as const;
export const UNCLASSIFIED = "분류 안 됨";

/** 행사 갈래(category·subcategory) → 묶음 제목 */
export function groupOfEvent(category?: string | null, sub?: string | null): string | null {
    const s = sub || "";
    if (category === "공연") {
        if (s === "연극") return "연극";
        if (s === "뮤지컬") return "뮤지컬";
        if (s === "클래식·오페라" || s === "대중음악") return "음악";
        if (s === "무용") return "무용";
        if (s === "국악·전통연희") return "국악·전통";
        if (s === "서커스·마술") return "서커스·마술";
        return "공연 기타";
    }
    if (category === "전시") return "전시";
    if (category === "축제") return "축제";
    if (category === "행사") return "행사";
    if (category === "체험" || category === "교육") return "체험";
    return null;
}

/** 협약 신청 활동 분야(lib/partnerAgreement ACTIVITY_FIELDS) → 묶음 제목 */
export function groupOfPartnerField(f: string): string | null {
    const m: Record<string, string> = {
        연극: "연극", 뮤지컬: "뮤지컬", "클래식·오페라": "음악", 대중음악: "음악", 무용: "무용", "국악·전통연희": "국악·전통", "서커스·마술": "서커스·마술", 공연: "공연 기타",
        전시: "전시", "회화·드로잉": "전시", 사진: "전시", "조각·설치": "전시", 미디어: "전시", 공예: "전시", "디자인·건축": "전시", 서예: "전시",
        축제: "축제", "강연·북토크": "행사", 상영회: "행사", 마켓: "행사", 기획: "행사", 기타: "행사", "체험·워크숍": "체험", "교육·강좌": "체험",
    };
    return m[f] || null;
}

/** 출처(whitelist.field) → 묶음 제목. «복합»은 가르지 않는다 */
export function groupOfSourceField(f?: string | null): string | null {
    if (!f) return null;
    const m: Record<string, string> = { 연극: "연극", 뮤지컬: "뮤지컬", 음악: "음악", 무용: "무용", 전통: "국악·전통", 축제: "축제", 문학: "행사", 영화: "행사" };
    if (m[f]) return m[f];
    if (f === "복합") return null;
    return "전시";   // 전시·공예와 전시 세부 갈래
}

const EXHIBIT_NAME = /갤러리|미술관|전시관|박물관|gallery|museum/i;
const FOUNDATION = /재단|\(재\)|（재）/;
const STAGE_NAME =/소극장|극장|아트홀|공연장|씨어터|시어터|theater|theatre|아트센터|문화회관|예술회관|콘서트홀/i;

export const normName = (s: string) => s.toLowerCase().replace(/\(.*?\)|㈜|주식회사|재단법인|사단법인/g, "").replace(/[\s·.,'"“”‘’!?~\-_/]/g, "");

export type OrgInput = { name: string; kind: string; insta_handle?: string | null };
export type OrgFacts = {
    eventGroups: Record<string, number>;     // 연결된 행사의 묶음별 수
    eventCats: Record<string, number>;       // 연결된 행사의 대분류별 수(공연·전시…)
    partner?: { applicant_type?: string | null; fields?: string[] | null } | null;
    sourceField?: string | null;
};
export type OrgClass = { person: boolean; space: "공연장" | "전시장" | null; field: string; fieldBasis: "협약 신청" | "행사" | "출처" | null; spaceBasis: string | null };

const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"))[0]?.[0] || null;

export function classifyOrg(o: OrgInput, f: OrgFacts, venueNames: Set<string>): OrgClass {
    const person = o.kind === "개인" || f.partner?.applicant_type === "person";
    let space: OrgClass["space"] = null, spaceBasis: string | null = null;
    // 재단(문화재단·문화관광재단, «(재)» 표기 포함)은 공간을 운영하는 기관이라 공연장·전시장으로 가르지 않는다(운영자 2026-11-29 «재단은 빼»).
    // 이름의 괄호 안 글자도 쓰지 않는다: «창원문화재단(성산아트홀·…)»처럼 운영 기관 이름 뒤에 공간 이름이 붙는 경우가 많다
    // 예외: 괄호와 «(재)»를 뺀 이름이 장소 목록의 이름·별칭과 같으면 재단이어도 공간이다(운영자 2026-11-29 «영화의전당은 다시 넣어»)
    const isVenue = venueNames.has(normName(o.name));
    if (!person && (!FOUNDATION.test(o.name) || isVenue)) {
        const bare = o.name.replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]/g, " ");
        if (EXHIBIT_NAME.test(bare)) { space = "전시장"; spaceBasis = "이름"; }
        else if (STAGE_NAME.test(bare)) { space = "공연장"; spaceBasis = "이름"; }
        else if (isVenue) {
            space = (f.eventCats["전시"] || 0) > (f.eventCats["공연"] || 0) ? "전시장" : "공연장";
            spaceBasis = "장소 목록";
        }
        if (isVenue && spaceBasis === "이름") spaceBasis = "장소 목록·이름";
    }
    const pf = (f.partner?.fields || []).map(groupOfPartnerField).filter(Boolean) as string[];
    const pTop = top(Object.fromEntries(pf.map(g => [g, pf.filter(x => x === g).length])));
    const eTop = top(f.eventGroups);
    const sTop = groupOfSourceField(f.sourceField);
    const field = pTop || eTop || sTop || UNCLASSIFIED;
    return { person, space, field, fieldBasis: pTop ? "협약 신청" : eTop ? "행사" : sTop ? "출처" : null, spaceBasis };
}

/** 출처(whitelist)의 공간(공연장·전시장) — 관리자 «출처» 보기 칩(운영자 2026-11-29 «출처를 공연장, 전시장, 단체, 개인 그리고 분야별로»).
 *  단체·개인 화면(classifyOrg)과 같은 규칙: 이름(괄호 안 빼고)의 공간 말 → 장소 목록과 이름이 같으면 출처 분야(전시면 전시장).
 *  작가(개인)·제보 계정은 공간으로 보지 않고, 재단은 장소 목록과 이름이 같을 때만 공간이다. */
export function sourceSpace(name: string, role: string | null | undefined, venueNames: Set<string>, exhibitField = false): "공연장" | "전시장" | null {
    if (!name || role === "artist" || role === "informant") return null;
    const isVenue = venueNames.has(normName(name));
    if (FOUNDATION.test(name) && !isVenue) return null;
    const bare = name.replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]/g, " ");
    if (EXHIBIT_NAME.test(bare)) return "전시장";
    if (STAGE_NAME.test(bare)) return "공연장";
    if (isVenue) return exhibitField ? "전시장" : "공연장";
    return null;
}
