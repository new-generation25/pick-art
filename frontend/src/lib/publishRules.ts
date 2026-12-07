// 공개 승인 즉시 공개·서버 판별의 규칙 (specs/031). 정기 실행의 Python 규칙과 같아야 한다 — 한쪽을 고치면 다른 쪽도 고친다:
//   cleanTitle·cleanVenue = collector/title_rules.py, normalizeCategory = genre.normalize_category,
//   checkApproved·buildEvent = tools/publish_verified.py, findDup·samePlace·bucketRule = tools/triage_review.py(find_dup·classify),
//   validateScreen·applyScreen = tools/screen_review.py(validate·apply_one).
// 바깥 모듈을 읽지 않는다(node --experimental-strip-types --test src/lib/__tests__/publishRules.test.mjs). 제목 비교 함수는 넘겨받는다.

type C = Record<string, unknown>;
export type RawRow = { id: string; status: string; source?: string | null; source_url?: string | null; content: C | null; image_urls?: string[] | null };
export type Ev = { id: string; title: string; event_date_start: string | null; event_date_end: string | null; venue?: string | null; region?: string | null; original_url?: string | null; insta_post_url?: string | null };
export type Same = (a: string, b: string) => boolean;

export const ISO = /^20\d\d-\d\d-\d\d$/;
export const WINDOW_DAYS = 60;
const s = (v: unknown) => (typeof v === "string" ? v : "");
const sug = (c: C | null) => ((c?.ai_suggestion || {}) as C);
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);

// ── 제목·장소·분야 (title_rules.py) ─────────────────────────────────────────
const TITLE_REGION = new Set([
    "경남", "부산", "창원", "마산", "진해", "진주", "통영", "사천", "김해", "밀양", "거제", "양산", "의령", "함안", "창녕",
    "고성", "남해", "하동", "산청", "함양", "거창", "합천", "중구", "서구", "동구", "영도", "영도구", "부산진", "부산진구",
    "동래", "동래구", "남구", "북구", "해운대", "해운대구", "사하", "사하구", "금정", "금정구", "강서", "강서구", "연제",
    "연제구", "수영", "수영구", "사상", "사상구", "기장", "기장군", "서울", "대구", "울산", "광주", "대전", "인천", "세종",
]);
const TAIL_TAG = /\s*\[([^[\]]{1,30})\](?=(?:\s*\([^()]*\))*\s*$)/;
const PAREN = /\([^)]*\)/g;
const NOTICE = /(?:\s+|(?<=[」』〉>》）)\]'"’”]))(?:(?:\d{1,2}\s*월\s*)?(?:(?:공연|행사)\s*)?(?:(?:프로그램|일정)\s*)?(?:개최\s*)?안내|상연)\s*$/;
const TIME_TAIL = /\s*[(（]\s*(?:(?:(?:오전|오후|낮|저녁|밤)\s*)?\d{1,2}\s*시(?:\s*\d{1,2}\s*분|\s*반)?|(?:(?:오전|오후)\s*)?\d{1,2}\s*:\s*\d{2})\s*[)）]\s*$/;

export function cleanTitle(title: string): string {
    const orig = (title || "").trim();
    let out = orig;
    const m = TAIL_TAG.exec(out);
    if (m) {
        const inner = m[1];
        const extras = inner.match(PAREN) || [];
        const words = inner.replace(PAREN, " ").split(/\s+/).filter(Boolean);
        const before = out.slice(0, m.index);
        if (words.length && words.every(w => TITLE_REGION.has(w)) && before.trim()) {
            out = (before + extras.map(e => " " + e).join("") + out.slice(m.index + m[0].length)).trim();
        }
    }
    for (const rx of [NOTICE, TIME_TAIL]) {
        const k = rx.exec(out);
        if (k && out.slice(0, k.index).trim()) out = out.slice(0, k.index).trim();
    }
    return out;
}

export function cleanVenue(name: string): string {
    const orig = (name || "").trim();
    let out = orig.replace(/\s*\[([^[\]]{1,30})\]/g, "").replace(/\s{2,}/g, " ").replace("( ", "(").replace(" )", ")").trim();
    const m = /^(.+?)\s*\(\s*(.+?)\s*\)$/.exec(out);
    if (m && m[1].trim() === m[2].trim()) out = m[1].trim();
    return out || orig;
}

const CATEGORY_ALIAS: Record<string, string> = { "체험·교육": "체험" };
export const normalizeCategory = (cat: string) => CATEGORY_ALIAS[cat] || cat;

const MOBILE = /(?:\+?82[\s.\-]*0?|(?<!\d)0)1[016789][\s.\-)]*\d{3,4}[\s.\-]*\d{4}(?!\d)/g;
const mask = (t: string) => t.replace(MOBILE, "(개인 연락처는 원본 안내에서 확인)");

