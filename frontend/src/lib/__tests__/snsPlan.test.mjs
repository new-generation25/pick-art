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

// ── 앱에서 초안 고치기·순서 바꾸기 (2026-12-24 운영자 «앱에서 순서나 내용을 수정할 수 있도록 해») ──
import { SCREEN_AHEAD, changesOf, checkChanges, dependents, draftTitle, draftView, isLocked, lostEdits, pickDraft, swapChanges, swapTitle } from "../snsPlan.ts";

const D1 = { date: "2027-01-02", time: "20:00", tag: "공연", body: "초1", use: "가", hold: "초안" };
const D2 = { date: "2027-01-03", time: "20:00", tag: "공연", body: "초2", use: "나", more: ["이어"], poll: ["ㄱ", "ㄴ"] };
const D3 = { date: "2027-01-04", time: "20:00", tag: "공연", body: "초3" };
const SCHED = [{ date: "2026-12-25", time: "19:00", tag: "부산", body: "다" }];
let seq = 0;
const ask = (changes, o = {}) => ({ id: `r${++seq}`, status: "pending", requested_at: new Date(NOW + seq * 1000).toISOString(), payload: { target: "drafts", changes }, ...o });
const change = (row, x) => ({ before: pickDraft(row), after: { ...pickDraft(row), ...x } });
const bodies = v => v.rows.map(r => r.p.body);

test("초안 규칙: 이어지는 글·투표를 더하고 뺄 수 있고, 예약 글과도 시각이 겹치지 않아야 한다", () => {
    const go = (x, row = D2) => checkChanges([D1, D2], [change(row, x)], { draft: true, others: SCHED, nowMs: NOW });
    assert.deepEqual(pickDraft(D1), { date: "2027-01-02", time: "20:00", tag: "공연", body: "초1", more: [], poll: [], more_poll: [] });
    assert.equal(pickDraft({ body: "x" }).date, null);
    for (const x of [{ more: [], poll: [] }, { more: ["하나", "둘"] }, { more_poll: ["ㄱ", "ㄴ"] }]) assert.deepEqual(go(x), { ok: true });
    for (const [x, why] of [[{ poll: ["ㄱ"] }, /2~4개/], [{ poll: [..."가나다라마"] }, /2~4개/], [{ poll: ["가".repeat(26), "나"] }, /25자/], [{ poll: ["ㄱ", " "] }, /빈 칸/],
        [{ more: [], more_poll: ["ㄱ", "ㄴ"] }, /투표만/], [{ date: "2027-01-02" }, /같은 시각/], [{ date: "2026-12-25", time: "19:00" }, /같은 시각/], [{ date: "" }, /날짜/], [{}, /바꾼 내용이 없음/]]) assert.match(go(x).why, why);
    assert.match(checkChanges([D1], [change(D2, { body: "x" })], { draft: true, nowMs: NOW }).why, /초안이 바뀌었음/);
    // 날짜 없는 초안에 날짜를 정해 줄 수 있다
    assert.deepEqual(checkChanges([{ tag: "공연", body: "x" }], [change({ tag: "공연", body: "x" }, { date: "2027-02-01", time: "20:00" })], { draft: true, nowMs: NOW }), { ok: true });
});

test("순서 바꾸기는 날짜·시각만 맞바꾸고, 예약 글 payload 에는 투표 칸이 없다", () => {
    const s = swapChanges(D1, D2, true);
    assert.deepEqual(s.map(c => [c.after.body, c.after.date, c.after.poll]), [["초1", "2027-01-03", []], ["초2", "2027-01-02", ["ㄱ", "ㄴ"]]]);
    assert.deepEqual(checkChanges([D1, D2], s, { draft: true, others: SCHED, nowMs: NOW }), { ok: true });
    const p = swapChanges(posts[0], posts[1]);
    assert.deepEqual(Object.keys(p[0].before), ["date", "time", "tag", "body", "more"]);
    assert.deepEqual(checkChanges(posts, p, { nowMs: NOW }), { ok: true });
    assert.match(checkChanges(posts, swapChanges(posts[2], posts[0]), { nowMs: NOW }).why, /5분 안/);
    assert.equal(draftTitle(D1), "Threads 초안 1/2 20:00");
    assert.equal(swapTitle(D1, D2, true), "Threads 초안 순서 1/2 20:00 ↔ 1/3 20:00");
});

