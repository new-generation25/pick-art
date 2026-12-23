// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/egressUsage.test.mjs
// 관리자 «현황 › 전송량»: 주기 끝 예상과 판정
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayTone, elapsedDays, projectByCycle, projectByRecent, readUsage, recentAvgMb, verdictOf } from "../egressUsage.ts";

const cycle = { start: "2026-12-20", egress_gb: 0.658, checked_at: "2026-12-23T09:59:59+09:00" };
const days = [
    { day: "2026-12-19", egress_mb: 900 },
    { day: "2026-12-20", egress_mb: 159.85 },
    { day: "2026-12-21", egress_mb: 260.09 },
    { day: "2026-12-22", egress_mb: 207.61 },
];

test("12/23 아침 숫자로 주기 끝 약 6.7GB — 한도 넘는 속도", () => {
    assert.ok(Math.abs(elapsedDays(cycle) - 3.0417) < 0.001);
    const p = projectByCycle(cycle, 31);
    assert.ok(p > 6.6 && p < 6.8, String(p));
    assert.equal(verdictOf(p, 5), "over");
});

test("최근 평균은 주기 시작 전 날을 빼고, 남은 날만큼 더한다", () => {
    assert.ok(Math.abs(recentAvgMb(days, 3, "2026-12-20") - 209.18) < 0.01);
    assert.ok(Math.abs(recentAvgMb(days, 5, "2026-12-20") - 209.18) < 0.01);   // 12/19(지난 주기)는 빠진다
    const p = projectByRecent(days, cycle, 31, 3);
    assert.ok(Math.abs(p - (0.658 + 0.20918 * (31 - 3.0417))) < 0.001);
    assert.equal(verdictOf(3.2, 5), "in");
    assert.equal(verdictOf(null, 5), "unknown");
});

test("하루 막대: 100MB 아래 · 160MB 아래 · 넘음", () => {
    const meta = { target_mb: 100, daily_quota_mb: 160 };
    assert.deepEqual([90, 100, 160, 161, null].map(x => dayTone(x, meta)), ["good", "near", "near", "over", "none"]);
});

test("자료가 없거나 모양이 틀리면 null", () => {
    assert.equal(readUsage(null), null);
    assert.equal(readUsage({ days: [] }), null);
    assert.deepEqual(readUsage({ meta: { quota_gb: 5 } }).fixes, []);
    assert.equal(projectByCycle(null, 31), null);
});
