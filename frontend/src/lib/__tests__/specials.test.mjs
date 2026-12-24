// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/specials.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { SPECIALS, YEAR_END_WORDS, areaOf, dayCell, lastRun, liveRun, liveSpecials, period, placeName, specialBySlug, withNote, yearEndGroups, yearEndRows } from "../specials.ts";

const run = { open: "2026-12-24", from: "2026-12-24", to: "2026-12-31" };
const ev = (id, title, s, e = s, more = {}) => ({ id, title, event_date_start: s, event_date_end: e, region: "부산", ...more });
const rows = [
    ev("a", "크리스마스 마켓", "2026-12-01", "2026-12-25"),
    ev("b", "참빛 트리 크리스마스 축제", "2026-11-29", "2026-12-31"),
    ev("c", "송년음악회", "2026-12-26"),
    ev("d", "제야음악회", "2026-12-31"),
    ev("e", "새해 호두까기 인형", "2027-01-02"),
    ev("f", "겨울 사진전", "2026-12-20", "2026-12-30"),
    ev("g", "산타 마술쇼", "2026-12-05", "2026-12-23"),
    ev("h", "Merry X-Mas 재즈", "2026-12-24", "2026-12-25"),
];
const ids = gs => Object.fromEntries(gs.map(g => [g.key, g.items.map(e => e.id).join("")]));

test("연말 규칙: 낱말과 기간이 함께 맞아야 한다", () => {
    assert.deepEqual(yearEndRows(rows, run, "2026-12-24").map(e => e.id), ["a", "b", "c", "d", "h"]);
    for (const t of ["캐롤 콘서트", "Countdown party", "Indie-Mas", "성탄 음악회"]) assert.ok(YEAR_END_WORDS.test(t), t);
    for (const t of ["겨울 이야기", "부산타워 미디어아트", "울산타악 연주회", "이제야 만난 우리"]) assert.ok(!YEAR_END_WORDS.test(t), t);
    for (const t of ["산타 마술쇼", "부산 산타마을", "2026제야음악회"]) assert.ok(YEAR_END_WORDS.test(t), t);
});

test("묶음은 오늘부터 처음 볼 수 있는 날로 나누고, 진행 중 행사는 날이 지나면 다음 묶음으로 간다", () => {
    assert.deepEqual(ids(yearEndGroups(rows, run, "2026-12-24")), { eve: "hab", after: "c", last: "d" });
    assert.deepEqual(ids(yearEndGroups(rows, run, "2026-12-26")), { after: "cb", last: "d" });
    assert.deepEqual(ids(yearEndGroups(rows, run, "2026-12-31")), { last: "bd" });
});

test("끝난 행사는 어느 날에도 나오지 않고, 한 행사는 한 묶음에만 있다", () => {
    for (let d = 24; d <= 31; d++) {
        const today = `2026-12-${d}`, all = yearEndGroups(rows, run, today).flatMap(g => g.items);
        assert.ok(all.every(e => e.event_date_end >= today), today);
        assert.equal(new Set(all.map(e => e.id)).size, all.length, today);
        assert.equal(all.length, yearEndRows(rows, run, today).length, today);
    }
});

test("특집은 기간에만 열리고 끝난 뒤에도 주소는 찾는다", () => {
    const s = specialBySlug("year-end");
    assert.equal(liveRun(s, "2026-12-23"), null);
    assert.ok(liveRun(s, "2026-12-24"));
    assert.ok(liveRun(s, "2026-12-31"));
    assert.equal(liveRun(s, "2027-01-01"), null);
    assert.equal(lastRun(s, "2027-01-01").to, "2026-12-31");
    assert.equal(lastRun(s, "2026-12-25"), null);
    assert.ok(!liveSpecials("2027-01-01").some(x => x.slug === "year-end"));
    assert.equal(specialBySlug("nope"), null);
});

test("특집 제목·설명에 «경남»을 내세우지 않는다(헌장 II)", () => {
    for (const s of SPECIALS) assert.ok(!`${s.title}${s.lines.join("")}${s.description}`.includes("경남"), s.slug);
});

test("피카가 적은 이유가 있는 행사만 날짜순", () => {
    const r = [ev("1", "가", "2026-12-28", undefined, { pica_note: "둘" }), ev("2", "나", "2026-12-25", undefined, { pica_note: "하나" }), ev("3", "다", "2026-12-24", undefined, { pica_note: "  " })];
    assert.deepEqual(withNote(r, "2026-12-24").map(e => e.id), ["2", "1"]);
});

test("날짜·장소 글자", () => {
    assert.equal(period(ev("1", "", "2026-12-25")), "12.25(금)");
    assert.equal(period(ev("1", "", "2026-12-05", "2026-12-27")), "12.5–12.27");
    assert.deepEqual(dayCell(ev("1", "", "2026-12-05", "2026-12-27"), "2026-12-24"), { day: "27", sub: "까지" });
    assert.deepEqual(dayCell(ev("1", "", "2026-12-05", "2027-01-03"), "2026-12-24"), { day: "1.3", sub: "까지" });
    assert.deepEqual(dayCell(ev("1", "", "2026-12-25"), "2026-12-24"), { day: "25", sub: "금요일" });
    assert.deepEqual(dayCell(ev("1", "", "2026-12-26", "2026-12-31"), "2026-12-24"), { day: "26", sub: "부터" }, "여러 날 하는 행사가 하루짜리로 보이지 않게");
    assert.equal(placeName("가나 카페 (부산 강서구 1층)"), "가나 카페");
    assert.equal(placeName("가나  (가나)"), "가나");
    assert.equal(placeName("가나 (가나 (4F))"), "가나");
    assert.equal(placeName("가나 (GN) (대극장)"), "가나 (GN) (대극장)");
    assert.equal(placeName("가나회관 (소극장)"), "가나회관 (소극장)");
    assert.equal(areaOf("부산"), "부산"); assert.equal(areaOf("김해"), "경남"); assert.equal(areaOf(""), null);
});
