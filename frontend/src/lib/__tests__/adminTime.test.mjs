import test from "node:test";
import assert from "node:assert/strict";
import { dayTime, kstDay, md, mdw, weekday } from "../adminTime.ts";

test("시각은 한국 시각 24시간제로 «12/24 10:00»", () => {
    assert.equal(dayTime("2026-12-24T01:00:00Z"), "12/24 10:00");
    assert.equal(dayTime("2026-12-23T15:05:00Z"), "12/24 00:05");   // 자정은 24:05 가 아니라 00:05
    assert.equal(dayTime("2026-12-24T23:30:00+09:00"), "12/24 23:30");
});
test("비었거나 잘못된 값은 빈 글자", () => {
    for (const v of [null, undefined, "", "없음"]) { assert.equal(dayTime(v), ""); assert.equal(md(v), ""); assert.equal(mdw(v), ""); assert.equal(kstDay(v), ""); }
});
test("날짜는 시간대에 밀리지 않는다", () => {
    assert.equal(md("2026-12-24"), "12/24");
    assert.equal(weekday("2026-12-24"), "목");
    assert.equal(mdw("2027-01-02T00:00:00+09:00"), "1/2 (토)");
    assert.equal(kstDay("2026-12-31T15:00:00Z"), "2027-01-01");
});
