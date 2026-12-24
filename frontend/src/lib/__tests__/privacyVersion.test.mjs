// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/privacyVersion.test.mjs
// 처리방침 시행일 막기 (2026-12-23): 회원 방문 기록(A)은 시행일 당일부터, 안내 띠는 시행일 전날까지
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { POLICY_EFFECTIVE, POLICY_NOTICES, POLICY_REVISED, STAMPS_EFFECTIVE, STAMPS_REVISED, effectiveLabel, kstDay, openNotices, policyNoticeVisible, stampsAccountOpen, usageLogOpen } from "../privacyVersion.ts";

test("한국 날짜: UTC 15시가 넘으면 다음 날", () => {
    assert.equal(kstDay(Date.UTC(2026, 11, 30, 14, 59, 59)), "2026-12-30");
    assert.equal(kstDay(Date.UTC(2026, 11, 30, 15, 0, 0)), "2026-12-31");
});

test("시행일 전에는 회원 방문 기록을 막고 안내 띠를 보인다", () => {
    assert.equal(usageLogOpen("2026-12-30", "2026-12-31"), false);
    assert.equal(policyNoticeVisible("2026-12-30", "2026-12-31"), true);
    assert.equal(usageLogOpen("2026-12-24", "2026-12-31"), false);
});

test("시행일 당일부터 기록을 열고 안내 띠는 사라진다", () => {
    assert.equal(usageLogOpen("2026-12-31", "2026-12-31"), true);
    assert.equal(policyNoticeVisible("2026-12-31", "2026-12-31"), false);
    assert.equal(usageLogOpen("2027-01-15", "2026-12-31"), true);
});

test("날짜 모양이 틀린 시행일이면 기록을 열지 않는다(잘못 고쳐도 기록이 먼저 쌓이지 않게)", () => {
    assert.equal(usageLogOpen("2027-01-01", "12월 31일"), false);
    assert.equal(usageLogOpen("2027-01-01", ""), false);
});

test("상수: 시행일은 새 판을 올리는 날 + 7일 이상", () => {
    const gap = (Date.parse(POLICY_EFFECTIVE) - Date.parse(POLICY_REVISED)) / 86400000;
    assert.ok(gap >= 7, `시행일(${POLICY_EFFECTIVE})이 올리는 날(${POLICY_REVISED})보다 7일 이상 뒤여야 한다`);
});

test("시행일 글자: «12월 31일»", () => {
    assert.equal(effectiveLabel("2026-12-31"), "12월 31일");
    assert.equal(effectiveLabel("2027-01-07"), "1월 7일");
});

test("우표첩 판: 올리는 날 + 7일 이상, 그 전에는 계정에 저장하지 않는다", () => {
    assert.ok((Date.parse(STAMPS_EFFECTIVE) - Date.parse(STAMPS_REVISED)) / 86400000 >= 7);
    assert.equal(stampsAccountOpen("2027-01-01", "2027-01-02"), false);
    assert.equal(stampsAccountOpen("2027-01-02", "2027-01-02"), true);
    assert.equal(stampsAccountOpen("2027-06-01", ""), false);
});

test("우표첩 시행일이 DB 의 stamps_start() 와 같은 날이다", () => {
    const sql = fs.readFileSync(new URL("../../../../supabase/migrations/20261225100000_stamps.sql", import.meta.url), "utf8");
    assert.equal(sql.match(/FUNCTION public\.stamps_start\(\)[\s\S]*?date '(\d{4}-\d{2}-\d{2})'/)?.[1], STAMPS_EFFECTIVE);
});

test("안내 띠: 판마다 시행일 전날까지, 하나를 닫아도 다른 판은 보인다", () => {
    const N = [{ key: "a", effective: "2026-12-31" }, { key: "b", effective: "2027-01-02" }], none = () => false;
    assert.deepEqual(openNotices("2026-12-30", none, N).map(n => n.key), ["a", "b"]);
    assert.deepEqual(openNotices("2026-12-31", none, N).map(n => n.key), ["b"]);
    assert.deepEqual(openNotices("2026-12-30", k => k === "a", N).map(n => n.key), ["b"]);
    assert.deepEqual(openNotices("2027-01-02", none, N), []);
    assert.equal(new Set(POLICY_NOTICES.map(n => n.key)).size, 2);
});
