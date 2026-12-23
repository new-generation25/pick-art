// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/snsPlan.test.mjs
// 관리자 «SNS 관리» 쓰레드·유튜브 보기: 자료 읽기와 예정/지난 나누기 (2026-12-23)
import { test } from "node:test";
import assert from "node:assert/strict";
import { kstNow, readThreads, readYoutube, splitByTime, whenLabel } from "../snsPlan.ts";

test("빈 자료나 모양이 다른 자료도 빈 값으로 읽는다", () => {
    assert.deepEqual(readThreads(null), { profile: "", manage: "", posts: [], drafts: [], account: [], results: [], history: [] });
    assert.deepEqual(readYoutube({ posts: "x" }).posts, []);
    assert.equal(readThreads({ account: { items: [{ label: "30일 조회", value: "1" }] } }).account.length, 1);
});

test("오늘부터 예정은 날짜·시각 순, 지난 것은 최근 것이 앞, 날짜 없는 것은 예정 맨 뒤", () => {
    const posts = [{ date: "2026-12-25", time: "19:00" }, { date: "2026-12-23", time: "12:00" }, { date: "2026-12-23", time: "20:00" },
        { date: null }, { date: "2026-12-20", time: "19:00" }];
    const { upcoming, past } = splitByTime(posts, "2026-12-23 18:30");
    assert.deepEqual(upcoming.map(p => p.date && `${p.date} ${p.time}`), ["2026-12-23 20:00", "2026-12-25 19:00", null]);
    assert.deepEqual(past.map(p => `${p.date} ${p.time}`), ["2026-12-23 12:00", "2026-12-20 19:00"]);
});

test("한국 시각과 날짜 표시", () => {
    assert.equal(kstNow(Date.UTC(2026, 11, 23, 9, 30)), "2026-12-23 18:30");
    assert.equal(whenLabel({ date: "2026-12-25", time: "19:00" }), "12/25(금) 19:00");
    assert.equal(whenLabel({ date: null }), "날짜 미정");
});

// ── 예약 글 고치기·업로드 표시 (2026-12-23 운영자 «저장하면 수정 반영하도록» · «업로드 된건 업로드 됐다고 표시») ──
import { charCount, checkEdit, editTitle, pickEdit, requestFor, uploadState } from "../snsPlan.ts";

const NOW = Date.UTC(2026, 11, 23, 14, 0); // 한국 23:00
const posts = [
    { date: "2026-12-24", time: "18:00", tag: "공연", body: " 본문 ", more: ["이어서"] },
    { date: "2026-12-25", time: "19:00:00", tag: "공연", body: "크리스마스" },
    { date: "2026-12-23", time: "23:03", tag: "부산", body: "곧 올라감" },
];
const before = pickEdit(posts[0]);

test("pickEdit 은 PC 의 pick 과 같은 모양(시각 HH:MM, 앞뒤 공백 없음, more 없으면 [])", () => {
    assert.deepEqual(before, { date: "2026-12-24", time: "18:00", tag: "공연", body: "본문", more: ["이어서"] });
    assert.deepEqual(pickEdit(posts[1]).more, []);
    assert.equal(pickEdit(posts[1]).time, "19:00");
});

