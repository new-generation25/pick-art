// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueue.test.mjs
// specs/032: 업로드 대기열 경고(같은 출처 7일·하루 상한·행사 끝난 뒤·근거 없음)와 순서 바꾸기
import { test } from "node:test";
import assert from "node:assert/strict";
import { lastFeedPost, moveSlot, nextDays, nextSlot, remain, warningsOf, ymd } from "../instaQueue.ts";

const TODAY = "2026-12-05";
let n = 0;
const row = (o) => ({
    id: `r${++n}`, event_id: `e${n}`, kind: "feed", title: "t", region: "진주", source_account: `@acc${n}`, mentions: [],
    caption: "", card_urls: [], why: null, consent_basis: "허락 DM", status: "queued", planned_date: TODAY, slot: 1,
    assigned_by: "auto", note: null, skipped_reason: null, posted_url: null, posted_at: null, created_by: null,
    created_at: `2026-12-05T00:00:0${n % 10}Z`, updated_at: "", updated_by: null, ...o,
});
const codes = (r, rows, ev) => warningsOf(r, rows, ev, TODAY).map(w => w.code).sort();

test("오늘부터 7일", () => {
    assert.deepEqual(nextDays("2026-12-30", 3), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("events 날짜 글에서 날짜만", () => {
    assert.equal(ymd("2026.12.7"), "2026-12-07");
    assert.equal(ymd("2026-12-20T19:30:00"), "2026-12-20");
    assert.equal(ymd(""), null);
});

test("같은 출처 피드가 7일 안에 둘이면 둘 다 경고, 7일 떨어지면 없음", () => {
    const a = row({ source_account: "@Drewn.studio" }), b = row({ source_account: "drewn.studio", planned_date: "2026-12-11", slot: 1 });
    assert.deepEqual(codes(a, [a, b]), ["same_source"]);
    assert.deepEqual(codes(b, [a, b]), ["same_source"]);
    const c = row({ source_account: "drewn.studio", planned_date: "2026-12-12" });
    assert.deepEqual(codes(c, [a, c]), []);
    const s = row({ source_account: "drewn.studio", kind: "story" });
    assert.deepEqual(codes(s, [a, s]), [], "스토리는 출처 규칙을 세지 않는다");
});

test("하루 피드 8건을 넘는 9번째부터 경고", () => {
    const rows = Array.from({ length: 9 }, (_, i) => row({ slot: i + 1 }));
    assert.deepEqual(codes(rows[7], rows), []);
    assert.deepEqual(codes(rows[8], rows), ["over_cap"]);
});

test("행사 끝난 뒤 날짜·근거 없음·지난 날짜", () => {
    const r = row({ planned_date: "2026-12-09", consent_basis: " " });
    assert.deepEqual(codes(r, [r], { id: r.event_id, event_date_start: "2026-12-01", event_date_end: "2026.12.08" }), ["after_end", "no_consent"]);
    const p = row({ planned_date: "2026-12-04" });
    assert.deepEqual(codes(p, [p]), ["past_date"]);
    const done = row({ status: "posted", consent_basis: "" });
    assert.deepEqual(codes(done, [done]), [], "게시한 줄은 경고하지 않는다");
});

test("순서 올리기·내리기는 그날 같은 kind 안에서 1부터 다시 매긴다", () => {
    const a = row({ slot: 1 }), b = row({ slot: 2 }), c = row({ slot: 5 }), s = row({ kind: "story", slot: 1 });
    const rows = [a, b, c, s];
    assert.deepEqual(moveSlot(rows, c.id, -1), [{ id: c.id, slot: 2 }, { id: b.id, slot: 3 }]);
    assert.deepEqual(moveSlot(rows, a.id, -1), []);
    assert.deepEqual(moveSlot(rows, a.id, 1), [{ id: b.id, slot: 1 }, { id: a.id, slot: 2 }, { id: c.id, slot: 3 }]);
    assert.equal(nextSlot(rows, TODAY, "feed"), 6);
    assert.equal(nextSlot(rows, "2026-12-06", "story"), 1);
});

test("남은 날", () => {
    assert.deepEqual(remain("2026-12-08", "2026-12-20", TODAY), { text: "시작 D-3", urgent: false, key: 3 });
    assert.deepEqual(remain("2026-12-07", null, TODAY), { text: "시작 D-2", urgent: true, key: 2 });
    assert.deepEqual(remain("2026-12-01", "2026-12-06", TODAY), { text: "진행 중 · 종료 D-1", urgent: true, key: 1 });
    assert.deepEqual(remain("2026-12-01", "2026.12.05", TODAY), { text: "오늘 끝남", urgent: true, key: 0 });
    assert.equal(remain("2026-11-01", "2026-11-30", TODAY).text, "끝남");
    assert.equal(remain(null, null, TODAY), null);
});

test("같은 출처 계정의 마지막 피드 게시일", () => {
    const a = row({ status: "posted", source_account: "@X.y", posted_at: "2026-12-01T15:30:00Z", planned_date: "2026-12-01" });
    const b = row({ status: "posted", source_account: "x.y", posted_at: null, planned_date: "2026-11-28" });
    const st = row({ status: "posted", kind: "story", source_account: "x.y", planned_date: "2026-12-04" });
    const me = row({ source_account: "x.y" });
    assert.equal(lastFeedPost([a, b, st, me], "@x.Y", me.id), "2026-12-02", "한국 시각으로 센다");
    assert.equal(lastFeedPost([me], "x.y", me.id), null);
});

import { postedDay, postedGroups } from "../instaQueue.ts";
test("게시함: 한국 날짜로 묶고 최근 날부터, 같은 날은 올린 순서", () => {
    const a = row({ status: "posted", planned_date: "2026-12-04", posted_at: "2026-12-04T13:45:00+00:00" }); // 12/4 22:45 KST
    const b = row({ status: "posted", planned_date: "2026-12-05", posted_at: "2026-12-05T05:31:00+00:00" });
    const c = row({ status: "posted", planned_date: "2026-12-05", posted_at: "2026-12-05T02:21:00+00:00" });
    assert.equal(postedDay(a), "2026-12-04");
    const g = postedGroups([a, b, c]);
    assert.deepEqual(g.map(x => x.day), ["2026-12-05", "2026-12-04"]);
    assert.deepEqual(g[0].rows.map(x => x.id), [c.id, b.id]);
});