test("기다리는 초안 요청은 화면에 덮어 보이고, 덮은 값을 바탕으로 이어서 고칠 수 있다", () => {
    const r1 = ask(swapChanges(D1, D2, true));
    const v1 = draftView([D1, D2, D3], [r1], SCHED, null, NOW);
    assert.deepEqual(bodies(v1), ["초2", "초1", "초3"]);
    assert.equal(v1.rows[0].p.use, "나"); assert.equal(v1.rows[0].req.id, r1.id); assert.equal(v1.rows[2].req, null);
    const r2 = ask([change(v1.rows[1].p, { body: "초1 고침" })], { status: "running" });
    const v2 = draftView([D1, D2, D3], [r2, r1], SCHED, null, NOW);
    assert.deepEqual(bodies(v2), ["초2", "초1 고침", "초3"]);
    assert.equal(v2.rows[1].req.id, r2.id); assert.equal(v2.rows[0].req.id, r1.id);
    // 순서를 바꿔도 같은 줄 열쇠
    assert.equal(v1.rows.find(r => r.p.body === "초1").key, draftView([D1, D2, D3], [], SCHED, null, NOW).rows[0].key);
    // 뒤에 이어서 고친 것이 있으면 앞 요청만 취소할 수 없다
    assert.equal(dependents([D1, D2, D3], [r2, r1], SCHED, null, r1.id), 1);
    assert.equal(dependents([D1, D2, D3], [r2, r1], SCHED, null, r2.id), 0);
    // 취소한 것·예약 글 요청은 덮지 않는다
    assert.deepEqual(bodies(draftView([D1, D2], [{ ...r1, status: "cancelled" }, { ...r1, payload: { changes: r1.payload.changes } }], SCHED, null, NOW)), ["초1", "초2"]);
});

test("끝난 요청: 자료보다 늦게 끝난 것만 덮고, 이미 들어 있으면 그대로", () => {
    const done = ask([change(D1, { body: "새1" })], { status: "done", done_at: "2026-12-24T01:00:05Z" });
    const N1 = { ...D1, body: "새1" };
    assert.deepEqual(bodies(draftView([D1], [done], [], "2026-12-24T01:00:01Z", NOW)), ["새1"]);
    assert.deepEqual(bodies(draftView([N1], [done], [], "2026-12-24T01:00:01Z", NOW)), ["새1"]);
    assert.equal(draftView([N1], [done], [], "2026-12-24T01:00:01Z", NOW).rows[0].req.id, done.id);
    // 그 뒤 다른 곳에서 되돌려 다시 올렸으면 옛 요청을 덮지 않는다
    assert.deepEqual(bodies(draftView([D1], [done], [], "2026-12-24T02:00:00Z", NOW)), ["초1"]);
});

test("실패한 초안 요청은 그 줄에, 붙을 줄이 없으면 따로 보이고, 뒤에 다시 저장하면 사라진다", () => {
    const fail = o => ask([change(D1, { body: "x" })], { status: "failed", done_at: new Date(NOW).toISOString(), result: "까닭", ...o });
    const f = fail();
    assert.equal(draftView([D1], [f], [], null, NOW).rows[0].req.id, f.id);
    assert.deepEqual(draftView([D2], [f], [], null, NOW).lost.map(r => r.id), [f.id]);
    assert.equal(draftView([D2], [f], [], null, NOW + 2 * 86400000).lost.length, 0);
    const again = ask([change(D1, { body: "y" })]);
    assert.equal(draftView([D1], [f, again], [], null, NOW).rows[0].req.id, again.id);
});

