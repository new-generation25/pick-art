// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueueSpread.test.mjs
// «긴급순으로 시간 배치하기»·«행사일시로 배치»(운영자 2026-12-21)
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventDayGroups, spreadTimes, urgencyKey } from "../instaQueue.ts";

const TODAY = "2026-12-21";
const row = (id, start, end, o = {}) => ({ id, kind: "feed", status: "approved", planned_date: TODAY, planned_time: "11:00", slot: 1, created_at: id, event_start: start, event_end: end, ...o });
const urg = (r) => urgencyKey(r.event_start, r.event_end, TODAY);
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
    assert.deepEqual(show(updates), ["시네마 21 16:00 1", "씨네플루 21 18:00 2", "상경 21 20:00 3", "라이크 22 10:00 1", "안녕 22 12:00 2", "정키 22 14:00 3", "시절 22 16:00 4"]);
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
    // 이날로 정해 둔 카드가 더 미룰 수 없으면 상한을 넘어도 이날
    const late = row("끝", "2026-12-22", null, { planned_date: "2026-12-22" });
    assert.deepEqual(show(run([late], [], "12:00", [late, { ...same, planned_date: "2026-12-22" }, ...full]).updates).length, 1);
});

test("급한 순은 끝나는 날이 먼저, 같으면 시작이 빠른 것. 뒤로 적어 둔 날도 급하면 앞으로 당긴다(운영자 12/25)", () => {
    const k = (s, e) => urgencyKey(s, e, TODAY);
    assert.ok(k("2026-12-28", "2026-12-28") < k("2026-12-22", "2027-01-10"));   // 내일 시작해 오래 하는 전시보다 28일 하루 공연이 급하다
    assert.ok(k("2026-12-01", "2026-12-28") < k("2026-12-28", null));
    assert.ok(k("2027-06-01", "2027-06-02") < k("2026-12-01", "2026-12-20") && k("2026-12-01", "2026-12-20") < k(null, null));
    const far = row("급함", "2026-12-26", null, { planned_date: "2026-12-25" }), near = row("느긋", "2026-12-20", "2027-01-20");
    assert.deepEqual(show(run([near, far], [], "08:00").updates), ["급함 21 10:00 1", "느긋 21 12:00 2"]);
    const a = row("가", "2026-12-30", null, { source_account: "x" }), b = row("나", "2027-01-20", null, { source_account: "@X" });
    assert.deepEqual(show(run([b, a], [], "08:00").updates), ["가 21 10:00 1", "나 28 10:00 1"]);
});

test("자리를 못 찾아 그대로 둔 카드의 시각은 비켜 간다. 시작일을 모르면 같은 날 끝나는 것 가운데 앞(PC 와 같게)", () => {
    const posted = row("전", "2026-12-20", null, { status: "posted", planned_date: "2026-12-19", posted_at: "2026-12-19T03:00:00Z", source_account: "x" });
    const stuck = row("막힘", "2026-12-24", null, { planned_date: "2026-12-22", planned_time: "10:00", source_account: "x" });
    const many = Array.from({ length: 8 }, (_, i) => row(`n${i}`, "2027-01-10", null));
    const { updates, left } = run([stuck, ...many], [], "08:00", [posted, stuck, ...many]);
    assert.deepEqual(left.map(r => r.id), ["막힘"]);
    assert.equal(updates.length, 8);
    assert.ok(updates.every(u => u.planned_date !== "2026-12-22" || Number(u.planned_time.slice(0, 2)) >= 12), "22일 10시 옆에 놓지 않는다");
    assert.ok(urgencyKey(null, "2026-12-30", TODAY) < urgencyKey("2026-12-27", "2026-12-30", TODAY));
});

test("끝난 행사 카드는 자리를 막지 않고, 그대로 둔 카드와 «n번째»가 겹치지 않는다", () => {
    const over = row("끝남", "2026-12-20", null, { planned_date: TODAY, planned_time: "21:00" });
    const last = row("오늘", TODAY, null, { planned_date: TODAY, planned_time: "11:00" });
    const r = run([over, last], [], "20:00", [over, last]);
    assert.deepEqual([r.updates.map(u => [u.id, u.planned_time]), r.left.map(x => x.id)], [[["오늘", "21:00"]], ["끝남"]]);
    const posted = row("전", "2026-12-20", null, { status: "posted", planned_date: "2026-12-20", posted_at: "2026-12-20T03:00:00Z", source_account: "x" });
    const stuck = row("막힘", "2026-12-24", null, { planned_date: TODAY, planned_time: "11:00", slot: 1, source_account: "x" });
    const a = row("가", "2027-01-10", null), b = row("나", "2027-01-10", null);
    const { updates } = run([stuck, a, b], [], "08:00", [posted, stuck, a, b]);
    assert.ok(updates.filter(u => u.planned_date === TODAY).every(u => u.slot !== 1));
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
