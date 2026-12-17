// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/venueSurvey.test.mjs
// 공간 안내 설문(specs/033): 문항 고르기·검사·보낼 값
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { buildPayload, checkPart, serverErrorText, typeFromAnswer, typeOption, visibleSections } from "../venueSurvey.ts";

const copy = readFileSync(new URL("../../content/venue_survey_items.json", import.meta.url), "utf8");
// docs 원본은 작업 브랜치에만 있다(main 에는 화면용 복사본만). 없으면 비교를 건너뛴다.
const originUrl = new URL("../../../../docs/partner/venue_survey_items.json", import.meta.url);
const origin = existsSync(originUrl) ? readFileSync(originUrl, "utf8") : null;
const def = JSON.parse(copy);
const ids = (secs) => secs.flatMap(s => s.items.map(i => i.id));

test("화면용 복사본이 docs 원본과 같다", { skip: origin === null && "docs 원본 없음" }, () => {
    assert.deepEqual(JSON.parse(copy), JSON.parse(origin));
});

test("문항 94개, 유형 보기 → 유형 id", () => {
    assert.equal(def.sections.flatMap(s => s.items).length, 94);
    assert.equal(typeFromAnswer(def, typeOption(def, "music")), "music");
    assert.equal(typeFromAnswer(def, "연극 소극장"), "theater");
    assert.equal(typeFromAnswer(def, "없는 값"), null);
});

test("유형을 안 골랐으면 공통·보내기 묶음만, 고르면 그 유형 묶음이 더해진다", () => {
    const none = visibleSections(def, 1, null, {}).map(s => s.id);
    assert.deepEqual(none, ["common", "submit"]);
    const th = visibleSections(def, 1, "theater", {}).map(s => s.id);
    assert.deepEqual(th, ["common", "theater", "submit"]);
    assert.ok(!ids(visibleSections(def, 1, "theater", {})).includes("g_walkin"));
});

test("show_if: 음악 공연장 스탠딩이면 입장 순서가 열리고 박수는 닫힌다", () => {
    const a = { m_form: "스탠딩 라이브 위주" };
    const v = ids(visibleSections(def, 1, "music", a));
    assert.ok(v.includes("m_entry_order"));
    assert.ok(!v.includes("m_applause"));
    assert.ok(!v.includes("m_drink_price"));
    assert.ok(ids(visibleSections(def, 1, "music", { ...a, m_drink: "1드링크 필수" })).includes("m_drink_price"));
});

test("필수 검사: 비면 짚고, 연락처가 저장돼 있으면 다시 묻지 않는다", () => {
    const errs = checkPart(def, 1, "gallery", {});
    const need = errs.map(e => e.id);
    for (const id of ["c_programs", "c_floor", "g_walkin", "g_hours", "c_respondent", "c_contact", "c_consent"]) assert.ok(need.includes(id), id);
    assert.ok(!need.includes("g_door"));   // 선택 문항
    assert.ok(!checkPart(def, 1, "gallery", {}, { hasContact: true }).map(e => e.id).includes("c_contact"));
});

test("형식 검사: 숫자·주소·글 길이·고를 개수", () => {
    const e = checkPart(def, 1, "theater", { t_seats: "약 50", c_booking_url: "naver.com", c_entrance: "가".repeat(61) }).map(x => x.id);
    assert.ok(e.includes("t_seats") && e.includes("c_booking_url") && e.includes("c_entrance"));
    const e2 = checkPart(def, 2, "theater", { n_hardest: ["홍보", "시설", "기타"] }).map(x => x.id);
    assert.deepEqual(e2, ["n_hardest"]);
    assert.deepEqual(checkPart(def, 2, "theater", {}), []);   // 2부는 모두 선택
});

test("보낼 값: 보이는 문항만, 숫자·순서 정리, 빈 칸과 사진은 뺀다", () => {
    const a = {
        c_type: "음악 공연장(라이브홀·재즈바·작은 음악홀)", m_form: "좌석 음악회 위주", m_entry_order: "먼저 온 순",
        m_capacity: "1,200", c_programs: ["재즈", "연극"], c_entrance: "  편의점 옆 2층  ", c_transit: "", t_seats: 40,
    };
    const p = buildPayload(def, 1, "music", a);
    assert.equal(p.m_capacity, 1200);
    assert.deepEqual(p.c_programs, ["연극", "재즈"]);
    assert.equal(p.c_entrance, "편의점 옆 2층");
    assert.ok(!("m_entry_order" in p));   // 좌석 음악회면 숨는 문항
    assert.ok(!("t_seats" in p));          // 다른 유형 문항
    assert.ok(!("c_transit" in p));
    assert.ok(!("c_photos" in buildPayload(def, 2, "music", { c_photos: ["x"] })));
});

test("서버 오류 문구", () => {
    assert.match(serverErrorText("daily_limit"), /오늘은/);
    assert.match(serverErrorText('bad_value:c_floor'), /형식/);
    assert.match(serverErrorText("???"), /보내지 못했어요/);
});
