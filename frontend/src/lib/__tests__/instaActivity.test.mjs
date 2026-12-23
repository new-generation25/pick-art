// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaActivity.test.mjs
// «그날 활동» 타일이 목록과 같은 숫자를 내고, 7일 비교가 날짜 경계를 바르게 자르는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { dayView, weekCompare, hhmm, igLink, dayLabel, addDay, limitsOn } from "../instaActivity.ts";

const A = (id, date, kind, o = {}) => ({ id, date, kind, at: `${date}T10:0${id.length % 10}:00+09:00`, account: "@abc.def", ...o });

test("시각·계정 링크·날짜 이름", () => {
    assert.equal(hhmm("2026-11-29T12:52:55+09:00"), "12:52");
    assert.equal(hhmm("2026-11-29T03:52:55Z"), "12:52");
    assert.equal(hhmm(""), "");
    assert.equal(igLink("@rundae16"), "https://www.instagram.com/rundae16/");
    assert.equal(igLink("피카 운영"), "");
    assert.equal(dayLabel("2026-11-29"), "11/29 (일)");
    assert.equal(addDay("2026-12-01", -1), "2026-11-30");
});

test("타일 숫자는 그날 목록을 센 값", () => {
    const acts = [A("1", "2026-11-28", "게시"), A("2", "2026-11-28", "팔로우"), A("3", "2026-11-28", "답례", { result: "좋아요" }),
        A("4", "2026-11-28", "답례", { result: "저장됨", detail: "대댓글: 감사합니다" }), A("7", "2026-11-28", "답례", { result: "좋아요", detail: "좋아요 답례 (댓글 좋아요)" }), A("5", "2026-11-27", "게시"), A("6", "2026-11-28", "허락")];
    const v = dayView("2026-11-28", acts, [{ date: "2026-11-28", posts_small: 1, posts_public: 0, permits_total: 34 }],
        [{ date: "2026-11-26", followers: 40, views_7d: 100 }, { date: "2026-11-29", followers: 55 }], [{ date: "2026-11-28", round: "1차", start: "2026-11-28 10:00" }]);
    assert.equal(v.tiles.posts, 1);
    assert.equal(v.tiles.follows, 1);
    assert.equal(v.tiles.thanksLike, 2);   // «댓글 좋아요» 답례는 좋아요로 센다
    assert.equal(v.tiles.thanksReply, 1);
    assert.equal(v.tiles.newPermits, 1);
    assert.equal(v.tiles.permitsTotal, 34);
    assert.equal(v.tiles.followers, 40);           // 그날 이전 가장 가까운 숫자(다음 날 것은 쓰지 않음)
    assert.equal(v.tiles.followersDate, "2026-11-26");
    assert.equal(v.runs.length, 1);
    assert.equal(dayView("2026-11-20", acts, [], [], []).empty, true);
});

test("최근 7일 vs 그 전 7일", () => {
    const acts = [A("1", "2026-11-29", "게시"), A("2", "2026-11-23", "게시"), A("3", "2026-11-22", "게시"), A("4", "2026-11-16", "게시"), A("5", "2026-11-15", "댓글")];
    const w = weekCompare("2026-11-29", acts, [{ date: "2026-11-22", followers: 30 }, { date: "2026-11-29", followers: 50 }]);
    const posts = w.find(r => r.key === "posts");
    assert.deepEqual([posts.recent, posts.prev], [2, 2]);      // 11/23~29 · 11/16~22
    assert.equal(w.find(r => r.key === "comments").prev, 0);   // 11/15 는 두 기간 밖
    assert.equal(w.find(r => r.key === "followers").recent, 20);
    // 활동 자료가 그 전 7일을 다 덮지 못하면 «그 전» 숫자를 내지 않는다
    assert.equal(weekCompare("2026-11-29", [A("1", "2026-11-20", "게시")], []).find(r => r.key === "posts").prev, null);
});

test("일반 댓글 한도: 11/28까지 20, 11/29~12/7은 0, 12/8부터 다시 20 (나머지는 같다)", () => {
    assert.deepEqual(limitsOn("2026-11-28"), { posts: 5, follows: 12, comments: 20, dms: 40 });
    assert.deepEqual(limitsOn("2026-11-29"), { posts: 5, follows: 12, comments: 0, dms: 40 });
    assert.deepEqual(limitsOn("2026-12-07"), { posts: 8, follows: 12, comments: 0, dms: 40 });
    assert.deepEqual(limitsOn("2026-12-08"), { posts: 8, follows: 12, comments: 20, dms: 40 });
});

test("허락 DM 칸: 보낸 DM / DM 으로 받은 허락(댓글로 받은 허락은 빼고, via 없는 옛 줄은 센다)", () => {
    const acts = [A("p1", "2026-12-02", "허락", { via: "DM" }), A("p2", "2026-12-02", "허락", { via: "댓글" }),
        A("p3", "2026-12-02", "허락"), A("d1", "2026-12-02", "DM")];
    const v = dayView("2026-12-02", acts, [], [], []);
    assert.equal(v.tiles.dms, 1);
    assert.equal(v.tiles.newPermits, 3);
    assert.equal(v.tiles.dmPermits, 2);
});