test("예약 글 순서 바꾸기를 기다리는 동안 두 글 모두 잠기고, 초안 요청과 섞이지 않는다", () => {
    const [a, b, c] = [{ date: "2026-12-26", time: "19:00", tag: "ㄱ", body: "a" }, { date: "2026-12-27", time: "19:00", tag: "ㄱ", body: "b" }, { date: "2026-12-28", time: "19:00", tag: "ㄱ", body: "c" }];
    const r = { id: "s", status: "running", requested_at: "2026-12-24T00:00:00Z", payload: { changes: swapChanges(a, b) } };
    assert.deepEqual([a, b, c].map(p => isLocked([r], p)), [true, true, false]);
    assert.equal(requestFor([r], b).id, "s");
    const d = { ...r, id: "d", payload: { target: "drafts", changes: swapChanges(a, b, true) } };
    assert.equal(isLocked([d], a), false); assert.equal(requestFor([d], a), null);
    assert.equal(changesOf({ id: "x", status: "done", payload: { before: a, after: b } }).length, 1);
    assert.deepEqual([null, {}, { changes: "x" }, { changes: [null] }].flatMap(payload => changesOf({ id: "x", status: "failed", payload })), []);
});

test("화면은 20분 남은 글만 받는다 — PC 가 10분 뒤에 다시 재도 5분이 남게", () => {
    const rows = [{ date: "2026-12-24", time: "19:10", tag: "공연", body: "가" }], b = pickDraft(rows[0]), nowMs = Date.parse("2026-12-24T19:00:00+09:00");
    const c = [{ before: b, after: { ...b, body: "나" } }];
    assert.equal(checkChanges(rows, c, { draft: true, nowMs }).ok, true);
    const r = checkChanges(rows, c, { draft: true, nowMs, ahead: SCREEN_AHEAD });
    assert.equal(r.ok, false); assert.match(r.why, /20분 안/);
    assert.equal(checkChanges(rows, c, { draft: true, nowMs: nowMs - 11 * 60000, ahead: SCREEN_AHEAD }).ok, true);
});
test("순서를 바꾼 뒤의 실패는 그 자리에 온 다른 초안에 붙지 않는다", () => {
    const A = { date: "2026-12-30", time: "19:00", tag: "공연", body: "가" }, B = { date: "2026-12-31", time: "19:00", tag: "공연", body: "나" };
    const at = n => `2026-12-24T0${n}:00:00Z`, f = (id, n, changes) => ({ id, status: "failed", requested_at: at(n), done_at: at(5), payload: { target: "drafts", changes } });
    const moved = { ...pickDraft(A), date: B.date };
    const v = draftView([A, B], [f("swap", 1, swapChanges(A, B, true)), f("edit", 2, [{ before: moved, after: { ...moved, body: "가 고침" } }])], [], at(6), Date.parse(at(7)));
    assert.deepEqual(v.rows.map(r => r.req?.id), ["swap", "swap"]); assert.deepEqual(v.lost.map(r => r.id), ["edit"]);
});
test("자료가 나온 뒤 시작한 done 만 덮는다", () => {
    const A = { date: "2026-12-30", time: "19:00", tag: "공연", body: "가" }, b = pickDraft(A);
    const r = started_at => [{ id: "r", status: "done", requested_at: "2026-12-24T01:00:00Z", started_at, done_at: "2026-12-24T03:00:01Z", payload: { target: "drafts", changes: [{ before: b, after: { ...b, body: "나" } }] } }];
    const body = s => draftView([A], r(s), [], "2026-12-24T03:00:00Z").rows[0].p.body;
    assert.equal(body("2026-12-24T02:59:00Z"), "가"); assert.equal(body("2026-12-24T03:00:00.500Z"), "나");
});
test("줄이 없어진 예약 글의 실패도 하루 동안 알리고, 다시 고쳐 끝냈으면 그친다", () => {
    const p = { date: "2026-12-24", time: "14:00", tag: "공연", body: "가" }, b = pickEdit(p), now = Date.parse("2026-12-24T06:00:00Z");
    const r = (id, status, n) => ({ id, status, requested_at: `2026-12-24T0${n}:00:00Z`, done_at: `2026-12-24T0${n}:30:00Z`, payload: { before: b, after: { ...b, body: "나" } } });
    assert.deepEqual(lostEdits([r("x", "failed", 4)], [], now).map(x => x.id), ["x"]);
    assert.deepEqual(lostEdits([r("x", "failed", 4)], [p], now), []);
    assert.deepEqual(lostEdits([r("y", "done", 5), r("x", "failed", 4)], [], now), []);
    assert.deepEqual(lostEdits([r("x", "failed", 4)], [], now + 2 * 86400000), []);
});

