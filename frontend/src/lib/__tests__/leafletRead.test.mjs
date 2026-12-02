// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/leafletRead.test.mjs
// 리플렛 제출 «이미지 자동인식»(운영자 2026-12-02): 읽은 값은 빈 칸에만, 개인 번호는 옮기지 않음
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyReading, normalizeReading } from "../leafletRead.ts";

const EMPTY = { image_kind: "file", group_name: "", official_url: "", title: "", date_text: "", venue: "", note: "", rights: [false] };
const R = {
    readable: true, title: "밀양이 잇다", date_text: "2026. 12. 5.(토)", time_text: "19:30", venue: "밀양아리랑아트센터",
    organizer: "극단 ○○", price_text: "전석 무료", booking_text: "전화 예매 055-123-4567", multiple_events: false,
};

test("빈 칸만 채우고 사람이 적은 칸은 그대로 둔다", () => {
    const { form, filled } = applyReading({ ...EMPTY, venue: "직접 적은 장소" }, R);
    assert.equal(form.title, "밀양이 잇다");
    assert.equal(form.date_text, "2026. 12. 5.(토) 19:30");
    assert.equal(form.venue, "직접 적은 장소");
    assert.equal(form.group_name, "극단 ○○");
    assert.equal(form.note, "관람료: 전석 무료 · 예매: 전화 예매 055-123-4567");
    assert.deepEqual(filled, ["행사 이름", "날짜·시간", "단체 이름", "더 알려 줄 것"]);
});

test("못 읽은 이미지는 아무것도 바꾸지 않는다", () => {
    const { form, filled } = applyReading(EMPTY, { ...R, readable: false });
    assert.deepEqual(form, EMPTY);
    assert.deepEqual(filled, []);
});

test("여러 행사면 시각을 날짜에 붙이지 않고 알림을 남긴다", () => {
    const { form } = applyReading(EMPTY, { ...R, multiple_events: true });
    assert.equal(form.date_text, "2026. 12. 5.(토)");
    assert.match(form.note, /여러 행사/);
});

test("개인 휴대전화·계좌번호는 지우고 날짜·지역 번호 전화는 둔다", () => {
    const r = normalizeReading({ ...R, booking_text: "문의 010-1234-5678 · 051-123-4567", date_text: "2026-12-05", price_text: "입금 110-123-456789 신한" });
    assert.equal(r.booking_text, "문의 · 051-123-4567");
    assert.equal(r.date_text, "2026-12-05");
    assert.equal(r.price_text, "입금 신한");
    assert.equal(normalizeReading({ title: "x" }), null);
});
