// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/feedOrderToday.test.mjs
// 기간 «오늘»: 오늘 열린 행사는 기간이 길어도 «오늘» 묶음 (운영자 2026-12-07)
import { test } from "node:test";
import assert from "node:assert/strict";
import { orderFeed } from "../feedOrder.ts";

const T = "2026-12-07";
const ev = (id, s, e) => ({ id, event_date_start: s, event_date_end: e, poster_image_url: "p" });
const rows = [
    ev("short", "2026-12-06", "2026-12-08"),
    ev("long", "2026-10-01", "2027-01-31"),
    ev("longSoon", "2026-11-01", "2026-12-10"),
    ev("longLater", "2026-12-20", "2027-03-01"),
    ev("week", "2026-12-09", "2026-12-09"),
];
const keys = (out) => Object.fromEntries(out.map(s => [s.key, s.items.map(x => x.id)]));

test("기본: 32일 넘는 행사는 «상시·장기»", () => {
    const k = keys(orderFeed(rows, T));
    assert.deepEqual(k.today, ["short"]);
    assert.deepEqual(k.long, ["longSoon", "long", "longLater"]);
});

test("openToday: 오늘 열린 긴 행사도 «오늘», 끝나는 날 가까운 순 · 아직 시작 안 한 긴 행사는 그대로", () => {
    const k = keys(orderFeed(rows, T, { openToday: true }));
    assert.deepEqual(k.today, ["short", "longSoon", "long"]);
    assert.deepEqual(k.long, ["longLater"]);
    assert.deepEqual(k.week, ["week"]);
});
