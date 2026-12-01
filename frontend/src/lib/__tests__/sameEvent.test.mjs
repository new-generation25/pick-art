// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/sameEvent.test.mjs
// 공개 판단: 같은 계정·같은 행사 게시물 묶기 (specs/029, 운영자 2026-12-01 «모두 같은 행사잖아»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { groupSameEvent, sameEvent, titleKey } from "../sameEvent.ts";

let n = 0;
const post = (account, title, extra = {}, bucket = "consent", top = {}) => ({
    id: `p${++n}`, collected_at: `2026-12-01T0${n % 10}:00:00Z`, image_urls: [],
    content: { title, description: "본문", review_bucket: bucket, ai_suggestion: { account, ...extra }, ...top },
});

test("제목 비교는 띄어쓰기·기호·이모지를 뺀다", () => {
    assert.equal(titleKey("🎄 2026 DRIUN YEAR-END PERFORMANCE"), "2026driunyearendperformance");
    assert.equal(titleKey("김지원 제11회 개인전 《유쾌한, 그 고요》"), "김지원제11회개인전유쾌한그고요");
});

test("김지원 7건(제목 6 + 부제 붙은 1, 사람 판단·동의 필요 섞임)은 한 묶음, 대표는 날짜·장소 있는 글", () => {
    const list = [
        ...Array.from({ length: 5 }, () => post("kimjiwon9800", "김지원 제11회 개인전")),
        post("kimjiwon9800", "김지원 제11회 개인전", { date_start: "2026-12-04", date_end: "2026-12-18", venue: "스페이스 장천" }),
        post("kimjiwon9800", "김지원 제11회 개인전 《유쾌한, 그 고요》", { date_start: "2026-12-04", date_end: "2026-12-18" }, "human"),
    ];
    const g = groupSameEvent(list);
    assert.equal(g.length, 1);
    assert.equal(g[0].others.length, 6);
    assert.equal(g[0].rep.id, list[5].id);
    assert.equal(g[0].bucket, "consent");   // 동의 필요가 사람 판단보다 엄하다
    assert.equal(g[0].key, list[0].id);
});

test("뒷부분이 다른 제목·다른 계정·안 겹치는 기간·짧은 제목은 묶지 않는다", () => {
    assert.ok(!sameEvent(post("a", "정기공연 <햄릿>"), post("a", "정기공연 <맥베스>")));
    assert.ok(!sameEvent(post("a", "김지원 제11회 개인전"), post("b", "김지원 제11회 개인전")));
    assert.ok(!sameEvent(post("a", "정기 공연 안내", { date_start: "2026-12-01", date_end: "2026-12-02" }),
        post("a", "정기 공연 안내", { date_start: "2027-01-10", date_end: "2027-01-11" })));
    assert.ok(sameEvent(post("a", "정기 공연 안내", { date_start: "2026-12-01", date_end: "2026-12-05" }),
        post("a", "정기 공연 안내", { date_start: "2026-12-05" })));
    assert.ok(!sameEvent(post("a", "공연"), post("a", "공연 안내")));   // 짧은 쪽이 5자 미만
    assert.ok(!sameEvent(post("", "같은 제목 행사"), post("", "같은 제목 행사")));   // 계정 모름
});

test("대표: 승인한 글 > 날짜 > 장소 > 포스터", () => {
    const plain = post("x", "연말 콘서트 공연");
    const poster = post("x", "연말 콘서트 공연", { poster_url: "https://x/p.jpg" });
    const venue = post("x", "연말 콘서트 공연", { venue: "홀" });
    const dated = post("x", "연말 콘서트 공연", { date_start: "2026-12-20", date_end: "2026-12-20" });
    const approved = post("x", "연말 콘서트 공연", {}, "consent", { publish_approved_at: "2026-12-01T08:00:00Z" });
    assert.equal(groupSameEvent([plain, poster]).at(0).rep.id, poster.id);
    assert.equal(groupSameEvent([plain, poster, venue]).at(0).rep.id, venue.id);
    assert.equal(groupSameEvent([plain, poster, venue, dated]).at(0).rep.id, dated.id);
    assert.equal(groupSameEvent([plain, poster, venue, dated, approved]).at(0).rep.id, approved.id);
});

test("pick 은 대표를 바꾸고, split 은 묶음을 푼다", () => {
    const a = post("y", "부산30주년 기념공연"), b = post("y", "부산30주년 기념공연", { venue: "극장" }), c = post("z", "다른 계정 행사 이름");
    const g = groupSameEvent([a, b, c], { [a.id]: a.id });
    assert.equal(g.length, 2);
    assert.equal(g[0].rep.id, a.id);
    assert.deepEqual(g[0].others.map(p => p.id), [b.id]);
    const s = groupSameEvent([a, b, c], {}, new Set([a.id]));
    assert.deepEqual(s.map(x => [x.key, x.others.length]), [[a.id, 0], [b.id, 0], [c.id, 0]]);
});
