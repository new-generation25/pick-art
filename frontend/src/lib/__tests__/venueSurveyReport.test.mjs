// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/venueSurveyReport.test.mjs
// 관리자 «공간 설문» 결과 화면 계산 (2026-12-23)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { analyze, byDay, byType, isTestResponse, questionStats, GROUPS, sameAddress, todos } from "../venueSurveyReport.ts";

const def = JSON.parse(readFileSync(new URL("../../content/venue_survey_items.json", import.meta.url), "utf8"));
const base = { id: "1", nm: "모퉁이극장", type: "special", region: "부산", p1: "2026-12-23T10:07:00Z", p2: null, photos: 0, photoConsent: false, extra: [], venueAddress: null };

test("시험 응답은 뺀다", () => {
    assert.equal(isTestResponse("test", "시험공간"), true);
    assert.equal(isTestResponse("self", "ㅇ"), true);
    assert.equal(isTestResponse("target", "모퉁이극장"), false);
});

test("고친 값·맞다고 확인한 값·값 없이 고친다 한 줄을 나눈다", () => {
    const r = { ...base, answers: {}, prefill: { fee: { value: "8,000원" }, what: { value: "단관 극장" }, floor: { value: "4층" } },
        confirm: { fee: { status: "corrected", value: "조조 5,000원" }, what: { status: "confirmed" }, floor: { status: "corrected" } } };
    const a = analyze(def, r);
    assert.deepEqual(a.fixed, [{ label: "관람료·입장료", old: "8,000원", now: "조조 5,000원" }]);
    assert.equal(a.ask.length, 1);
    assert.equal(a.ask[0].label, "층");
    assert.equal(a.pre.x_what, "단관 극장");
});

test("살펴볼 것: 값 없는 고침, 동의 없는 소개 글, 다른 주소, 페이지 원하지 않음", () => {
    const r = { ...base, answers: { c_intro: "소개" }, prefill: { floor: { value: "4층" } }, venueAddress: "부산 중구 광복중앙로 15",
        confirm: { floor: { status: "corrected" }, address: { status: "corrected", value: "부산 중구 광복중앙로 13 3층" } } };
    const t = todos(def, [r], [{ nm: "스페이스 포포", note: "12/20 DM" }]);
    assert.deepEqual(t.map(x => x.badge), ["다시 물어보기", "동의 물어보기", "주소 확인", "페이지 만들지 않음"]);
    const same = { ...r, venueAddress: "부산광역시 중구 광복중앙로 13", answers: { c_intro: "소개", c_publish_consent: true }, confirm: { address: { status: "corrected", value: "부산 중구 광복중앙로 13 4층" } } };
    assert.equal(todos(def, [same], []).length, 0, "띄어쓰기만 달라도 같은 주소로 본다");
});

test("날짜별·유형별·문항별 집계", () => {
    const rs = [{ ...base, answers: { c_kids: "행사마다 다름" }, confirm: {}, prefill: {} }, { ...base, id: "2", nm: "B", type: "gallery", p1: "2026-12-21T01:00:00Z", answers: { c_kids: "가능" }, confirm: {}, prefill: {} }];
    assert.deepEqual(byDay(rs, "2026-12-20", "2026-12-23").map(d => d.n), [0, 1, 0, 1]);
    const t = byType(def, rs, [{ nm: "B", type: "gallery", sentAt: "x" }, { nm: "C", type: "gallery", sentAt: "x" }]);
    assert.deepEqual(t[0], { label: def.types.find(x => x.id === "gallery").label, sent: 2, answered: 1 });
    const q = questionStats(def, rs, GROUPS[0]).flatMap(s => s.qs).find(x => x.id === "c_kids");
    assert.equal(q.answered, 2);
    assert.equal(q.options.length, 2);
});

test("주소 견주기: 광역시·도 이름, 띄어쓰기, 층만 다른 것은 같은 곳", () => {
    assert.equal(sameAddress("부산 남구 백운포로 47 3층", "부산광역시 남구 백운포로 47 3층"), true);
    assert.equal(sameAddress("부산 중구 광복중앙로 13 3층", "부산광역시 중구 광복중앙로 13"), true);
    assert.equal(sameAddress("창원시 중앙동 71-12", "경상남도 창원시 성산구 외동반림로130번길 45"), false);
    assert.equal(sameAddress("부산 금정구 금샘로 538, 카페 셀라스 건물 지하 1층", "부산광역시 금정구 금샘로 538 지하1층"), true, "건물 이름·층 설명이 붙어도 같은 곳");
    assert.equal(sameAddress("부산 금정구 금샘로 540", "부산광역시 금정구 금샘로 538"), false);
});