// ── 초안 «예약 등록하기»(12/24 운영자 «단추도 더해») ──
import { checkReserve, isReserving, movingSlots, reserveOf, reserveTitle, reservingSlots, RESERVE_SCREEN_AHEAD } from "../snsPlan.ts";
const RA = { date: "2026-12-30", time: "19:00", tag: "공연", body: "가", poll: ["ㄱ", "ㄴ"] }, RB = { date: "2026-12-31", time: "19:00", tag: "공연", body: "나" };
const rNow = Date.parse("2026-12-24T19:00:00+09:00"), iso = m => new Date(rNow + m * 60000).toISOString();
const book = (id, status, p, m = 0, x = {}) => ({ id, status, requested_at: iso(m), started_at: status === "pending" ? null : iso(m + 1), done_at: ["done", "failed"].includes(status) ? iso(m + 5) : null, payload: { target: "reserve", draft: pickDraft(p) }, ...x });
const fix = (id, status, before, after, m = 0) => ({ id, status, requested_at: iso(m), started_at: null, done_at: status === "failed" ? iso(m + 1) : null, payload: { target: "drafts", changes: [{ before: pickDraft(before), after: pickDraft({ ...before, ...after }) }] } });

test("예약 등록: 날짜 없음·30분 안·같은 시각·빈 칸·투표·글자 수는 막고 까닭을 준다", () => {
    const why = (p, o = {}) => { const r = checkReserve([p], p, { nowMs: rNow, ahead: RESERVE_SCREEN_AHEAD, ...o }); return r.ok ? "" : r.why; };
    assert.equal(why(RA), ""); assert.match(why({ ...RA, date: null }), /날짜·시각/); assert.match(why({ ...RA, time: undefined }), /날짜·시각/);
    assert.match(why({ ...RA, date: "2026-12-24", time: "19:29" }), /30분 안/); assert.equal(why({ ...RA, date: "2026-12-24", time: "19:30" }), "");
    assert.match(why(RA, { taken: [{ date: "2026-12-30", time: "19:00:00" }] }), /같은 시각/); assert.match(why({ ...RA, tag: "" }), /빈 칸/); assert.match(why({ ...RA, body: " " }), /빈 칸/);
    assert.match(why({ ...RA, poll: ["하나"] }), /투표/); assert.match(why({ ...RA, more_poll: ["ㄱ", "ㄴ"] }), /투표만/); assert.match(why({ ...RA, body: "가".repeat(501) }), /500자/);
    assert.match(checkReserve([RB], RA, { nowMs: rNow }).why, /바뀌었음/);
});
test("예약 등록 요청은 그 초안에만 붙고 예약 글·잃은 요청에는 붙지 않는다", () => {
    const r = book("r", "pending", RA), v = draftView([RA, RB], [r], [], iso(-60), rNow);
    assert.deepEqual(v.rows.map(x => x.req?.id), ["r", undefined]); assert.equal(requestFor([r], RA), null); assert.equal(isLocked([r], RA), false);
    assert.deepEqual(lostEdits([book("f", "failed", RA)], [], rNow + 6 * 60000), []);
    assert.equal(reserveOf(fix("e", "pending", RA, { body: "다" })), null); assert.equal(reserveTitle(RA), "Threads 예약 12/30 19:00");
});
test("등록 중에는 잠그고, 끝났는데 옛 자료면 계속 잠그고, 새 자료가 오면 푼다", () => {
    for (const s of ["pending", "running"]) assert.equal(isReserving([book("r", s, RA)], RA, iso(-60)), true);
    for (const s of ["failed", "cancelled"]) assert.equal(isReserving([book("r", s, RA)], RA, iso(-60)), false);
    assert.equal(isReserving([book("r", "done", RA)], RA, iso(3)), true); assert.equal(isReserving([book("r", "done", RA)], RA, iso(6)), false);
    assert.equal(draftView([RA], [book("r", "done", RA)], [], iso(3), rNow).rows[0].req.id, "r"); assert.equal(draftView([RA], [book("r", "done", RA)], [], iso(6), rNow).rows[0].req, null);
    assert.equal(isReserving([book("r", "pending", RA)], RB, iso(-60)), false);
});
test("고친 뒤 예약하면 앞의 고치기는 취소할 수 없다", () => {
    const e = fix("e", "pending", RA, { body: "다" }), r = book("r", "pending", { ...RA, body: "다" }, 1);
    assert.equal(dependents([RA], [r, e], [], iso(-60), "e"), 1); assert.equal(dependents([RA], [r, e], [], iso(-60), "r"), 0); assert.equal(dependents([RA], [e], [], iso(-60), "e"), 0);
    assert.equal(draftView([RA], [r, e], [], iso(-60), rNow).rows[0].req.id, "r");
});
test("실패한 예약은 초안이 바뀌면 따로 알리고, 다시 고치거나 예약했으면 그친다", () => {
    const f = book("f", "failed", RA), at = rNow + 20 * 60000, lost = (d, q) => draftView(d, q, [], iso(-60), at).lost.map(x => x.id);
    assert.deepEqual(lost([RB], [f]), ["f"]); assert.deepEqual(lost([RA], [f]), []);
    assert.deepEqual(lost([RB], [book("ok", "done", RA, 7), f]), []); assert.deepEqual(lost([{ ...RA, body: "다" }], [{ ...fix("e", "done", RA, { body: "다" }, 7), done_at: iso(8) }, f]), []);
});
test("예약을 기다리는 시각은 서로 차지한 것으로 본다", () => {
    assert.deepEqual(reservingSlots([book("r", "pending", RA), book("d", "done", RB)]).map(x => x.date), ["2026-12-30"]);
    const move = { id: "m", status: "running", requested_at: iso(0), payload: { before: pickEdit(RB), after: { ...pickEdit(RB), date: "2026-12-30" } } };
    assert.equal(checkReserve([RA], RA, { taken: movingSlots([move]), nowMs: rNow }).ok, false);
    assert.equal(checkChanges([RB], [{ before: pickEdit(RB), after: { ...pickEdit(RB), date: "2026-12-30" } }], { others: reservingSlots([book("r", "pending", RA)]), nowMs: rNow }).ok, false);
});
test("예약을 맡긴 뒤 다른 기기에서 고친 것은 덮지 않고, 예약 상태를 먼저 보인다", () => {
    const r = book("r", "pending", RA), late = fix("e", "pending", RA, { body: "라" }, 1);
    for (const e of [late, { ...late, status: "failed", done_at: iso(2) }]) { const v = draftView([RA], [e, r], [], iso(-60), rNow + 5 * 60000); assert.equal(v.rows[0].p.body, "가"); assert.equal(v.rows[0].req.id, "r"); assert.deepEqual(v.stray, []); }
});
test("앞의 고치기가 거절돼 붙을 초안이 없는 예약 등록은 따로 보인다", () => {
    const e = fix("e", "failed", RA, { body: "다" }), r = book("r", "pending", { ...RA, body: "다" }, 1), v = draftView([RA], [r, e], [], iso(-60), rNow + 5 * 60000);
    assert.deepEqual(v.stray.map(x => x.id), ["r"]); assert.equal(v.rows[0].req.id, "e");
    assert.deepEqual(draftView([], [{ ...r, status: "running" }], [{ ...RA, body: "다" }], iso(-60), rNow).stray, []);
});
test("이미 예약된 초안의 예약 실패는 알리지 않고, 저장하지 못한 글은 순서를 바꾸거나 예약해도 계속 알린다", () => {
    const at = rNow + 30 * 60000, lost = (d, q, p = []) => draftView(d, q, p, iso(-60), at).lost.map(x => x.id);
    assert.deepEqual(lost([], [book("2", "failed", RA, 2), book("1", "done", RA)]), []); assert.deepEqual(lost([], [book("1", "failed", RA)], [RA]), []);
    const f = fix("f", "failed", RA, { body: "길게 새로 쓴 글" }), swap = { id: "s", status: "done", requested_at: iso(9), started_at: iso(10), done_at: iso(11), payload: { target: "drafts", changes: swapChanges(RA, RB, true) } };
    assert.deepEqual(lost([{ ...RA, date: RB.date }, { ...RB, date: RA.date }], [swap, f]), ["f"]); assert.deepEqual(lost([], [book("r", "done", RA, 9), f], [RA]), ["f"]);
    assert.deepEqual(lost([{ ...RA, body: "다" }], [fix("g", "done", RA, { body: "다" }, 9), f]), []);
});
test("예약 글로 옮겨진 뒤에는 자기 예약 요청 때문에 고치기가 막히지 않는다", () => {
    const run = [book("r", "running", RA)], b = pickEdit(RA), c = [{ before: b, after: { ...b, body: "다" } }];
    assert.equal(checkChanges([RA], c, { others: reservingSlots(run, [RA]), nowMs: rNow }).ok, true); assert.equal(reservingSlots(run, []).length, 1);
});

