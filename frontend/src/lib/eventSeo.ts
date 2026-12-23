// 행사 상세의 검색용 제목·설명 (2026-12-23 운영자 «구글에서 검색이 더 잘되도록», 데이터 관리 세션 요청).
// 제목: «{행사명} – {지역} {장소}, {기간} | 피카». 행사명에 지역·장소가 이미 있으면 되풀이하지 않고, 길면 장소부터 줄인다. 화면의 h1 은 그대로.
// 설명: 확인된 값(장소·기간·관람료)을 앞에, 원문을 뒤에 — 원문 앞 160자만 쓰면 «공연정보 ※ 본 공연은 대관…»처럼 나왔다.
export type SeoEvent = {
    title: string; region?: string | null; venue?: string | null;
    event_date_start?: string | null; event_date_end?: string | null; price_info?: string | null; description?: string | null;
};

const TITLE_MAX = 60; // « | 피카» 앞까지(구글 제목 표시 폭에 맞춘 대략값)

function md(d: string): string { const [, m, day] = d.split("-"); return `${Number(m)}.${Number(day)}`; }

/** 짧은 기간: 12.25 · 12.22~12.30 · 해를 넘기면 12.22~1.21 */
export function shortPeriod(start?: string | null, end?: string | null): string {
    const s = (start || "").slice(0, 10), e = (end || "").slice(0, 10);
    if (!s && !e) return "";
    if (!s || !e || s === e) return md(s || e);
    return `${md(s)}~${md(e)}`;
}

const norm = (x: string) => x.replace(/\s+/g, "").toLowerCase();
const has = (title: string, part?: string | null) => !!part && norm(title).includes(norm(part));

export function seoTitle(ev: SeoEvent): string {
    const t = ev.title.trim();
    const period = shortPeriod(ev.event_date_start, ev.event_date_end);
    const region = ev.region && !has(t, ev.region) && !has(ev.venue || "", ev.region) ? ev.region.trim() : "";
    const venue = ev.venue && !has(t, ev.venue) ? ev.venue.trim() : "";
    const build = (v: string) => {
        const where = [region, v].filter(Boolean).join(" ");
        const tail = [where, period].filter(Boolean).join(", ");
        return tail ? `${t} – ${tail}` : t;
    };
    let out = build(venue);
    if (out.length > TITLE_MAX && venue) out = build(""); // 길면 장소부터 뺀다(지역은 남김)
    if (out.length > TITLE_MAX) {
        const tail = out.slice(t.length); // « – 부산, 12.24~12.31»
        const room = Math.max(12, TITLE_MAX - tail.length - 1);
        out = (t.length > room ? `${t.slice(0, room).trimEnd()}…` : t) + tail;
    }
    return `${out} | 피카`;
}

/** 기간 전체 표기: 2026.12.22~12.30 */
function fullPeriod(start?: string | null, end?: string | null): string {
    const s = (start || "").slice(0, 10), e = (end || "").slice(0, 10);
    if (!s) return e.replace(/-/g, ".");
    if (!e || e === s) return s.replace(/-/g, ".");
    return `${s.replace(/-/g, ".")}~${s.slice(0, 4) === e.slice(0, 4) ? e.slice(5).replace(/-/g, ".") : e.replace(/-/g, ".")}`;
}

export function seoDescription(ev: SeoEvent, maskPhones: (s: string) => string = s => s): string {
    const where = [ev.region, ev.venue].filter(Boolean).join(" ").trim();
    const price = (ev.price_info || "").replace(/\s+/g, " ").trim();
    const facts = [fullPeriod(ev.event_date_start, ev.event_date_end), where, price && price.length <= 40 ? `관람료 ${price}` : ""].filter(Boolean).join(" · ");
    const body = maskPhones(ev.description || "").replace(/\s+/g, " ").trim();
    const out = [facts, body].filter(Boolean).join(" — ");
    return out.length > 160 ? `${out.slice(0, 159).trimEnd()}…` : out;
}
