// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueueReschedule.test.mjs
// «예약 수정»을 요청한 뒤 PC 가 시작하기 전에 다시 고치기(운영자 2026-12-26 «예약을 등록 한 이후(아직 반영전) 다시 수정이 안되는데 수정되도록 고쳐»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextRescheduleSlot, rescheduleLock, rescheduleWhy } from "../instaQueue.ts";

const now = Date.parse("2026-12-26T13:00:00+09:00");
const at = (d, h) => `2026-12-${d}T${h}:00:00+09:00`;
const why = (target, booked, asked) => rescheduleWhy(target, booked, asked, now, 20);

test("요청해 둔 시각이 있어도 다른 시각으로 다시 고칠 수 있다", () => {
    assert.equal(why(at(28, 15), at(26, 15), at(27, 15)), "");
    assert.equal(why(at(27, 15), at(26, 15), null), "");
});
test("같은 시각은 까닭을 알린다", () => {
    assert.match(why(at(27, 15), at(26, 15), at(27, 15)), /이미 요청한 시각/);
    assert.match(why(at(26, 15), at(26, 15), at(27, 15)), /요청 취소/);
    assert.equal(why(at(26, 15), at(26, 15), null), "지금 예약 시각과 같습니다");
    assert.match(why("2026-12-27T06:00:00+00:00", at(26, 15), at(27, 15)), /이미 요청한 시각/);   // DB 는 UTC 로 준다
});
test("20분 안이거나 지난 시각은 막는다", () => {
    assert.match(why(at(27, 15), "2026-12-26T13:10:00+09:00", null), /20분 안이라 바꿀 수 없습니다/);
    assert.match(why(at(26, 11), at(26, 15), at(27, 15)), /지났습니다/);
});

// 예약 시각이 지난 것(운영자 2026-12-26 «인스타 예약시간이 지난 것도 예약을 수정할수 있도록 수정해»)
test("시각이 지난 예약도 새 시각으로 고칠 수 있다", () => {
    assert.equal(why(at(27, 15), at(26, 11), null), "");
    assert.equal(why(at(27, 15), at(25, 20), at(27, 11)), "");
});
test("올라가기 20분 전부터 10분 뒤까지는 잠근다", () => {
    const lock = m => rescheduleLock(`2026-12-26T${m}:00+09:00`, now, 20);
    assert.match(lock("13:19"), /20분 안/);
    assert.match(lock("13:00"), /올라가는 중/);
    assert.match(lock("12:51"), /올라가는 중/);
    assert.equal(lock("12:50"), "");
    assert.equal(lock("13:20"), "");
});
test("행사가 끝난 날 뒤로는 고를 수 없다", () => {
    assert.match(rescheduleWhy(at(28, 10), at(26, 11), null, now, 20, "2026-12-27"), /12\/27\) 뒤/);
    assert.equal(rescheduleWhy(at(27, 21), at(26, 11), null, now, 20, "2026-12-27"), "");
});
test("처음 보여 줄 새 시각", () => {
    const next = iso => nextRescheduleSlot(Date.parse(iso), 20, 10, 21);
    assert.deepEqual(next("2026-12-26T13:07:00+09:00"), { date: "2026-12-26", hour: 14 });
    assert.deepEqual(next("2026-12-26T13:50:00+09:00"), { date: "2026-12-26", hour: 15 });
    assert.deepEqual(next("2026-12-26T07:00:00+09:00"), { date: "2026-12-26", hour: 10 });
    assert.deepEqual(next("2026-12-26T21:00:00+09:00"), { date: "2026-12-27", hour: 10 });
    assert.deepEqual(next("2026-12-26T23:50:00+09:00"), { date: "2026-12-27", hour: 10 });
});