// ── 줄에서 날짜·시각 정하기와 글 추가 (2026-12-26 운영자 «날짜와 시간을 지정할 수 있도록 수정해 / 추가도 할 수 있고») ──
import { addOf, checkAdd, dependents as deps, draftView as view, freeDay, retimable, usedTags } from "../snsPlan.ts";

const T0 = Date.UTC(2026, 11, 26, 6, 0);   // 한국 12/26 15:00
const N = { date: "2027-01-05", time: "19:00", tag: "부산", body: "새 글", more: [], poll: [], more_poll: [] };
const OLD = [{ date: "2027-01-02", time: "20:00", tag: "공연", body: "초안 하나" }];
const BASE = "2026-12-26T05:00:00Z";
const reqAdd = (x = {}) => ({ id: "a", status: "pending", requested_at: "2026-12-26T06:00:00Z", payload: { target: "drafts", add: N }, ...x });

test("새 글 검사: 겹치는 시각·지난 시각·빈 칸을 막는다", () => {
    const why = (x, taken = OLD, o = {}) => { const c = checkAdd({ ...N, ...x }, taken, { nowMs: T0, ...o }); return c.ok ? "" : c.why; };
    assert.equal(why({}), "");
    assert.equal(why({ date: "2027-01-02", time: "20:00" }), "같은 시각에 다른 글이 있음");
    assert.match(why({ date: "2026-12-26", time: "15:10" }), /20분 안임/);
    assert.equal(why({ date: "2026-12-26", time: "15:25" }), "");
    assert.match(why({ date: "2026-12-26", time: "15:25" }, OLD, { ahead: 30 }), /30분 안임/);
    assert.match(why({ body: " " }), /빈 칸/);
    assert.match(why({ tag: "" }), /빈 칸/);
    assert.match(why({ date: "" }), /날짜·시각이 없음/);
    assert.match(why({ body: "가".repeat(501) }), /500자/);
});

