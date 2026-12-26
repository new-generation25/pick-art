// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueueReschedule.test.mjs
// «예약 수정»을 요청한 뒤 PC 가 시작하기 전에 다시 고치기(운영자 2026-12-26 «예약을 등록 한 이후(아직 반영전) 다시 수정이 안되는데 수정되도록 고쳐»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { rescheduleWhy } from "../instaQueue.ts";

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