// ── 공개 검사 (publish_verified.py) ──────────────────────────────────────────
/** 공개 범위(오늘~60일) 밖 글을 승인할 때 «그래도 지금 공개할까요?»를 묻는다. «확인»이면 true(window_ok_by_admin 을 적는다) */
export function askFarPublish(titles: string[], ask: (m: string) => boolean = (m) => window.confirm(m)): boolean {
    if (!titles.length) return false;
    const list = titles.slice(0, 5).map(t => `- ${t}`).join("\n");
    return ask(`시작일이 ${WINDOW_DAYS}일 넘게 남은 글이 있습니다:\n${list}\n\n지금 피카 앱에 공개할까요?\n«확인»: 지금 공개합니다.\n«취소»: 승인만 해 두고, 시작 ${WINDOW_DAYS}일 전이 되면 정기 실행이 공개합니다.`);
}
export const isFar = (start: string | undefined, today: string) => !!start && ISO.test(start) && start > addDays(today, WINDOW_DAYS);

export const approved = (r: RawRow) => !!s(r.content?.publish_approved_at) && ["REVIEW", "COLLECTED", "PENDING"].includes(r.status);

/** 공개해도 되는 글인가(날짜·허락). 아니면 이유. waitDate: 아직 공개 범위 밖이라 정기 실행이 공개일에 공개 */
export function checkApproved(r: RawRow, today: string): { ok: true } | { ok: false; reason: string; waitDate?: boolean; expired?: boolean } {
    const c = r.content || {};
    if (!approved(r)) return { ok: false, reason: "공개 승인 기록이 없음" };
    if (c.review_bucket === "consent" && !c.consent_confirmed_by_admin && c.review_reason !== "standing_consent")
        return { ok: false, reason: "동의 필요 글 — 허락 확인 기록이 없음" };
    const a = sug(c);
    const st = s(a.date_start), en = s(a.date_end);
    if (!ISO.test(st) || !ISO.test(en)) return { ok: false, reason: "시작일·끝나는 날(YYYY-MM-DD)이 없음" };
    if (en < st) return { ok: false, reason: "끝나는 날이 시작일보다 앞" };
    if (en < today) return { ok: false, reason: "이미 끝난 행사", expired: true };
    // 운영자가 «날짜가 많이 남았지만 지금 공개»를 고른 글(window_ok_by_admin, 2026-12-08 운영자 «날짜가 많이 남았지만 승인»)은 범위를 보지 않는다
    if (st > addDays(today, WINDOW_DAYS) && !c.window_ok_by_admin) return { ok: false, reason: `공개 범위(오늘~${WINDOW_DAYS}일) 밖 — 정기 실행이 공개일에 공개`, waitDate: true };
    if (!s(a.region).trim()) return { ok: false, reason: "지역이 비어 있음 — 정기 실행이 주소로 정해 공개" };
    if (!s(c.title).trim()) return { ok: false, reason: "제목이 없음" };
    return { ok: true };
}

