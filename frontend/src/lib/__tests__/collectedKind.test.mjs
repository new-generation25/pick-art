import test from "node:test";
import assert from "node:assert/strict";
import { holdOf, kindOf, needsHuman, POSTER_HOLDS } from "../collectedKind.ts";

const today = "2026-12-24";
const post = (s, reason, extra = {}, image_urls = []) => ({ image_urls, content: { ai_suggestion: { date_start: s, date_end: s }, publish_hold: reason ? { reason } : undefined, ...extra } });
const human = p => needsHuman(kindOf(p, today));

test("60일 뒤 행사는 포스터가 아직 없어도 사람 판단에 올리지 않는다", () => {
    for (const r of POSTER_HOLDS) {
        assert.equal(kindOf(post("2027-03-05", r), today), "unchecked");
        assert.equal(kindOf(post("2027-02-22", r), today), "poster");   // 60일째 되는 날까지는 범위 안
        assert.equal(kindOf(post("2027-02-23", r), today), "unchecked");
    }
});
test("60일 안 행사에 포스터가 없으면 사람 판단에 남는다", () => {
    assert.equal(kindOf(post("2027-01-17", "no_poster"), today), "poster");
    assert.ok(human(post("2027-01-17", "no_poster")));
});
test("운영자가 승인한 60일 뒤 행사가 포스터에 걸리면 보인다", () => {
    assert.equal(kindOf(post("2027-03-05", "no_poster", { publish_approved_at: "2026-12-24T01:00:00Z" }), today), "poster");
});
test("예전 기준은 그대로", () => {
    assert.equal(kindOf(post("2027-03-05", "paused_source"), today), "unchecked");
    assert.equal(kindOf(post("2027-01-05", "paused_source"), today), "poster");
    assert.equal(kindOf(post("2027-01-05", "paused_source", {}, ["https://x/y.jpg"]), today), "stuck");
    assert.equal(kindOf(post("2027-03-05", "link_failed"), today), "stuck");
    assert.equal(kindOf(post("2027-03-05", null), today), "unchecked");
    assert.equal(kindOf(post("2027-04-15", "ready_waiting_date"), today), "ready");
    assert.equal(kindOf(post("2026-12-20", "no_poster"), today), "ended");
    assert.equal(kindOf(post("", "no_poster"), today), "nodate");
});
test("검사 뒤에 포스터를 받아 붙인 글은 «포스터 없음»이 아니라 승인할 수 있는 자리에 둔다", () => {
    const p = (fetchAt, imgs) => ({ image_urls: imgs, content: { ai_suggestion: { date_start: "2026-12-11", date_end: "2026-12-30" },
        publish_hold: { reason: "no_poster", at: "2026-12-24T08:07:34Z" }, poster_fetch: { result: "ok", at: fetchAt } } });
    assert.equal(kindOf(p("2026-12-24T08:08:24Z", ["https://x/y.webp"]), today), "stuck");
    assert.equal(kindOf(p("2026-12-24T08:08:24Z", []), today), "poster");
    assert.equal(kindOf(p("2026-12-23T08:08:24Z", ["https://x/y.webp"]), today), "poster");   // 그 그림을 보고도 «포스터 없음»이면 그대로
});
test("접속하지 않는 사이트의 글은 수집기 설명 대신 포스터가 있는지만 덧붙인다", () => {
    const p = imgs => ({ image_urls: imgs, content: { publish_hold: { reason: "paused_source", detail: "쉬는 출처(busandabom.net) — 다시 읽기 시작하면 검증", at: "t" } } });
    assert.deepEqual(holdOf(p(["https://x/y.webp"])), { reason: "paused_source", detail: "포스터는 받아 둠", at: "t" });
    assert.equal(holdOf(p([])).detail, undefined);
});
