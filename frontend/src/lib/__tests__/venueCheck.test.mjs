// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/venueCheck.test.mjs
// «사람 판단» 자세히 보기: venue_check.hint 가 객체여도 한 줄 글자로 (2026-12-01 «화면을 불러오지 못했어요»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { venueHintText, venueNoteText } from "../venueCheck.ts";

test("수집기가 적는 객체 모양을 한 줄로", () => {
    assert.equal(venueHintText({ in: ["부산"], out: ["대구"], gn_word: false, account_region: null }), "글에 나온 부산·경남 지명: 부산 · 밖 지명: 대구");
    assert.equal(venueHintText({ in: [], out: [], gn_word: true, account_region: "김해시" }), "«경남» 낱말 있음 · 계정 지역: 김해시");
});

test("빈 단서·이상한 값은 빈 글자, 문자열은 그대로", () => {
    assert.equal(venueHintText({ in: [], out: [], gn_word: false, account_region: null }), "");
    for (const v of [null, undefined, 3, ["부산"], { in: "부산" }]) assert.equal(venueHintText(v), "");
    assert.equal(venueHintText(" 예전 문자열 "), "예전 문자열");
    assert.equal(venueNoteText({ x: 1 }), "");
    assert.equal(venueNoteText("이름이 맞는 장소가 검색되지 않음"), "이름이 맞는 장소가 검색되지 않음");
});