/** 같은 행사로 보이는 공개 행사: 같은 시작일 + 같은 행사 제목(지역이 둘 다 있으면 같아야). notSame: 운영자가 «다른 행사»로 본 id */
export function findDup(title: string, start: string, region: string, events: Ev[], same: Same, notSame: string[] = []): Ev | null {
    if (!title.trim() || !ISO.test(start)) return null;
    return events.find(e => !notSame.includes(e.id) && e.event_date_start === start && same(title, e.title)
        && (!region || !e.region || e.region === region)) || null;
}

// ── 대기함 정리 규칙 (triage_review.py) ─────────────────────────────────────
const tnorm = (t: string) => t.replace(/\[[^\]]*\]|\([^)]*\)|[<>《》〈〉"'‘’“”]/g, "").replace(/[\s·,.:\-_~!?&]/g, "").toLowerCase();
const place = (v: string) => v.replace(/\([^)]*\)|@\S+/g, "").replace(/[^0-9a-zA-Z가-힣]/g, "").toLowerCase().slice(0, 6);
function core(title: string): string {
    const m = /[〈《<「『]([^〉》>」』]+)/.exec(title || "");
    const n = tnorm(m ? m[1] : title);
    return n.length >= 3 ? n : "";
}
const POST = /instagram\.com\/(?:[^/]+\/)?(?:p|reel)\/([^/?#]+)/;

// 이름 낱말 맞춤(triage_review.py _GENERIC·_tokens·_flat·name_in_text, 2026-12-05 0d5f1ad)
const GENERIC = new Set(`공연 전시 전시회 개인전 단체전 초대전 기획전 특별전 콘서트 음악회 연주회 독주회 정기연주회 축제 페스티벌 행사 프로그램
안내 개최 부산 경남 경상남도 부산광역시 함께 우리 오늘 이번 올해 연말 송년 신년 기념 초청 특별 무료 관람 예매 티켓 일시 장소 문의
그리고 있는 하는 열리는 만나는 즐기는 위한 대한 with the and for from live show concert exhibition festival`.split(/\s+/));
export const tokens = (text: string) => new Set((s(text).match(/[가-힣]{2,}|[A-Za-z]{3,}|\d{3,}/g) || []).map(w => w.toLowerCase()).filter(w => !GENERIC.has(w)));
export const flat = (text: string) => s(text).toLowerCase().replace(/[^0-9a-z가-힣]/g, "");

/** 공개 행사 이름의 낱말이 글에 다 들어 있는가(순서·조사 상관없이). strong = 같은 장소·같은 기간 */
export function nameInText(title: string, flatText: string, strong: boolean): boolean {
    const t = [...tokens(title)];
    const hit = t.filter(w => flatText.includes(w));
    const n = hit.reduce((k, w) => k + w.length, 0);
    if (strong) return t.length > 0 && ((hit.length === t.length && n >= 3) || (hit.length >= 2 && n >= 6));
    return t.length >= 2 && hit.length === t.length && n >= 7;
}

/** find_dup: [중복인 행사, 같은 장소·같은 기간인데 이름이 글에 없는 행사(참고 — 중복으로 닫지 않는다)] */
export function triageDup(r: RawRow, events: Ev[]): [Ev | null, Ev | null] {
    const c = r.content || {};
    const a = sug(c);
    const title = s(c.title), st = s(a.date_start), en = ISO.test(s(a.date_end)) ? s(a.date_end) : st;
    const n = tnorm(title);
    if (ISO.test(st) && n) {
        const hit = events.find(e => e.event_date_start === st && tnorm(e.title) && (n.includes(tnorm(e.title)) || tnorm(e.title).includes(n)));
        if (hit) return [hit, null];
    }
    const code = POST.exec(s(r.source_url))?.[1];
    if (code) {
        const hit = events.find(e => [e.original_url, e.insta_post_url].some(u => POST.exec(s(u))?.[1] === code));
        if (hit) return [hit, null];
    }
    if (ISO.test(st) && n) {
        const hit = events.find(e => tnorm(e.title) === n && e.event_date_start && e.event_date_start <= st && st <= (e.event_date_end || e.event_date_start));
        if (hit) return [hit, null];
    }
    const text = tnorm(title + " " + s(c.description));
    const toks = flat(title + " " + s(c.description));
    let same: Ev | null = null;
    const pl = place(s(a.venue));
    if (pl.length >= 3 && ISO.test(st)) {
        const here = events.filter(e => place(s(e.venue)) === pl && e.event_date_start === st && (e.event_date_end || e.event_date_start) === en);
        const named = here.find(e => (core(e.title) && text.includes(core(e.title))) || nameInText(e.title, toks, true));
        if (named) return [named, null];
        same = here[0] || null;
    }
    if (ISO.test(st)) {
        // 장소가 달리 적혔어도: 이 글의 시작일이 공개 행사 기간 안이고 그 행사 이름의 낱말이 글에 다 있으면 중복
        const hit = events.find(e => e.event_date_start && e.event_date_start <= st && st <= (e.event_date_end || e.event_date_start) && nameInText(e.title, toks, false));
        if (hit) return [hit, null];
    }
    return [null, same];
}

/** queue_dups 의 같은 행사: ① 같은 계정 + 기간 겹침(또는 한쪽 날짜 없음) + 이름 낱말 ② 같은 기간·같은 장소 + 이름 낱말 ③ 같은 기간 + 이름 낱말 전부 */
export function queueSame(x: RawRow, y: RawRow): boolean {
    const info = (r: RawRow) => {
        const c = r.content || {}, a = sug(c);
        const st = ISO.test(s(a.date_start)) ? s(a.date_start) : "", en = ISO.test(s(a.date_end)) ? s(a.date_end) : st;
        return { st, en, acc: acc(s(a.account)), pl: place(s(a.venue)), title: s(c.title), fl: flat(s(c.title) + " " + s(c.description)) };
    };
    const p = info(x), q = info(y);
    const both = !!(p.st && q.st);
    if (p.acc && p.acc === q.acc) {
        if (both && (p.st > q.en || q.st > p.en)) return false;
        return nameInText(p.title, q.fl, true) || nameInText(q.title, p.fl, true);
    }
    if (!both || p.st !== q.st || p.en !== q.en) return false;
    const near = p.pl.length >= 3 && p.pl === q.pl;
    return nameInText(p.title, q.fl, near) || nameInText(q.title, p.fl, near);
}

/** queue_dups 의 남길 순서(작을수록 남김): 승인됨 → 공개 후보 → 허락받음 → 허락 물음 → 그 밖, 날짜 있는 글, 본문 긴 글 */
export function queueRank(r: RawRow, bucket?: string): [number, number, number] {
    const c = r.content || {};
    const ask = s(((c.consent_ask || {}) as C).status);
    const b = bucket || s(c.review_bucket);
    return [c.publish_approved_at ? 0 : b === "candidate" ? 1 : ask === "yes" ? 2 : ask === "sent" ? 3 : 4,
        ISO.test(s(sug(c).date_start)) ? 0 : 1, -s(c.description).length];
}
const rankLess = (a: number[], b: number[]) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i]; return false; };

