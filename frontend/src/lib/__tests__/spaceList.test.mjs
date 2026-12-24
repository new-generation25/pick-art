import { test } from "node:test";
import assert from "node:assert/strict";
import { areaOf, buildSpaces, pageState, readArea, searchSpaces, spaceGroups, todaySpaces } from "../spaceList.ts";

const V = [
    { id: "a", name: "창원 블레이홀", region: "창원", district: null },
    { id: "b", name: "모퉁이극장", region: "부산", district: "중구" },
    { id: "c", name: "18-1 갤러리", region: "부산", district: "수영구" },
    { id: "d", name: "빈 회관", region: "김해", district: null },
    { id: "e", name: "김해문화의전당", region: "김해", district: null },
];
const list = buildSpaces(V, new Map([["a", { kind: "공연장", oneline: "  " }], ["b", { kind: "극장", oneline: "영화를 함께 보는 곳" }]]),
    [{ venue_id: "b" }, { venue_id: "b" }, { venue_id: "c" }, { venue_id: "e" }, { venue_id: null }]);

test("직접 알려 준 공간은 행사가 없어도 나오고, 행사도 답도 없는 곳은 나오지 않는다", () => {
    const g = spaceGroups(list, null);
    assert.deepEqual(g.told.map(s => s.id), ["b", "a"]);          // 가나다순
    assert.deepEqual(g.hosting.map(s => s.id), ["c", "e"]);
    assert.equal(list[1].upcoming, 2);
    assert.equal(list[0].oneline, null);
});
test("부산과 경남을 가른다", () => {
    assert.deepEqual(spaceGroups(list, "부산").told.map(s => s.id), ["b"]);
    assert.deepEqual(spaceGroups(list, "경남").told.map(s => s.id), ["a"]);
    assert.equal(areaOf({ region: null }), null);
    assert.equal(readArea("서울"), null);
});
test("이름 찾기: 띄어쓰기·기호를 무시하고, 한 글자·볼 것이 없는 공간은 찾지 않는다", () => {
    assert.deepEqual(searchSpaces(list, "블레이 홀").map(s => s.id), ["a"]);
    assert.deepEqual(searchSpaces(list, "18-1갤러리").map(s => s.id), ["c"]);
    assert.deepEqual(searchSpaces(list, "회관"), []);
    assert.deepEqual(searchSpaces(list, "홀"), []);
    assert.deepEqual(searchSpaces(list, ""), []);
});
test("이름 찾기는 고른 지역·구 안에서만", () => {
    assert.deepEqual(searchSpaces(list, "극장", ["김해"]), []);
    assert.deepEqual(searchSpaces(list, "극장", ["부산"], ["수영구"]), []);
    assert.deepEqual(searchSpaces(list, "극장", ["부산"], ["중구"]).map(s => s.id), ["b"]);
});
test("관리자 화면의 페이지 상태", () => {
    assert.equal(pageState({ venueId: "a", geo: "confirmed", declined: false }), "open");
    assert.equal(pageState({ venueId: "a", geo: "confirmed", declined: true }), "declined");
    assert.equal(pageState({ venueId: null, geo: null, declined: false }), "unlinked");
    assert.equal(pageState({ venueId: "a", geo: "pending", declined: false }), "unchecked");
    assert.equal(pageState({ venueId: "a", geo: undefined, declined: false }), "unknown");
});
test("홈의 공간은 날마다 여섯 곳씩 돌아가며 모두 나온다", () => {
    const many = Array.from({ length: 16 }, (_, i) => ({ id: String(i) }));
    const seen = new Set();
    for (const d of ["2026-12-24", "2026-12-25", "2026-12-26"]) { const t = todaySpaces(many, d); assert.equal(new Set(t.map(x => x.id)).size, 6); t.forEach(x => seen.add(x.id)); }
    assert.equal(seen.size, 16);
    assert.equal(todaySpaces(many.slice(0, 4), "2026-12-24").length, 4);
});
