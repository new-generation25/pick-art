// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/eventSeo.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { seoDescription, seoTitle, shortPeriod } from "../eventSeo.ts";

test("기간 짧게", () => {
    assert.equal(shortPeriod("2026-12-25", "2026-12-25"), "12.25");
    assert.equal(shortPeriod("2026-12-22", "2027-01-21"), "12.22~1.21");
});

test("제목: 지역·장소·기간을 붙이고, 이미 있으면 되풀이하지 않는다", () => {
    assert.equal(seoTitle({ title: "보잉보잉", region: "부산", venue: "나비아트홀", event_date_start: "2026-12-12", event_date_end: "2027-01-10" }), "보잉보잉 – 부산 나비아트홀, 12.12~1.10 | 피카");
    assert.equal(seoTitle({ title: "팔레트 김해 (Palette Gimhae)", region: "김해", venue: "김해시립김영원미술관 제1전시실", event_date_start: "2026-12-08", event_date_end: "2026-12-27" }), "팔레트 김해 (Palette Gimhae) – 김해시립김영원미술관 제1전시실, 12.8~12.27 | 피카");
});

test("제목이 길면 장소부터 빼고, 그래도 길면 행사명을 줄인다", () => {
    const long = "Kimm!nt [김민트] 개인전 《<꿈의 교집합>, 10년의 예술적 층위 프로젝트: <점, 선, 면, 잔상>의 재구성과 매체적 융합》";
    const t = seoTitle({ title: long, region: "김해", venue: "봄스테이 갤러리", event_date_start: "2026-12-24", event_date_end: "2026-12-31" });
    assert.ok(t.endsWith("… – 김해, 12.24~12.31 | 피카"), t);
    assert.ok(!t.includes("봄스테이"));
});

test("설명: 기간·장소·관람료를 앞에, 원문을 뒤에", () => {
    const d = seoDescription({ title: "x", region: "부산", venue: "BFGE음악홀", event_date_start: "2026-12-25", event_date_end: "2026-12-25", price_info: "전석 2만원", description: "공연정보\n※ 본 공연은 대관 공연입니다." });
    assert.equal(d, "2026.12.25 · 부산 BFGE음악홀 · 관람료 전석 2만원 — 공연정보 ※ 본 공연은 대관 공연입니다.");
    assert.ok(seoDescription({ title: "x", description: "가".repeat(300) }).length <= 160);
});
