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

const endOf = (r) => r.event_end || r.event_start;
const run = (t, busy, now, rows = t) => spreadTimes(t, rows, busy, urg, endOf, TODAY, now);
const at = (h, m = 0, day = TODAY, kind = "feed") => ({ day, min: h * 60 + m, kind });

test("12/21 실제 대기열: 14시 예약을 비켜 2시간 간격, 넘치면 덜 급한 것이 다음 날로", () => {
    const { updates, left } = run(REAL, [at(14)], "12:43");
    assert.deepEqual(show(updates), ["시네마 21 16:00 1", "씨네플루 21 18:00 2", "라이크 21 20:00 3", "상경 22 10:00 1", "안녕 22 12:00 2", "정키 22 14:00 3", "시절 22 16:00 4"]);
    assert.deepEqual(left, []);
});

test("방금 올린 것과도 2시간(±10분) 띄우고, 지금부터 30분 안은 쓰지 않는다", () => {
    const one = [REAL[0]];
    assert.equal(run(one, [at(13, 5)], "13:12").updates[0].planned_time, "15:00");
    assert.equal(run(one, [at(13, 20)], "13:25").updates[0].planned_time, "16:00");
    assert.equal(run(one, [], "12:30").updates[0].planned_time, "13:00");
    assert.equal(run(one, [], "12:31").updates[0].planned_time, "14:00");
    assert.equal(run(one, [], "07:00").updates[0].planned_time, "10:00");
});

test("오늘 끝나는 행사는 한 시간 간격이라도 오늘, 자리가 아예 없으면 그대로 둔다", () => {
    const last = row("끝날", "2026-12-21", "2026-12-21");
    assert.deepEqual(show(run([last], [at(17), at(19), at(21)], "17:20").updates), ["끝날 21 18:00 1"]);
    const none = run([last], [], "20:45");
    assert.deepEqual(none.updates, []);
    assert.equal(none.left.length, 1);
});

test("지난 날로 잡힌 줄은 오늘부터 다시, 다음 날로 넘길 때 하루 8건·같은 출처 7일을 지킨다", () => {
    assert.deepEqual(show(run([{ ...REAL[0], planned_date: "2026-12-20" }], [], "12:00").updates), ["라이크 21 13:00 1"]);
    const full = Array.from({ length: 8 }, (_, i) => row(`f${i}`, "2027-01-30", null, { planned_date: "2026-12-22", status: "queued", slot: i + 1 }));
    assert.deepEqual(show(run([REAL[0]], [], "22:00", [REAL[0], ...full]).updates), ["라이크 23 10:00 1"]);
    const mine = { ...REAL[0], source_account: "@a" }, same = row("같", "2027-01-30", null, { planned_date: "2026-12-24", source_account: "a" });
    assert.deepEqual(run([mine], [], "22:00", [mine, same]).updates, []);
});

test("스토리는 피드 시각과 따로 센다. 번호는 그날 남의 번호를 비킨다", () => {
    const s = row("s", "2026-12-28", null, { kind: "story", slot: null });
    assert.deepEqual(show(run([s], [at(10)], "08:00").updates), ["s 21 10:00 1"]);
    const other = row("o", "2026-12-28", null, { status: "queued", slot: 1 });
    assert.deepEqual(show(run([REAL[0]], [], "08:00", [REAL[0], other]).updates), ["라이크 21 10:00 2"]);
});

test("행사일시 순: 하고 있는 것(끝나는 날 순) → 시작일별 → 끝남 → 날짜 없음", () => {
    const g = eventDayGroups([...REAL, row("끝", "2026-12-01", "2026-12-02"), row("무", null, null)], r => ({ start: r.event_start, end: r.event_end }), TODAY);
    assert.deepEqual(g.map(x => `${x.key}:${x.items.map(i => i.id).join(",")}`),
        ["ongoing:씨네플루,시절", "2026-12-22:상경", "2026-12-24:시네마", "2026-12-28:라이크", "2026-12-31:안녕", "2027-01-16:정키", "ended:끝", "none:무"]);
});
