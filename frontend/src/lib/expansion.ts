// 관리자 «출처·단체 › 부산·경남 외»의 묶는 규칙 (2026-12-23 운영자 «'부산경남 외' 라는 것을 만들고 지금까지 취합한 타지역 정보 보이도록»).
// 자료는 expansion_sources 표(지역 확장 때 쓸 후보. 수집·연락은 하지 않는다 — docs/INSTA_ENGAGE.md, 운영자 2026-12-17).
// 표의 kind·field 는 발굴 때마다 적는 말이 조금씩 달라서 화면에서만 묶는다. DB 값은 바꾸지 않는다.

export type ExpansionRow = {
    id: string; type: string; value: string; url: string | null; name: string | null;
    kind: string | null; field: string | null; region: string | null; region_evidence: string | null;
    found_at: string | null; note: string | null;
};
export const EXPANSION_COLS = "id,type,value,url,name,kind,field,region,region_evidence,found_at,note";

/** 본거지를 아직 모르는 곳 */
export const NO_REGION = "지역 미확인";
const LAST = ["여러 지역", "해외", NO_REGION];

export const KINDS = ["공간", "단체", "개인", "축제", "기관·공식 계정"] as const;
export function kindOf(kind: string | null): typeof KINDS[number] {
    const k = (kind || "").toLowerCase();
    if (k.startsWith("venue")) return "공간";
    if (k === "artist" || k === "curator") return "개인";
    if (k === "festival") return "축제";
    if (k === "official") return "기관·공식 계정";
    return "단체";
}

export const FIELDS = ["음악", "전시·미술", "연극·뮤지컬", "무용", "전통", "문학", "영화", "복합·기타"] as const;
export function fieldOf(field: string | null): typeof FIELDS[number] {
    const f = field || "";
    if (/^음악/.test(f)) return "음악";
    if (/전시|미술|시각|회화|판화|사진|조각|공예/.test(f)) return "전시·미술";
    if (/연극|뮤지컬/.test(f)) return "연극·뮤지컬";
    if (/무용/.test(f)) return "무용";
    if (/전통|국악/.test(f)) return "전통";
    if (/문학/.test(f)) return "문학";
    if (/영화/.test(f)) return "영화";
    return "복합·기타";
}

export const regionOf = (r: ExpansionRow) => r.region?.trim() || NO_REGION;

/** 지역별 수. 많은 곳부터, «여러 지역·해외·지역 미확인»은 맨 뒤 */
export function regionCounts(rows: ExpansionRow[]): { region: string; n: number }[] {
    const by = new Map<string, number>();
    for (const r of rows) by.set(regionOf(r), (by.get(regionOf(r)) || 0) + 1);
    const rank = (x: string) => LAST.indexOf(x);
    return [...by].map(([region, n]) => ({ region, n }))
        .sort((a, b) => rank(a.region) - rank(b.region) || b.n - a.n || a.region.localeCompare(b.region, "ko"));
}

/** 근거 글에서 주소를 떼어 읽을 글과 링크로 나눈다. «[원래 지역 표기: …]»는 정리할 때 붙인 꼬리표라 뒤로 보낸다 */
export function splitEvidence(text: string | null): { text: string; link: string | null } {
    const t = text || "";
    const link = t.match(/https?:\/\/[^\s)»]+/)?.[0] || null;
    const origin = t.match(/^\[원래 지역 표기: ([^\]]+)\]\s*/);
    let body = (origin ? t.slice(origin[0].length) : t).replace(/\s*[·(]?\s*https?:\/\/[^\s)»]+\)?/g, "").trim();
    if (origin) body = body ? `${origin[1]} · ${body}` : origin[1];
    return { text: body, link };
}
