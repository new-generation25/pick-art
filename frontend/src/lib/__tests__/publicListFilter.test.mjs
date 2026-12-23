// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/publicListFilter.test.mjs
// 공개 목록을 전체 한 번 캐시하고 메모리에서 거를 때, DB 조건(getPublishedEvents)과 같은 결과가 나와야 한다
import { test } from "node:test";
import assert from "node:assert/strict";
import { filterPublished } from "../publicListFilter.ts";

const T = "2026-12-23";
const rows = [
    { id: "a", region: "부산", category: "공연", title: "겨울 Concert", event_date_start: "2026-12-20", event_date_end: "2026-12-31" },
    { id: "b", region: "창원", category: "전시", title: "빛의 전시", event_date_start: "2026-12-24", event_date_end: "2027-01-10" },
    { id: "c", region: "김해", category: "공연", title: "연말 음악회", event_date_start: "2027-01-05", event_date_end: "2027-01-05" },
    { id: "d", region: "부산", category: "체험", title: "오늘만", event_date_start: "2026-12-23", event_date_end: "2026-12-23" },
    { id: "e", region: "부산", category: "공연", title: "날짜 없음", event_date_start: null, event_date_end: null },
];
const ids = (xs) => xs.map(x => x.id);

test("조건이 없으면 전체를 순서 그대로", () => {
    assert.deepEqual(ids(filterPublished(rows, undefined, T)), ["a", "b", "c", "d", "e"]);
    assert.deepEqual(ids(filterPublished(rows, { region: "전체", category: "전체" }, T)), ["a", "b", "c", "d", "e"]);
});

test("지역·분야 하나 또는 여럿", () => {
    assert.deepEqual(ids(filterPublished(rows, { region: "부산" }, T)), ["a", "d", "e"]);
    assert.deepEqual(ids(filterPublished(rows, { regions: ["창원", "김해"] }, T)), ["b", "c"]);
    assert.deepEqual(ids(filterPublished(rows, { region: "부산", category: "공연" }, T)), ["a", "e"]);
    assert.deepEqual(ids(filterPublished(rows, { categories: ["전시", "체험"] }, T)), ["b", "d"]);
});

test("제목 검색은 대소문자 무시 부분 일치(ilike)", () => {
    assert.deepEqual(ids(filterPublished(rows, { search: "concert" }, T)), ["a"]);
    assert.deepEqual(ids(filterPublished(rows, { search: "음악" }, T)), ["c"]);
});

test("기간: 끝나는 날 ≥ 오늘, 시작일 ≤ 마지막 날(날짜 없는 행사는 빠진다)", () => {
    assert.deepEqual(ids(filterPublished(rows, { date: "today" }, T)), ["a", "d"]);
    assert.deepEqual(ids(filterPublished(rows, { date: "week" }, T)), ["a", "b", "d"]);
    assert.deepEqual(ids(filterPublished(rows, { date: "month" }, T)), ["a", "b", "c", "d"]);
    assert.deepEqual(ids(filterPublished(rows, { date: "anything" }, T)), ["a", "b", "c", "d", "e"]);
});
