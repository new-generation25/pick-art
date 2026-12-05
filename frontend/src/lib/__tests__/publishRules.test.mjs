// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/publishRules.test.mjs
// specs/031: 공개 승인 즉시 공개·서버 판별 규칙이 정기 실행(Python)과 같은 판정을 내는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyScreen, bucketRule, buildEvent, checkApproved, cleanTitle, cleanVenue, findDup, triageDup, validateScreen } from "../publishRules.ts";
import { sameEvent } from "../dupRules.ts";

const TODAY = "2026-12-05";
const row = (c = {}, a = {}, extra = {}) => ({
    id: "r1", status: "REVIEW", source: "인스타그램", source_url: "https://www.instagram.com/p/ABC/",
    content: { title: "겨울 음악회", description: "본문", publish_approved_at: "2026-12-05T01:00:00Z", review_bucket: "candidate",
        ai_suggestion: { date_start: "2026-12-20", date_end: "2026-12-20", region: "김해", venue: "문화의전당 [김해]", ...a }, ...c },
    image_urls: ["https://x.supabase.co/storage/v1/object/public/posters/a.webp"], ...extra,
});

test("제목·장소 노출 규칙(title_rules.py 와 같은 사례)", () => {
    assert.equal(cleanTitle("노인의 꿈 [밀양]"), "노인의 꿈");
    assert.equal(cleanTitle("연극 [더 드레서]"), "연극 [더 드레서]");
    assert.equal(cleanTitle("무명전설 전국투어 콘서트 [부산 (앵콜) ]"), "무명전설 전국투어 콘서트 (앵콜)");
    assert.equal(cleanTitle("「저승할망」상연"), "「저승할망」");
    assert.equal(cleanTitle("여전히 찬란하게(오후7시)"), "여전히 찬란하게");
    assert.equal(cleanTitle("「광안리 M 드론×레이저쇼」 11월 공연 프로그램 안내"), "「광안리 M 드론×레이저쇼」");
    assert.equal(cleanTitle("정기공연"), "정기공연");
    assert.equal(cleanVenue("킨키[부산] (킨키 [부산])"), "킨키");
    assert.equal(cleanVenue("신세계 문화홀 [센텀시티]"), "신세계 문화홀");
});

test("공개 검사: 승인·허락·날짜·범위·지역", () => {
    assert.equal(checkApproved(row(), TODAY).ok, true);
    assert.match(checkApproved(row({ publish_approved_at: undefined }), TODAY).reason, /승인/);
    assert.match(checkApproved(row({ review_bucket: "consent" }), TODAY).reason, /허락/);
    assert.equal(checkApproved(row({ review_bucket: "consent", consent_confirmed_by_admin: { at: "x" } }), TODAY).ok, true);
    assert.equal(checkApproved(row({}, { date_end: "2026-12-01", date_start: "2026-12-01" }), TODAY).expired, true);
    assert.equal(checkApproved(row({}, { date_start: "2027-03-01", date_end: "2027-03-02" }), TODAY).waitDate, true);
    assert.match(checkApproved(row({}, { region: "" }), TODAY).reason, /지역/);
    assert.match(checkApproved(row({}, { date_start: "" }), TODAY).reason, /시작일/);
    assert.equal(checkApproved({ ...row(), status: "COLLECTED" }, TODAY).ok, true);
});

test("중복: 같은 시작일·같은 행사 제목, 운영자가 다르다고 본 행사는 뺀다", () => {
    const evs = [{ id: "e1", title: "연극 <겨울 음악회> [김해]", event_date_start: "2026-12-20", event_date_end: "2026-12-20", region: "김해" },
        { id: "e2", title: "겨울 음악회", event_date_start: "2026-12-21", event_date_end: "2026-12-21", region: "김해" }];
    assert.equal(findDup("겨울 음악회", "2026-12-20", "김해", evs, sameEvent)?.id, "e1");
    assert.equal(findDup("겨울 음악회", "2026-12-20", "김해", evs, sameEvent, ["e1"]), null);
    assert.equal(findDup("겨울 음악회", "2026-12-20", "창원", evs, sameEvent), null);
});