const VENUE_PLACEHOLDERS = new Set(["공연장소", "장소", "행사장소", "전시장소", "미정", "장소미정", "추후공지", "추후안내"]);
const acc = (v: string) => { const x = v.trim().toLowerCase(); return !x || x.startsWith("@") ? x : "@" + x; };

/** 판별이 행사로 본 글의 갈래(classify 의 끝부분) */
export function bucketRule(c: C, standing: Set<string>): { rule: string; bucket: "candidate" | "consent" | "human"; note?: string } {
    const a = sug(c);
    const start = ISO.test(s(a.date_start)) ? s(a.date_start) : "";
    const role = s(a.role).trim().toLowerCase();
    const venue = s(a.venue).trim();
    const hasVenue = !!venue && !VENUE_PLACEHOLDERS.has(venue.replace(/ /g, ""));
    const account = acc(s(a.account));
    if ((role === "artist" || role === "group") && standing.has(account) && start) return { rule: "standing_consent", bucket: "candidate", note: `상시 동의 ${account}` };
    if (role === "artist" || role === "group") return { rule: "small_needs_consent", bucket: "consent" };
    if (role === "official" && start && hasVenue) return { rule: "official_complete", bucket: "candidate" };
    const imageOnly = a.image_only === true || ["true", "1", "yes"].includes(s(a.image_only).trim().toLowerCase());
    const rule = role === "informant" ? "informant" : !start ? "no_date" : imageOnly ? "image_only" : role === "official" ? "no_venue" : "no_role";
    return { rule, bucket: "human" };
}

