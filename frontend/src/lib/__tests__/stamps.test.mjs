// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/stamps.test.mjs
// 우표첩 규칙 (specs/035)
import { test } from "node:test";
import assert from "node:assert/strict";
import { INK, addStamp, albumOf, askTitle, dayButtons, editStamp, firstYear, isDay, mixFound, needsLogin, parseLive, pictureOf, readStamps, searchWords, sheets, shortVenue, stampKey, stampRange, stampYears, visibleTo, yearCard } from "../stamps.ts";

const EV = "c059d6ee-1111-4111-8111-111111111111";
const S = (o = {}) => ({ id: "s1", eventId: EV, title: "겨울 연극", venue: "작은극장", day: "2026-12-20", who: null, note: "", at: 1, thumb: "https://x/p.webp", venueId: null, start: "2026-12-20", end: "2026-12-21", ...o });

test("시작 전 행사와 날짜 없는 행사에는 붙일 수 없다", () => {
    assert.equal(stampRange({ start: "2026-12-25", end: "2026-12-26" }, "2026-12-24"), null);
    assert.equal(stampRange({ start: null, end: null }, "2026-12-24"), null);
    assert.equal(stampRange({ start: "12월", end: null }, "2026-12-24"), null);
});
test("시작한 날부터, 진행 중이면 오늘까지, 끝났으면 끝난 날까지", () => {
    assert.deepEqual(stampRange({ start: "2026-12-24", end: "2026-12-24" }, "2026-12-24"), { first: "2026-12-24", last: "2026-12-24" });
    assert.deepEqual(stampRange({ start: "2026-12-20", end: "2027-01-10" }, "2026-12-24"), { first: "2026-12-20", last: "2026-12-24" });
    assert.deepEqual(stampRange({ start: "2026-11-01", end: "2026-11-03" }, "2026-12-24"), { first: "2026-11-01", last: "2026-11-03" });
    assert.deepEqual(stampRange({ start: "2026-11-03", end: "2026-11-01" }, "2026-12-24"), { first: "2026-11-03", last: "2026-11-03" });
});
test("다섯 날까지 단추, 여섯 날부터 달력. 달을 넘겨도 맞다", () => {
    assert.deepEqual(dayButtons({ first: "2026-11-29", last: "2026-12-03" }), ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03"]);
    assert.equal(dayButtons({ first: "2026-11-28", last: "2026-12-03" }), null);
    assert.equal(dayButtons({ first: "2026-12-24", last: "2026-12-24" }).length, 1);
});
test("없는 날짜는 받지 않는다", () => { assert.equal(isDay("2026-02-30"), false); assert.equal(isDay("2028-02-29"), true); });

test("같은 행사 같은 날은 한 장, 다른 날은 한 장 더", () => {
    const a = addStamp([], S());
    assert.equal(a.added, true);
    const b = addStamp(a.list, S({ id: "s2", note: "또" }));
    assert.equal(b.added, false); assert.equal(b.stamp.id, "s1"); assert.equal(b.list.length, 1);
    assert.equal(addStamp(a.list, S({ id: "s3", day: "2026-12-21" })).list.length, 2);
});
test("직접 적은 것은 이름·장소·날이 모두 같을 때만 같은 우표", () => {
    const o = S({ eventId: null });
    assert.equal(stampKey(o), stampKey(S({ eventId: null, title: " 겨울  연극 " })));
    assert.notEqual(stampKey(o), stampKey(S({ eventId: null, venue: "다른 곳" })));
    assert.notEqual(stampKey(o), stampKey(S()));
});
test("고쳐서 다른 우표와 같아지면 거절", () => {
    const list = [S(), S({ id: "s2", day: "2026-12-21" })];
    assert.equal(editStamp(list, "s2", { day: "2026-12-20" }), null);
    assert.equal(editStamp(list, "s2", { note: "좋았다" })[1].note, "좋았다");
});

test("달별 묶음은 최근부터, 연도로 나눈다", () => {
    const list = [S(), S({ id: "b", day: "2026-11-02", who: "solo" }), S({ id: "c", day: "2027-01-01" }), S({ id: "d", day: "2026-12-05" })];
    const a = albumOf(list, "2026");
    assert.equal(a.count, 3); assert.equal(a.solo, 1);
    assert.deepEqual(a.months.map(m => [m.month, m.stamps.length]), [[12, 2], [11, 1]]);
    assert.deepEqual(stampYears(list), ["2027", "2026"]);
    assert.equal(firstYear(list, "2027-01-02"), "2027");
    assert.equal(firstYear([S()], "2027-01-02"), "2026");
    assert.equal(firstYear([], "2027-01-02"), "2027");
});

test("숨긴 행사·확인하지 못한 때·직접 적은 것은 글자 우표. 우표는 그대로 남는다", () => {
    const live = parseLive("c059d6eed681bdb2");
    assert.equal(pictureOf(S(), live), "https://x/p.webp");
    assert.equal(pictureOf(S(), parseLive("d681bdb2")), null);
    assert.equal(pictureOf(S(), null), null);
    assert.equal(pictureOf(S({ eventId: null }), live), null);
    assert.equal(albumOf([S()], "2026").count, 1);
    assert.equal(parseLive("<html>"), null);
    assert.equal(parseLive("").size, 0);
});

test("그림에 넘기는 값에 이름·장소·한 줄·포스터가 없다", () => {
    const c = yearCard([S({ note: "비밀 한 줄", who: "solo" }), S({ id: "b", day: "2026-01-02", who: "together" })], "2026");
    assert.deepEqual(Object.keys(c).sort(), ["cells", "columns", "count", "solo", "together", "year"]);
    assert.deepEqual(Object.keys(c.cells[0]).sort(), ["ink", "text"]);
    assert.deepEqual(c.cells.map(x => x.text), ["1.2", "12.20"]);
    for (const w of ["겨울", "작은극장", "비밀", "https", EV]) assert.ok(!JSON.stringify(c).includes(w), w);
    assert.ok(c.cells.every(x => x.ink !== INK[0]));
    assert.equal(yearCard(Array.from({ length: 50 }, (_, i) => S({ id: `n${i}` })), "2026").cells.length, 35);
});

test("세 장 제한은 시행일부터, 로그인 전에만", () => {
    assert.equal(needsLogin(false, false, 9), false);
    assert.equal(needsLogin(true, false, 2), false);
    assert.equal(needsLogin(true, false, 3), true);
    assert.equal(needsLogin(true, true, 9), false);
});

test("기기 저장: 깨진 줄만 버리고 나머지는 살린다", () => {
    assert.deepEqual(readStamps(JSON.stringify([S()])), [S()]);
    assert.equal(readStamps(JSON.stringify([S(), { id: "x" }, null, S({ id: "y", day: "2026-13-01" })])).length, 1);
    assert.deepEqual(readStamps("{"), []); assert.deepEqual(readStamps(null), []);
    assert.equal(readStamps(JSON.stringify([S({ who: "친구들" })]))[0].who, null);
});

test("글", () => {
    assert.equal(askTitle("전시"), "이 전시, 보고 왔어요?"); assert.equal(askTitle("강좌"), "이 행사, 보고 왔어요?");
    assert.equal(shortVenue("공간소극장 (부산)"), "공간소극장"); assert.equal(shortVenue("(재) 영화의전당 (하늘연극장)"), "영화의전당"); assert.equal(shortVenue("(가칭)"), "(가칭)"); assert.equal(shortVenue(null), "");
    assert.equal(sheets(3), "세 장"); assert.equal(sheets(12), "12장");
    assert.deepEqual(searchWords("겨울, (소극장)%"), ["겨울", "소극장"]); assert.deepEqual(searchWords("  "), []);
});
test("로그인한 채 붙인 기기 우표는 그 회원에게만, 로그인 전에 붙인 것은 누구에게나", () => {
    const l = readStamps(JSON.stringify([{ id: "a", title: "t", day: "2026-12-20", by: "u1" }, { id: "b", title: "t2", day: "2026-12-20" }]));
    const ids = u => visibleTo(l, u).map(s => s.id).join();
    assert.deepEqual([ids("u1"), ids("u2"), ids(null)], ["a,b", "b", "b"]);
});
test("찾기: 끝난 것부터 20건, 진행 중은 다섯 자리, 넘치면 알린다", () => {
    const n = (k, c) => Array.from({ length: k }, (_, i) => c + i);
    const a = mixFound(n(21, "e"), n(21, "r"));
    assert.deepEqual([a.rows.length, a.rows.filter(x => x[0] === "e").length, a.more], [20, 15, true]);
    assert.deepEqual(mixFound(n(3, "e"), n(2, "r")), { rows: ["e0", "e1", "e2", "r0", "r1"], more: false });
    assert.equal(mixFound(n(20, "e"), []).more, false); assert.equal(mixFound([], n(21, "r")).rows.length, 20);
});
