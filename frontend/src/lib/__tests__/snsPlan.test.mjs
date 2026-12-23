// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/snsPlan.test.mjs
// 관리자 «SNS 관리» 쓰레드·유튜브 보기: 자료 읽기와 예정/지난 나누기 (2026-12-23)
import { test } from "node:test";
import assert from "node:assert/strict";
import { kstNow, readThreads, readYoutube, splitByTime, whenLabel } from "../snsPlan.ts";

test("빈 자료나 모양이 다른 자료도 빈 값으로 읽는다", () => {
    assert.deepEqual(readThreads(null), { profile: "", manage: "", posts: [], drafts: [], account: [], results: [] });
    assert.deepEqual(readYoutube({ posts: "x" }).posts, []);
    assert.equal(readThreads({ account: { items: [{ label: "30일 조회", value: "1" }] } }).account.length, 1);
});

test("오늘부터 예정은 날짜·시각 순, 지난 것은 최근 것이 앞, 날짜 없는 것은 예정 맨 뒤", () => {
    const posts = [{ date: "2026-12-25", time: "19:00" }, { date: "2026-12-23", time: "12:00" }, { date: "2026-12-23", time: "20:00" },
        { date: null }, { date: "2026-12-20", time: "19:00" }];
    const { upcoming, past } = splitByTime(posts, "2026-12-23 18:30");
    assert.deepEqual(upcoming.map(p => p.date && `${p.date} ${p.time}`), ["2026-12-23 20:00", "2026-12-25 19:00", null]);
    assert.deepEqual(past.map(p => `${p.date} ${p.time}`), ["2026-12-23 12:00", "2026-12-20 19:00"]);
});

test("한국 시각과 날짜 표시", () => {
    assert.equal(kstNow(Date.UTC(2026, 11, 23, 9, 30)), "2026-12-23 18:30");
    assert.equal(whenLabel({ date: "2026-12-25", time: "19:00" }), "12/25(금) 19:00");
    assert.equal(whenLabel({ date: null }), "날짜 미정");
});
