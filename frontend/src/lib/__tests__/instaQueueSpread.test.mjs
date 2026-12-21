// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueueSpread.test.mjs
// «긴급순으로 시간 배치하기»·«행사일시로 배치»(운영자 2026-12-21)
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventDayGroups, remain, spreadTimes } from "../instaQueue.ts";

const TODAY = "2026-12-21";
const row = (id, start, end, o = {}) => ({ id, kind: "feed", status: "approved", planned_date: TODAY, planned_time: "11:00", slot: 1, created_at: id, event_start: start, event_end: end, ...o });
const urg = (r) => remain(r.event_start, r.event_end, TODAY)?.key ?? 1e7;
const show = (u) => u.map(x => `${x.id} ${x.planned_date.slice(8)} ${x.planned_time} ${x.slot}`);

// 12/21 12:32 실제 대기열
const REAL = [
    row("라이크", "2026-12-28", "2026-12-28", { slot: 2 }), row("안녕", "2026-12-31", "2026-12-31", { slot: 3 }),
    row("정키", "2027-01-16", "2027-01-16", { slot: 4 }), row("시절", "2026-12-19", "2027-02-21", { slot: 5 }),
    row("시네마", "2026-12-24", "2026-12-24", { slot: 7 }), row("씨네플루", "2026-12-01", "2026-12-26", { slot: 8 }),
    row("상경", "2026-12-22", "2026-12-26", { slot: 1, planned_date: "2026-12-22" }),
];

test("급한 순으로 남은 시각에 나누고, 예약된 14시는 비우고, 올릴 날은 그대로", () => {
    const { updates, left } = spreadTimes(REAL, [{ day: TODAY, hour: 14, kind: "feed" }], urg, TODAY, "12:20");
    assert.deepEqual(show(updates), ["시네마 21 13:00 2", "씨네플루 21 15:00 3", "라이크 21 16:00 4", "안녕 21 18:00 5", "정키 21 19:00 7", "시절 21 20:00 8", "상경 22 10:00 1"]);
    assert.deepEqual(left, []);
});

test("지금부터 30분 안의 시각은 쓰지 않는다", () => {
    assert.equal(spreadTimes([REAL[0]], [], urg, TODAY, "12:30").updates[0].planned_time, "13:00");
    assert.equal(spreadTimes([REAL[0]], [], urg, TODAY, "12:31").updates[0].planned_time, "14:00");
    assert.equal(spreadTimes([REAL[0]], [], urg, TODAY, "07:00").updates[0].planned_time, "10:00");
});

test("남은 시각보다 카드가 많으면 급한 순을 지키며 겹치고, 남은 시각이 없거나 지난 날이면 그대로 둔다", () => {
    const six = REAL.slice(0, 6);
    assert.deepEqual(spreadTimes(six, [], urg, TODAY, "19:10").updates.map(u => u.planned_time), ["20:00", "20:00", "20:00", "21:00", "21:00", "21:00"]);
    const late = spreadTimes([...REAL, row("어제", "2026-12-25", null, { planned_date: "2026-12-20" })], [], urg, TODAY, "20:31");
    assert.deepEqual(show(late.updates), ["상경 22 10:00 1"]);
    assert.equal(late.left.length, 7);
});

test("그날 시각이 다 차 있으면 겹쳐서라도 매기고, 스토리는 피드 시각과 따로 센다", () => {
    const busy = [{ day: TODAY, hour: 21, kind: "feed" }];
    assert.equal(spreadTimes([REAL[0]], busy, urg, TODAY, "20:00").updates[0].planned_time, "21:00");
    const s = spreadTimes([row("s", "2026-12-28", null, { kind: "story", slot: null })], [{ day: TODAY, hour: 10, kind: "feed" }], urg, TODAY, "08:00");
    assert.deepEqual(show(s.updates), ["s 21 10:00 1"]);
});

test("행사일시 순: 하고 있는 것(끝나는 날 순) → 시작일별 → 끝남 → 날짜 없음", () => {
    const g = eventDayGroups([...REAL, row("끝", "2026-12-01", "2026-12-02"), row("무", null, null)], r => ({ start: r.event_start, end: r.event_end }), TODAY);
    assert.deepEqual(g.map(x => `${x.key}:${x.items.map(i => i.id).join(",")}`),
        ["ongoing:씨네플루,시절", "2026-12-22:상경", "2026-12-24:시네마", "2026-12-28:라이크", "2026-12-31:안녕", "2027-01-16:정키", "ended:끝", "none:무"]);
});
