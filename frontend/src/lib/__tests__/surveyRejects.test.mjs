// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/surveyRejects.test.mjs
// 공간 설문 제출 거절 → 운영 현황 경고
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rejectOf, surveyRejectAlerts } from "../surveyRejects.ts";

const row = (o) => ({ day: "2026-12-24", part: 1, code: "unknown_item", item: "c_phone_public", n: 1, first_at: "2026-12-24T01:00:00+00:00", last_at: "2026-12-24T01:00:00+00:00", ...o });

test("거절 까닭과 문항 id 만 뽑는다", () => {
    assert.deepEqual(rejectOf({ message: "unknown_item:c_phone_public", code: "P0001" }), { code: "unknown_item", item: "c_phone_public" });
    assert.deepEqual(rejectOf({ message: "daily_limit", code: "P0001" }), { code: "daily_limit", item: "" });
});

test("정해진 모양이 아닌 글은 보내지 않는다(적은 답이 섞일 수 있다)", () => {
    assert.deepEqual(rejectOf({ message: 'invalid input syntax: "010-1234-5678"', code: "22P02" }), { code: "other", item: "22p02" });
    assert.deepEqual(rejectOf({ message: "<html>502 Bad Gateway</html>" }), { code: "other", item: "" });
});

test("인터넷이 끊긴 것은 거절이 아니다", () => {
    assert.equal(rejectOf({ message: "TypeError: Failed to fetch", code: "" }), null);
    assert.equal(rejectOf({ message: "TypeError: Load failed", code: "" }), null);
    assert.equal(rejectOf({ message: "TypeError: The network connection was lost.", code: "" }), null);
    assert.equal(rejectOf({ message: "AbortError: The operation was aborted.", code: "" }), null);
    assert.equal(rejectOf(null), null);
});

test("같은 문항의 거절은 며칠이든 한 줄로 묶고 문항 글을 붙인다", () => {
    const a = surveyRejectAlerts([row({ day: "2026-12-23", n: 17, last_at: "2026-12-23T18:16:25+00:00" }), row({ n: 4, last_at: "2026-12-24T08:44:52+00:00" }), row({ part: 2, code: "other", item: "57014" })], id => id === "c_phone_public" ? "공개 전화번호" : undefined);
    assert.equal(a.length, 2);
    assert.match(a[0].text, /1부 제출이 최근 7일 동안 21번 거절됐습니다: DB 문항 목록에 없는 문항 — «공개 전화번호»$/);
    assert.equal(a[0].since, "2026-12-24T08:44:52+00:00");
    assert.match(a[1].text, /2부 .*그 밖의 서버 오류 57014$/);
});

test("확인한 뒤 또 거절되면 열쇠가 바뀐다(다시 보인다)", () => {
    const key = (c) => `${c.rule}|${c.target}|${c.since}`;   // lib/alertAcks collectorAlertKey 와 같다
    const before = key(surveyRejectAlerts([row()])[0]);
    assert.equal(before, key(surveyRejectAlerts([row()])[0]));
    assert.notEqual(before, key(surveyRejectAlerts([row({ n: 2, last_at: "2026-12-24T02:00:00+00:00" })])[0]));
});

test("제출 함수가 내는 까닭은 모두 기록 함수의 목록에 있다", () => {
    const dir = new URL("../../../../supabase/migrations/", import.meta.url);
    const read = (f) => readFileSync(new URL(f, dir), "utf8");
    const raised = [...read("20261219190000_venue_survey_v2.sql").matchAll(/RAISE EXCEPTION '([a-z0-9_]+)/g)].map(m => m[1]);
    const known = read("20261224200000_venue_survey_rejects.sql");
    assert.ok(raised.length > 10);
    assert.deepEqual([...new Set(raised)].filter(c => !known.includes(`'${c}'`)), []);
});
