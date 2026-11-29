// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/autoJudge.test.mjs
// «자동판단» 서버 판단의 대상 고르기·결과 검사·저장 값(collector/tests/test_auto_judge.py 와 같은 규칙)
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOne, loose, operatorNotes, similar, targets, validateDecision, waiting } from "../autoJudge.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const row = (c, extra = {}) => ({ id: ID, status: "REVIEW", content: c, collected_at: "2026-11-20T00:00:00Z", ...extra });
const sug = { date_start: "2026-12-05", date_end: "2026-12-06", region: "김해", venue: "누리홀" };
const dec = (over = {}) => ({ decision: "publish", reason: "포스터 날짜·장소 확인", date_start: "", date_end: "", evidence: "", official_url: "", ...over });
const NOW = "2026-11-29T10:00:00Z", TODAY = "2026-11-29";

test("대상: 승인 대기 빼고, 자동판단 안 받은 것·갈래 순·오래된 순", () => {
    const rows = [
        { id: "a", status: "REVIEW", content: { review_bucket: "consent" }, collected_at: "1" },
        { id: "b", status: "REVIEW", content: { review_bucket: "candidate", auto_judge: { decision: "hold" } }, collected_at: "0" },
        { id: "c", status: "REVIEW", content: { review_bucket: "human" }, collected_at: "2" },
        { id: "d", status: "REVIEW", content: { review_bucket: "candidate", publish_approved_at: "2026-11-28" }, collected_at: "0" },
        { id: "e", status: "REVIEW", content: { review_bucket: "candidate", publish_approved_at: "2026-11-27", publish_failed_at: "2026-11-28" }, collected_at: "3" },
        { id: "f", status: "REVIEW", content: { review_bucket: "other" }, collected_at: "0" },
    ];
    assert.deepEqual(targets(rows).map(r => r.id), ["e", "c", "a", "b"]);
    assert.equal(waiting({ publish_approved_at: "2026-11-28" }), true);
});

test("운영자 코멘트만 고른다", () => {
    const c = { admin_notes: [{ at: "1", by: "admin@x", text: "행사모음은 빼" }, { at: "2", by: "세션: 수집", text: "정리함" },
        { at: "3", by: "admin@x", text: "[처리] 날짜 고침" }, { at: "4", by: "claude", text: "판단" }, { at: "5", text: "  " }] };
    assert.deepEqual(operatorNotes(c), [{ at: "1", text: "행사모음은 빼" }]);
});

test("결정 모양 검사", () => {
    assert.deepEqual(validateDecision(dec()), []);
    assert.ok(validateDecision(dec({ decision: "maybe" })).length);
    assert.ok(validateDecision(dec({ reason: " " })).length);
    assert.ok(validateDecision(dec({ date_start: "2026-12-05" })).some(e => /함께/.test(e)));
    assert.ok(validateDecision(dec({ date_start: "2026-12-05", date_end: "2026-12-06" })).some(e => /evidence/.test(e)));
    assert.ok(validateDecision(dec({ date_start: "2026-12-06", date_end: "2026-12-05", evidence: "x" })).some(e => /앞/.test(e)));
    assert.ok(validateDecision(dec({ official_url: "javascript:x" })).length);
});

test("저장 값: 공개·동의 필요·날짜 없음·지역 없음·끝남·제외·보류", () => {
    let o = applyOne(dec(), row({ review_bucket: "candidate", ai_suggestion: sug }), "R1", NOW, TODAY);
    assert.equal(o.result, "publish"); assert.equal(o.status, "REVIEW");
    assert.equal(o.content.publish_approved_by, "claude:auto_judge"); assert.equal(o.content.auto_judge.request_id, "R1");
    o = applyOne(dec(), row({ review_bucket: "consent", ai_suggestion: sug }), "R1", NOW, TODAY);
    assert.equal(o.result, "hold"); assert.match(o.note, /동의/); assert.equal(o.content.publish_approved_at, undefined);
    o = applyOne(dec(), row({ review_bucket: "human", ai_suggestion: { region: "김해" } }), "R1", NOW, TODAY);
    assert.equal(o.result, "hold"); assert.match(o.note, /시작일/);
    o = applyOne(dec(), row({ review_bucket: "human", ai_suggestion: { ...sug, region: "" } }), "R1", NOW, TODAY);
    assert.equal(o.result, "hold"); assert.match(o.note, /지역/);
    o = applyOne(dec(), row({ review_bucket: "human", ai_suggestion: { ...sug, date_start: "2026-11-01", date_end: "2026-11-02" } }), "R1", NOW, TODAY);
    assert.equal(o.result, "reject"); assert.equal(o.status, "REJECTED");
    o = applyOne(dec({ date_start: "2026-12-09", date_end: "2026-12-11", evidence: "포스터: 12. 9 ~ 12. 11" }), row({ review_bucket: "human", ai_suggestion: { region: "진주" } }), "R1", NOW, TODAY);
    assert.equal(o.result, "publish"); assert.equal(o.content.ai_suggestion.date_start, "2026-12-09"); assert.equal(o.content.dates_set_by_claude.end, "2026-12-11");
    o = applyOne(dec({ decision: "reject", reason: "서울 공연" }), row({ review_bucket: "consent", publish_approved_at: "x", publish_failed_at: "y" }), "R1", NOW, TODAY);
    assert.equal(o.status, "REJECTED"); assert.equal(o.content.rejected_reason, "Claude 자동판단: 서울 공연"); assert.equal(o.content.publish_approved_at, undefined);
    o = applyOne(dec({ decision: "hold", reason: "장소 없음" }), row({ review_bucket: "human" }), "R1", NOW, TODAY);
    assert.equal(o.result, "hold"); assert.equal(o.status, "REVIEW");
});

test("건너뜀: REVIEW 아님·그사이 승인·같은 요청에서 이미 판단", () => {
    assert.equal(applyOne(dec(), row({}, { status: "PUBLISHED" }), "R1", NOW, TODAY).result, "skipped");
    assert.equal(applyOne(dec(), row({ review_bucket: "human", publish_approved_at: "2026-11-29" }), "R1", NOW, TODAY).result, "skipped");
    assert.equal(applyOne(dec(), row({ review_bucket: "human", auto_judge: { request_id: "R1" } }), "R1", NOW, TODAY).result, "skipped");
    assert.equal(applyOne(dec({ decision: "hold" }), row({ review_bucket: "human", auto_judge: { request_id: "R0" } }), "R1", NOW, TODAY).result, "hold");
});

test("중복 후보 제목 비교(dedupe.loose·similar)", () => {
    assert.equal(similar(loose("[김해] 연극 2026 겨울 이야기"), loose("겨울 이야기")), true);
    assert.equal(similar(loose("한화클래식 2026: A × B"), loose("한화클래식: A x B")), true);
    assert.equal(similar(loose("송년음악회"), loose("신년음악회")), false);
});