// ── 판별 저장 (screen_review.py) ─────────────────────────────────────────────
export const SCREEN_CODES = ["not_event", "out_of_region", "ended", "no_poster", "no_date_venue", "other"] as const;
export const CATEGORIES = ["공연", "전시", "축제", "행사", "체험"] as const;
export type ScreenDecision = {
    decision: "event" | "reject" | "duplicate"; reason: string; code: string; dup_of: string;
    title: string; date_start: string; date_end: string; venue: string; region: string; category: string; evidence: string;
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function validateScreen(d: ScreenDecision): string[] {
    const e: string[] = [];
    if (!["event", "reject", "duplicate"].includes(d.decision)) e.push("decision 은 event·reject·duplicate 중 하나");
    if (!d.reason.trim()) e.push("reason 이 비었음");
    if (d.decision === "reject" && !(SCREEN_CODES as readonly string[]).includes(d.code)) e.push(`reject 에는 code(${SCREEN_CODES.join("·")})`);
    if (d.decision === "duplicate" && !UUID.test(d.dup_of)) e.push("duplicate 에는 dup_of(공개 행사 id)");
    if (d.decision !== "event" && [d.title, d.date_start, d.date_end, d.venue, d.region, d.category].some(Boolean)) e.push("칸 고치기는 event 일 때만");
    for (const k of ["date_start", "date_end"] as const) if (d[k] && !ISO.test(d[k])) e.push(`${k} 는 YYYY-MM-DD`);
    if (!!d.date_start !== !!d.date_end) e.push("date_start·date_end 는 함께 넣는다");
    if (d.date_start && d.date_end && d.date_end < d.date_start) e.push("date_end 가 date_start 보다 앞");
    if ((d.date_start || d.venue) && !d.evidence.trim()) e.push("날짜·장소를 넣으면 evidence 필요");
    if (d.category && !(CATEGORIES as readonly string[]).includes(d.category)) e.push(`category 는 ${CATEGORIES.join("·")} 중 하나`);
    return e;
}

export const SCREEN_BY = "claude:screen_api";
const PREFIX = "Claude 판별: ";

/** 판별 결과 하나를 최신 줄에 반영한다 → 새 status·content·결과 이름. 못 하면 status 없이 이유. queue = 판별 대기가 아닌 다른 대기함 글 */
export function applyScreen(d: ScreenDecision, cur: RawRow | null, now: string, today: string, events: Ev[], standing: Set<string>, queue: RawRow[] = []):
    { status?: string; content?: C; result: string } {
    if (!cur || cur.status !== "REVIEW") return { result: "이미 REVIEW 가 아님" };
    const c: C = JSON.parse(JSON.stringify(cur.content || {}));
    if (c.review_bucket !== "screen") return { result: "판별 대기가 아님(그사이 옮겨짐)" };
    const reason = d.reason.trim();
    const rec: C = { decision: d.decision, reason, at: now, by: SCREEN_BY, run: "api" };
    if (d.evidence) rec.evidence = d.evidence;
    if (d.decision === "reject") {
        rec.code = d.code;
        Object.assign(c, {
            screen: rec, rejected_reason_code: d.code, rejected_reason: PREFIX + reason, rejected_comment: reason, rejected_by: SCREEN_BY,
            rejected_at: now, rejected_from: { status: "REVIEW", bucket: "screen", review_reason: c.review_reason ?? null },
        });
        delete c.review_bucket;
        return { status: "REJECTED", content: c, result: "reject" };
    }
    if (d.decision === "duplicate") {
        rec.dup_of = d.dup_of;
        Object.assign(c, { screen: rec, dup_of: d.dup_of, review_reason: "claude_duplicate", review_note: PREFIX + reason });
        delete c.review_bucket;
        return { status: "DUPLICATE", content: c, result: "duplicate" };
    }
    const a: C = { ...sug(c) };
    const changed: Record<string, [unknown, string]> = {};
    if (d.title.trim() && d.title.trim() !== s(c.title)) { changed.title = [c.title ?? null, d.title.trim()]; c.title = d.title.trim(); }
    for (const k of ["date_start", "date_end", "venue", "region", "category"] as const) {
        const v = d[k].trim();
        if (v && v !== s(a[k])) { changed[k] = [a[k] ?? null, v]; a[k] = v; }
    }
    if (d.date_start) a.date_parsed = true;
    c.ai_suggestion = a;
    if (Object.keys(changed).length) rec.changed = changed;
    c.screen = rec;
    delete c.review_bucket; delete c.review_bucket_at;
    const set = (rule: string, bucket: string | null, note?: string) => {
        c.review_reason = rule;
        if (note) c.review_note = note;
        if (bucket) { c.review_bucket = bucket; c.review_bucket_at = now; }
    };
    const st = s(a.date_start), en = s(a.date_end);
    const last = ISO.test(en) ? en : st;
    if (ISO.test(last) && last < today) { set("ended", null); return { status: "EXPIRED", content: c, result: "expired" }; }
    // 같은 장소·같은 기간인데 이름이 글에 없는 행사는 판별(Claude)이 이미 견줬다 — «사람 판단»으로 보내지 않는다(triage 0d5f1ad)
    const [dup] = triageDup({ ...cur, content: c }, events);
    if (dup) { set("published_same", null); c.dup_of = dup.title; return { status: "DUPLICATE", content: c, result: "duplicate" }; }
    const b = bucketRule(c, standing);
    // 대기함 글끼리 같은 행사(queue_dups): 이미 대기함에 있는 글이 남길 순서로 앞서면 이 글을 중복으로 닫는다
    const me: RawRow = { ...cur, content: c };
    const twin = queue.find(q => q.id !== cur.id && queueSame(me, q) && !rankLess(queueRank(me, b.bucket), queueRank(q)));
    if (twin) {
        set("queue_same", null, `대기함의 같은 행사 글과 중복: «${s(twin.content?.title)}» (${twin.id})`);
        c.dup_of = s(twin.content?.title);
        return { status: "DUPLICATE", content: c, result: "duplicate" };
    }
    set(b.rule, b.bucket, b.note);
    return { status: "REVIEW", content: c, result: b.bucket };
}

// ── 공개할 행사 한 줄 (publish_verified.py) ──────────────────────────────────
export function buildEvent(r: RawRow, poster: string, now: string): C {
    const c = r.content || {};
    const a = sug(c);
    const parts = [s(c.description).trim()];
    for (const [label, k] of [["일시", "time"], ["관람료", "price"], ["관람연령", "age"], ["러닝타임", "runtime"], ["출연", "cast"], ["장르", "genre"]] as const)
        if (s(a[k])) parts.push(`${label}: ${s(a[k])}`);
    const price = s(a.price);
    return {
        title: mask(cleanTitle(s(c.title))),
        description: mask(parts.filter(Boolean).join("\n").slice(0, 4000)),
        category: normalizeCategory(s(a.category)) || "행사",
        region: s(a.region).trim(),
        venue: mask(cleanVenue(s(a.venue))),
        event_date_start: s(a.date_start), event_date_end: s(a.date_end),
        price_info: mask(price), is_free: price.includes("무료"),
        poster_image_url: poster,
        source: r.source || "", original_url: r.source_url || "",
        status: "PUBLISHED", published_at: now, raw_post_id: r.id,
    };
}