test("고칠 수 있는 경우와 막는 이유", () => {
    assert.deepEqual(checkEdit(posts, before, { ...before, body: "새 본문" }, NOW), { ok: true });
    assert.equal(checkEdit(posts, before, before, NOW).why, "바꾼 내용이 없음");
    assert.equal(checkEdit(posts, before, { ...before, body: "  " }, NOW).why, "빈 칸이 있음");
    assert.equal(checkEdit(posts, before, { ...before, more: [""] }, NOW).why, "빈 칸이 있음");
    assert.equal(checkEdit(posts, before, { ...before, more: ["a", "b"] }, NOW).why, "이어지는 글의 수는 여기서 바꿀 수 없음");
    assert.equal(checkEdit(posts, before, { ...before, body: "가".repeat(501) }, NOW).why, "한 글이 500자를 넘음");
    assert.deepEqual(checkEdit(posts, before, { ...before, body: "😀".repeat(500) }, NOW), { ok: true }); // 이모지 하나 = 1자
    assert.equal(checkEdit(posts, before, { ...before, date: "2026-12-25", time: "19:00" }, NOW).why, "같은 시각에 다른 예약 글이 있음");
    assert.equal(checkEdit(posts, before, { ...before, date: "2026-12-23", time: "23:04" }, NOW).why, "바꿀 시각이 이미 지났거나 5분 안임");
    assert.equal(checkEdit(posts, pickEdit(posts[2]), { ...pickEdit(posts[2]), body: "x" }, NOW).why, "지금 예약된 시각이 이미 지났거나 5분 안이라 고칠 수 없음");
    assert.equal(checkEdit(posts, before, { ...before, time: "25:00" }, NOW).why, "날짜·시각을 읽을 수 없음");
    assert.equal(charCount("😀a"), 2);
});

test("요청 짝짓기: 반영 전은 before, 반영된 것은 after 의 날짜·시각, 취소는 뺀다", () => {
    const reqs = [
        { id: "1", status: "cancelled", requested_at: "2026-12-23T13:00:00Z", payload: { before: { date: "2026-12-24", time: "18:00" } } },
        { id: "2", status: "pending", requested_at: "2026-12-23T12:00:00Z", payload: { before: { date: "2026-12-24", time: "18:00" } } },
        { id: "3", status: "done", requested_at: "2026-12-23T11:00:00Z", payload: { before: { date: "2026-12-26", time: "19:00" }, after: { date: "2026-12-26", time: "20:00" } } },
    ];
    assert.equal(requestFor(reqs, { date: "2026-12-24", time: "18:00:00" })?.id, "2");
    assert.equal(requestFor(reqs, { date: "2026-12-26", time: "20:00" })?.id, "3");
    assert.equal(requestFor(reqs, { date: "2026-12-26", time: "19:00" }), null);
});

test("업로드 표시: 기록이 있으면 업로드됨, 시각이 지났는데 기록이 없으면 확인 전, 아직이면 없음", () => {
    assert.deepEqual(uploadState({ date: "2026-12-23", time: "19:00", posted: { at: "2026-12-23 19:00", url: "https://www.threads.com/@picka.news/post/x" } }, "2026-12-23 23:00"),
        { kind: "posted", at: "2026-12-23 19:00", url: "https://www.threads.com/@picka.news/post/x" });
    assert.deepEqual(uploadState({ date: "2026-12-23", time: "19:00", posted: null }, "2026-12-23 23:00"), { kind: "unconfirmed" });
    assert.equal(uploadState({ date: "2026-12-24", time: "18:00" }, "2026-12-23 23:00"), null);
    assert.equal(editTitle({ date: "2026-12-25", time: "19:00" }), "Threads 12/25 19:00");
});

// ── 탭: 올라갈 것·게시함 (2026-12-24 운영자 «인스타그램 처럼 … 탭으로 구분해야지. 지난 자료도 넣고») ──
import { groupByDay, postedItems, reactions, toPost } from "../snsPlan.ts";

test("올라갈 것: 시각 지났는데 기록 없는 글이 맨 위, 올라간 글은 빠짐, 나머지는 가까운 것부터", () => {
    const ps = [
        { date: "2026-12-25", time: "19:00" },
        { date: "2026-12-23", time: "19:00", posted: { at: "2026-12-23 19:00", url: "u" } },
        { date: "2026-12-24", time: "18:00" },
        { date: "2026-12-22", time: "19:00", posted: null },
        { date: "2026-12-21", time: "19:00" },
    ];
    assert.deepEqual(toPost(ps, "2026-12-24 00:10").map(p => p.date), ["2026-12-21", "2026-12-22", "2026-12-24", "2026-12-25"]);
});

