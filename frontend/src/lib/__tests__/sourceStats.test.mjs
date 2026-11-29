// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/sourceStats.test.mjs
// 관리자 «출처» 통계가 예전 등록단체 DB 페이지(build_sources_page.py)와 같은 규칙으로 세는지
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSourceStats, fieldOf, roleOf, regionLabel, matchRegion, matchField, kstDay, regionFieldTable, scheduleLabel } from "../sourceStats.ts";

const R = (o) => ({ type: "instagram", role: "group", field: "연극", score_detail: "", created_at: "2026-11-20T03:00:00Z", consent: "none", region: "부산", district: "해운대구", ...o });

test("구분·분야: 누리집 빈 칸은 기관·복합, 전시 세부 갈래는 판단 근거에서", () => {
    assert.equal(roleOf({ type: "webpage", role: null }), "기관");
    assert.equal(roleOf({ type: "instagram", role: "artist" }), "작가");
    assert.equal(fieldOf({ type: "webpage", field: null }), "복합");
    assert.equal(fieldOf({ type: "instagram", field: null }), "");
    assert.equal(fieldOf({ type: "instagram", field: "전시", score_detail: "… · 전시세부:사진(소개글에 필름 사진)" }), "사진");
    assert.equal(fieldOf({ type: "instagram", field: "연극", score_detail: "전시세부:사진(x)" }), "연극");
});

test("지역 이름과 거르기", () => {
    assert.equal(regionLabel({ region: "부산", district: null }), "부산(구 미상)");
    assert.equal(regionLabel({ region: "경남", district: null }), "경남(시군 미상)");
    assert.equal(regionLabel({ region: null }), "지역 미상");
    assert.ok(matchRegion({ region: "부산", district: "해운대구" }, "b:"));
    assert.ok(matchRegion({ region: "부산", district: null }, "b:-"));
    assert.ok(!matchRegion({ region: "부산", district: "중구" }, "b:-"));
    assert.ok(matchRegion({ region: "창원" }, "g:"));
    assert.ok(matchRegion({ region: "경남" }, "g:-"));
    assert.ok(!matchRegion({ region: "부산" }, "g:"));
    assert.ok(matchField({ type: "instagram", field: "음악" }, "big:공연"));
    assert.ok(matchField({ type: "instagram", field: "전시", score_detail: "전시세부:공예(x)" }, "f:공예"));
});

test("등록일은 한국 시간으로 센다(밤 11시 UTC 는 다음 날)", () => {
    assert.equal(kstDay("2026-11-20T15:30:00Z"), "2026-11-21");
    const s = buildSourceStats([R({ created_at: "2026-11-28T15:30:00Z" }), R({ created_at: "2026-11-10T01:00:00Z" })], "2026-11-29");
    assert.equal(s.trend.at(-1).day, "2026-11-29");
    assert.equal(s.trend.at(-1).added, 1);
    assert.equal(s.week, 1);
    assert.equal(s.trend.at(-1).total, 2);
});

test("숫자 묶음: 소규모·동의·지역·분야", () => {
    const rows = [
        R({}), R({ role: "artist", field: "전시", score_detail: "전시세부:사진(x)", consent: "temporary" }),
        R({ role: "official", field: null, region: "창원", district: null, consent: "standing" }),
        R({ type: "webpage", role: null, field: null, region: "경남", district: null }),
        R({ region: null, district: null, field: "음악" }),
    ];
    const s = buildSourceStats(rows, "2026-11-29");
    assert.equal(s.total, 5);
    assert.equal(s.small, 3);
    assert.equal(s.consented, 2);
    assert.deepEqual(s.busan.map(b => [b.label, b.total, b.small]), [["해운대구", 2, 2]]);
    assert.deepEqual(s.gyeongnam.map(b => b.label), ["창원", "시군 미상"]);
    assert.equal(s.unknownRegion, 1);
    assert.equal(s.mixed, 1);       // 누리집
    assert.equal(s.noField, 1);     // 분야 없는 기관 계정
    assert.deepEqual(s.fields.map(g => [g.big, g.total]), [["공연", 2], ["전시", 1]]);
    assert.deepEqual(s.roles[0], ["단체", 2]);
    const t = regionFieldTable(rows);
    assert.equal(t.lines.at(-1).total, 5);
    assert.deepEqual(t.lines.map(l => l.label), ["부산 소계", "해운대구", "경남 소계", "창원", "시군 미상", "지역 미상", "합계"]);
    assert.equal(regionFieldTable(rows, true).lines.at(-1).total, 3);
});

test("수집 주기 이름(collector/schedule_due.py 와 같은 뜻)", () => {
    assert.equal(scheduleLabel("daily"), "매일");
    assert.equal(scheduleLabel(null), "매일");
    assert.equal(scheduleLabel("mon,thu"), "월·목");
    assert.equal(scheduleLabel("sun"), "일");
    assert.equal(scheduleLabel("monthly"), "매월 첫 수요일");
    assert.equal(scheduleLabel("off"), "읽지 않음");
    assert.equal(scheduleLabel("abc"), "매일(모르는 값 «abc»)");
});
