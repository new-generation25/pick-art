// «새 행사는 주소만» 바로 처리(specs/026, 운영자 2026-11-29 «바로실행 누르면 API로 처리 하라니까», «처리하면 일단 현재 피카DB에 있는지 확인하고»).
// 서버 API(app/api/admin/url-requests/run)가 쓰는 순수 규칙만 둔다(node 시험: src/lib/__tests__/urlIntake.test.mjs).
// 판단 순서: ① 피카 DB(같은 원본 주소) ② 주소(SNS·쉬는 사이트·내부 주소·열리는지) ③ Claude 원문 읽기(행사 안내인가·부산경남·끝남·극장 영화·칸 확정)
//           ④ 포스터(받아 보고 안내 그림·아이콘·작은 그림 거름) ⑤ 다시 DB 중복(제목·시작일·기간) ⑥ 모두 통과하면 공개.

export const REGIONS = ["창원", "김해", "진주", "통영", "거제", "양산", "밀양", "사천", "함안", "고성", "합천", "거창", "함양", "창녕",
    "의령", "남해", "하동", "산청", "부산"] as const;
export const CATEGORIES = ["공연", "전시", "축제", "체험", "행사"] as const;
const ISO = /^20\d\d-\d\d-\d\d$/;

const SNS = ["instagram.com", "threads.net", "threads.com", "facebook.com", "fb.com"];
// 운영자 지시로 접속하지 않는 사이트(다봄·부산 공공 누리집, 2026-11-28~). 쉬는 출처(whitelist.paused_reason)와 함께 거른다
export const HELD_HOSTS = ["busandabom.net", "busan.go.kr", "haeundae.go.kr"];

export function hostOf(url: string): string {
    try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}
const under = (h: string, base: string) => h === base || h.endsWith("." + base);
export const isSns = (url: string) => SNS.some(s => under(hostOf(url), s));
export const isHeld = (url: string, paused: string[] = []) => [...HELD_HOSTS, ...paused].some(s => s && under(hostOf(url), s));

/** 서버가 열면 안 되는 주소(내부망·로컬). 관리자만 부르는 API 지만 막아 둔다 */
export function isPrivateUrl(url: string): boolean {
    let u: URL;
    try { u = new URL(url); } catch { return true; }
    if (!/^https?:$/.test(u.protocol)) return true;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || !h.includes(".")) return true;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h)) {
        const [a, b] = h.split(".").map(Number);
        return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
    }
    return h.startsWith("[") || h.includes(":");
}

const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", times: "×" };
export function decodeEntities(s: string): string {
    return s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
        if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
        return ENT[e.toLowerCase()] ?? m;
    });
}

/** HTML → 읽을 글(스크립트·스타일 빼고, 줄 나눔 살림). Claude 에 보낼 양을 줄인다 */
export function htmlToText(html: string, max = 40000): string {
    const t = html
        .replace(/<(script|style|noscript|svg|iframe)[\s\S]*?<\/\1>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/dd|\/dt)[^>]*>/gi, "\n")
        .replace(/<[^>]+>/g, " ");
    return decodeEntities(t).replace(/[ \t ]+/g, " ").replace(/\n\s*\n+/g, "\n").trim().slice(0, max);
}

/** 그림 후보: og:image·twitter:image 먼저, 그다음 본문 img(절대 주소로). 아이콘·로고로 보이는 것은 뒤로 */
export function imageCandidates(html: string, base: string, max = 25): string[] {
    const out: string[] = [];
    const add = (src?: string) => {
        if (!src) return;
        try { const u = new URL(decodeEntities(src.trim()), base).toString(); if (/^https?:/.test(u) && !out.includes(u)) out.push(u); } catch { /* 깨진 주소 */ }
    };
    for (const m of html.matchAll(/<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/gi)) add(/content=["']([^"']+)["']/i.exec(m[0])?.[1]);
    for (const m of html.matchAll(/<img[^>]+>/gi)) add(/\s(?:data-src|src)=["']([^"']+)["']/i.exec(m[0])?.[1]);
    const iconish = (u: string) => looksLikeIcon(u) ? 1 : 0;
    return out.sort((a, b) => iconish(a) - iconish(b)).slice(0, max);
}