test("대기함 정리 중복·같은 장소 기간(find_dup)", () => {
    const ev = (o) => ({ id: "e", title: "", event_date_start: "2026-12-20", event_date_end: "2026-12-20", venue: "", ...o });
    assert.equal(triageDup(row(), [ev({ title: "겨울 음악회 2026" })])[0]?.title, "겨울 음악회 2026");
    assert.equal(triageDup(row(), [ev({ title: "다른 공연", original_url: "https://www.instagram.com/p/ABC/" })])[0]?.title, "다른 공연");
    const spot = triageDup(row({ title: "12월 공연" }, { venue: "김해문화의전당 마루홀" }), [ev({ title: "송년 콘서트", venue: "김해문화의전당" })]);
    assert.equal(spot[0], null); assert.equal(spot[1]?.title, "송년 콘서트");
    const named = triageDup(row({ title: "12월 공연", description: "〈송년 콘서트〉에 초대합니다" }, { venue: "김해문화의전당" }), [ev({ title: "〈송년 콘서트〉", venue: "김해문화의전당" })]);
    assert.equal(named[0]?.title, "〈송년 콘서트〉");
});

test("갈래 규칙(classify 끝부분)", () => {
    const st = new Set(["@good"]);
    assert.equal(bucketRule({ ai_suggestion: { role: "artist", account: "good", date_start: "2026-12-20" } }, st).bucket, "candidate");
    assert.equal(bucketRule({ ai_suggestion: { role: "group", account: "x" } }, st).bucket, "consent");
    assert.equal(bucketRule({ ai_suggestion: { role: "official", date_start: "2026-12-20", venue: "홀" } }, st).bucket, "candidate");
    assert.equal(bucketRule({ ai_suggestion: { role: "official", date_start: "2026-12-20", venue: "장소" } }, st).rule, "no_venue");
    assert.equal(bucketRule({ ai_suggestion: { role: "informant" } }, st).rule, "informant");
});

const D = (o) => ({ decision: "event", reason: "행사", code: "", dup_of: "", title: "", date_start: "", date_end: "", venue: "", region: "", category: "", evidence: "", ...o });

test("판별 저장 검사(screen_review.validate)", () => {
    assert.deepEqual(validateScreen(D()), []);
    assert.ok(validateScreen(D({ decision: "reject" })).some(x => x.includes("code")));
    assert.ok(validateScreen(D({ decision: "duplicate", dup_of: "x" })).some(x => x.includes("dup_of")));
    assert.ok(validateScreen(D({ decision: "reject", code: "other", title: "x" })).some(x => x.includes("event 일 때만")));
    assert.ok(validateScreen(D({ date_start: "2026-12-01" })).some(x => x.includes("함께")));
    assert.ok(validateScreen(D({ venue: "홀" })).some(x => x.includes("evidence")));
    assert.ok(validateScreen(D({ category: "교육" })).some(x => x.includes("category")));
});

test("판별 반영(screen_review.apply_one)", () => {
    const cur = (c = {}, a = {}) => ({ ...row({ review_bucket: "screen", publish_approved_at: undefined, ...c }, { role: "official", ...a }) });
    const now = "2026-12-05T02:00:00Z";
    let o = applyScreen(D({ decision: "reject", code: "not_event", reason: "강연" }), cur(), now, TODAY, [], new Set());
    assert.equal(o.status, "REJECTED"); assert.equal(o.content.rejected_reason_code, "not_event"); assert.equal(o.content.review_bucket, undefined);
    o = applyScreen(D({ title: "베토벤 9번", venue: "마루홀", evidence: "📍 마루홀" }), cur(), now, TODAY, [], new Set());
    assert.equal(o.status, "REVIEW"); assert.equal(o.content.review_bucket, "candidate"); assert.equal(o.content.title, "베토벤 9번");
    assert.deepEqual(o.content.screen.changed.venue, ["문화의전당 [김해]", "마루홀"]);
    o = applyScreen(D({ date_start: "2026-11-01", date_end: "2026-11-02", evidence: "포스터" }), cur(), now, TODAY, [], new Set());
    assert.equal(o.status, "EXPIRED");
    o = applyScreen(D(), cur(), now, TODAY, [{ id: "e", title: "겨울 음악회", event_date_start: "2026-12-20", event_date_end: "2026-12-20" }], new Set());
    assert.equal(o.status, "DUPLICATE");
    assert.equal(applyScreen(D(), cur({ review_bucket: "human" }), now, TODAY, [], new Set()).status, undefined);
});

test("공개할 행사 한 줄", () => {
    const e = buildEvent(row({ title: "노인의 꿈 [밀양]" }, { price: "무료", time: "19:30", category: "체험·교육" }), "https://p/a.webp", "now");
    assert.equal(e.title, "노인의 꿈"); assert.equal(e.venue, "문화의전당"); assert.equal(e.category, "체험");
    assert.equal(e.is_free, true); assert.equal(e.raw_post_id, "r1"); assert.match(e.description, /일시: 19:30/);
    assert.match(buildEvent(row({ description: "문의 010-1234-5678" }), "p", "n").description, /개인 연락처/);
});