test("새 글의 첫 날짜와 태그 고르기", () => {
    assert.equal(freeDay([{ date: "2026-12-26" }, { date: "2026-12-27" }, { date: "2026-12-29" }], "2026-12-26", "19:00", T0), "2026-12-28");
    assert.equal(freeDay([], "2026-12-26", "19:00", T0), "2026-12-26");
    assert.equal(freeDay([], "2026-12-26", "15:20", T0), "2026-12-27");
    assert.deepEqual(usedTags({ posts: [{ tag: "부산" }, { tag: "공연" }], drafts: [{ tag: "공연" }, { tag: "" }], history: [{ tag: null }] }), ["공연", "부산"]);
});

test("더한 글은 PC 가 적기 전에도 초안에 보이고, 자료가 올라온 뒤에는 한 번만 보인다", () => {
    const v = view(OLD, [reqAdd()], [], BASE, T0);
    assert.deepEqual(v.rows.map(r => [r.p.body, r.req?.id ?? null]), [["초안 하나", null], ["새 글", "a"]]);
    const done = reqAdd({ status: "done", started_at: "2026-12-26T06:05:00Z", done_at: "2026-12-26T06:05:20Z" });
    const w = view([...OLD, { ...N, hold: "초안" }], [done], [], "2026-12-26T06:05:10Z", T0);
    assert.deepEqual(w.rows.map(r => [r.p.body, r.req?.id ?? null]), [["초안 하나", null], ["새 글", "a"]]);
    assert.equal(view(OLD, [reqAdd({ status: "cancelled" })], [], BASE, T0).rows.length, 1);
});