/** 주소만 보고 아이콘·로고·빈 그림으로 보이면 참(수집기 2b10bf2 와 같은 단서) */
export const looksLikeIcon = (u: string) => /favicon|logo|icon|ic\d*_|noimg|no_img|blank|spacer|btn_|button|banner_top|sns_|kakao|naver_|facebook|instagram|youtube/i.test(u);

export type Extract = {
    decision: "event" | "not_covered" | "hold";
    reason: string;
    title: string; category: string; region: string; venue: string;
    start: string; end: string; poster_url: string;
    price: string; time: string; description: string; source_name: string; evidence: string;
};

/** Claude 가 옮긴 칸 검사. 틀리면 보류 이유 한 줄, 맞으면 null */
export function checkExtract(e: Extract, today: string): string | null {
    if (!e.title.trim()) return "행사 이름을 원문에서 확정하지 못함";
    if (!(CATEGORIES as readonly string[]).includes(e.category)) return `분야를 정하지 못함(${e.category || "없음"})`;
    if (!(REGIONS as readonly string[]).includes(e.region)) return `부산·경남 시군을 확정하지 못함(${e.region || "없음"})`;
    if (!e.venue.trim()) return "장소를 원문에서 확정하지 못함";
    if (!ISO.test(e.start) || !ISO.test(e.end)) return "기간을 원문에서 확정하지 못함";
    if (e.start > e.end) return "시작일이 끝나는 날보다 뒤";
    if (e.end < today) return "이미 끝난 행사";
    if (!/^https?:\/\//.test(e.poster_url)) return "포스터 없음 — 원문에 포스터 그림이 없음";
    return null;
}

/** 제목 비교용: 괄호·기호·띄어쓰기를 빼고 소문자로 */
export const normTitle = (s: string) => decodeEntities(s).toLowerCase().replace(/[<>《》〈〉‹›「」『』【】〔〕()[\]{}"'“”‘’«»\s·.,:;!?~\-_/—–]/g, "");

/** 공개 행사와 같은 행사인가: 시작일이 같고 제목이 서로 포함, 또는 같은 제목이고 기간이 겹침(수집기 triage 규칙과 같은 뜻) */
export function sameEvent(a: { title: string; start: string; end: string }, b: { title: string; event_date_start: string | null; event_date_end: string | null }): boolean {
    const x = normTitle(a.title), y = normTitle(b.title || "");
    if (!x || !y) return false;
    const bs = b.event_date_start || "", be = b.event_date_end || bs;
    if (bs === a.start && (x.includes(y) || y.includes(x))) return true;
    return x === y && a.start <= be && bs <= a.end;
}

/** 그림 크기(가로·세로)를 머리 바이트에서 읽는다: PNG·JPEG·GIF·WebP. 모르면 null */
export function imageSize(b: Uint8Array): { w: number; h: number } | null {
    const u16 = (i: number) => (b[i] << 8) | b[i + 1];
    const le16 = (i: number) => b[i] | (b[i + 1] << 8);
    if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
    if (b.length > 10 && b[0] === 0x47 && b[1] === 0x49) return { w: le16(6), h: le16(8) };
    if (b.length > 30 && b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) {
        const f = String.fromCharCode(b[12], b[13], b[14], b[15]);
        if (f === "VP8 ") return { w: le16(26) & 0x3fff, h: le16(28) & 0x3fff };
        if (f === "VP8L") { const n = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (n & 0x3fff) + 1, h: ((n >> 14) & 0x3fff) + 1 }; }
        if (f === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
        return null;
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
        let i = 2;
        while (i + 9 < b.length) {
            if (b[i] !== 0xff) { i++; continue; }
            const m = b[i + 1];
            if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: u16(i + 5), w: u16(i + 7) };
            i += 2 + u16(i + 2);
        }
    }
    return null;
}
