// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/trendModes.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { toCumulative, toDaily } from "../trendModes.ts";

const P = (vs) => vs.map((v, i) => ({ day: `2026-12-0${i + 1}`, v }));

test("누적 → 날짜별: 새 신청이 없는 날은 0으로 보인다", () => {
    assert.deepEqual(toDaily(P([10, 12, 12, 15])).map(p => p.v), [null, 2, 0, 3]);
});
test("누적 → 날짜별: 빈 날 다음 날도 비운다", () => {
    assert.deepEqual(toDaily(P([10, null, 12])).map(p => p.v), [null, null, null]);
});
test("수준 값 → 전날 대비(줄어들면 음수)", () => {
    assert.deepEqual(toDaily(P([50, 47])).map(p => p.v), [null, -3]);
});
test("날짜별 → 누적: 빈 날은 비우고 더하지 않는다", () => {
    assert.deepEqual(toCumulative(P([1, 0, null, 2])).map(p => p.v), [1, 1, null, 3]);
});