test("더하면서 바로 예약: 그 줄은 예약 요청으로 보이고, 더하기만 취소할 수는 없다", () => {
    const book = { id: "b", status: "pending", requested_at: "2026-12-26T06:00:00Z", payload: { target: "reserve", draft: N } };
    const v = view(OLD, [reqAdd(), book], [], BASE, T0);
    assert.equal(v.rows[1].req.id, "b"); assert.equal(v.stray.length, 0);
    assert.equal(deps(OLD, [reqAdd(), book], [], BASE, "a"), 1);
});

test("더하지 못한 글은 까닭과 함께 남고, 시각을 바꿔 다시 더하면 사라진다", () => {
    const bad = reqAdd({ status: "failed", done_at: "2026-12-26T06:05:00Z", result: "같은 시각에 다른 글이 있음" });
    const v = view(OLD, [bad], [], BASE, T0);
    assert.deepEqual([v.rows.length, v.lost.map(r => r.id)], [1, ["a"]]);
    assert.equal(addOf(bad).body, "새 글");
    const other = reqAdd({ id: "o", requested_at: "2026-12-26T06:06:00Z", payload: { target: "drafts", add: { ...N, body: "다른 새 글", date: "2027-01-07" } } });
    assert.deepEqual(view(OLD, [bad, other], [], BASE, T0).lost.map(r => r.id), ["a"]);
    const retry = reqAdd({ id: "c", requested_at: "2026-12-26T06:06:00Z", payload: { target: "drafts", add: { ...N, date: "2027-01-06" } } });
    assert.deepEqual(view(OLD, [bad, retry], [], BASE, T0).lost, []);
});

test("PC 가 시작하기 전인 예약 글 하나 고치기만 시각을 다시 정할 수 있다", () => {
    const p = { date: "2026-12-28", time: "19:00" }, one = (x = {}) => ({ id: "1", status: "pending", payload: { before: p, after: { ...p, time: "20:00" } }, ...x });
    assert.equal(retimable([one()], p)?.id, "1");
    assert.equal(retimable([one({ status: "running" })], p), null);
    assert.equal(retimable([one({ status: "done" })], p), null);
    assert.equal(retimable([one({ payload: { changes: [{ before: p, after: p }, { before: { date: "2026-12-29", time: "19:00" }, after: p }] } })], p), null);
    assert.equal(retimable([one()], { date: "2026-12-29", time: "19:00" }), null);
});