test("게시함: history 가 없으면 posted 있는 글로, 날짜별로 최근 날·늦은 시각부터, 거르기", () => {
    const fallback = postedItems({ history: [], posts: [{ date: "2026-12-23", time: "19:00", tag: "전시회", body: "b", posted: { at: "2026-12-23 19:00", url: "u" } }, { date: "2026-12-24", time: "18:00" }] });
    assert.deepEqual(fallback.map(h => [h.at, h.source, h.url]), [["2026-12-23 19:00", "text", "u"]]);
    const hist = [
        { at: "2026-12-22 19:00", source: "text" }, { at: "2026-12-23 11:00", source: "insta" },
        { at: "2026-12-23 19:00", source: "text" }, { at: "2026-12-22 21:30", source: "text" },
    ];
    assert.deepEqual(groupByDay(hist).map(g => [g.date, g.items.map(h => h.at.slice(11))]),
        [["2026-12-23", ["19:00", "11:00"]], ["2026-12-22", ["21:30", "19:00"]]]);
    assert.deepEqual(groupByDay(hist, "insta").map(g => g.items.length), [1]);
    assert.equal(groupByDay(hist, "text").flatMap(g => g.items).length, 3);
    assert.deepEqual(reactions({ views: 120, likes: 0, replies: null }), [["조회", 120], ["좋아요", 0]]);
});

// ── 탭 모양 개선: 빈 날 끼우기·정렬·건수 (2026-12-24 운영자 «쓰레드탭 ui도 조금더 개선해») ──
import { addDays, dayDiff, foldBody, sortHistory, sourceCounts, withGaps } from "../snsPlan.ts";

test("날짜 계산", () => {
    assert.equal(addDays("2026-12-31", 1), "2027-01-01");
    assert.equal(dayDiff("2026-12-25", "2026-12-24"), 1);
    assert.equal(dayDiff("2026-12-24", "2026-12-24"), 0);
});

test("빈 날 끼우기: 첫 예정일부터 마지막 뒤 2일까지, 시각 지난 글·날짜 없는 글에는 안 끼움, 초안 있는 날 표시", () => {
    const next = [{ date: "2026-12-22", time: "19:00" }, { date: "2026-12-24", time: "18:00" }, { date: "2026-12-24", time: "21:00" }, { date: "2026-12-26", time: "19:00" }, { date: null }];
    const items = withGaps(next, [{ date: "2026-12-27" }], "2026-12-24");
    assert.deepEqual(items.map(x => x.kind === "gap" ? `gap ${x.date}${x.hasDraft ? " 초안" : ""}` : `${x.p.date} ${x.p.time ?? ""}`.trim()), [
        "2026-12-22 19:00", "2026-12-24 18:00", "2026-12-24 21:00", "gap 2026-12-25", "2026-12-26 19:00",
        "gap 2026-12-27 초안", "gap 2026-12-28", "null",
    ]);
    assert.deepEqual(withGaps([], [], "2026-12-24"), []);
});

test("게시함 정렬·건수·접힌 본문", () => {
    const h = [{ at: "2026-12-23 19:00", source: "text", replies: 2, likes: 5 }, { at: "2026-12-22 19:00", source: "insta", replies: null, likes: 9 },
        { at: "2026-12-24 10:00", source: "text", replies: 2, likes: 0 }];
    assert.deepEqual(sortHistory(h, "", "new").map(x => x.at.slice(5, 10)), ["12-24", "12-23", "12-22"]);
    assert.deepEqual(sortHistory(h, "", "replies").map(x => x.at.slice(5, 10)), ["12-24", "12-23", "12-22"]);
    assert.deepEqual(sortHistory(h, "", "likes").map(x => x.at.slice(5, 10)), ["12-22", "12-23", "12-24"]);
    assert.deepEqual(sortHistory(h, "insta", "new").length, 1);
    assert.deepEqual(sourceCounts(h), { "": 3, text: 2, insta: 1 });
    assert.equal(foldBody("a\n\n  \nb"), "a\nb");
});
