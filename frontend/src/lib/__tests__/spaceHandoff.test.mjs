// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/spaceHandoff.test.mjs
// 공간 안내 설문 ↔ 파트너십 신청: 겹치는 내용 채우기
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

// lib 끼리 부르는 주소에는 .ts 를 적지 않는다(tsc 설정) — node 가 찾도록 여기서만 붙인다
registerHooks({ resolve: (spec, ctx, next) => next(/^\.\/\w+$/.test(spec) ? `${spec}.ts` : spec, ctx) });
const { ACTIVITY_FIELD_VALUES, EMPTY_AGREEMENT, toRow } = await import("../partnerAgreement.ts");
const { agreementFillFrom, fieldsFromPrograms, fillAgreement, fitsFill, myAgreementFor, partnerStateOf, pickForSurvey, placeOf, programsFromFields, sameSpace, surveyFillFrom } = await import("../spaceHandoff.ts");

const items = JSON.parse(readFileSync(new URL("../../content/venue_survey_items.json", import.meta.url), "utf8")).sections.flatMap(s => s.items);
const PROGRAMS = items.find(i => i.id === "c_programs").options;

test("주소에서 지역·구군 — 길 이름에 속지 않는다", () => {
    assert.deepEqual(placeOf("부산 수영구 광남로 102"), { region: "부산", district: "수영구" });
    assert.deepEqual(placeOf("부산광역시 동래구 아시아드대로 250 1층"), { region: "부산", district: "동래구" });
    assert.deepEqual(placeOf("경상남도 김해시 가야로 219 2층"), { region: "김해", district: "" });
    assert.deepEqual(placeOf("경남 통영시 봉수1길 6-1"), { region: "통영", district: "" });
    assert.deepEqual(placeOf("창원시 성산구 남해로 3"), { region: "창원", district: "" });
    assert.deepEqual(placeOf("외동반림로130번길 45"), { region: "", district: "" });
    assert.deepEqual(placeOf(""), { region: "", district: "" });
});

test("여는 행사 ↔ 활동 분야: 양쪽 목록에 있는 말만 나온다", () => {
    for (const p of PROGRAMS) for (const f of fieldsFromPrograms([p])) assert.ok(ACTIVITY_FIELD_VALUES.includes(f), `${p}→${f}`);
    for (const p of PROGRAMS) assert.ok(fieldsFromPrograms([p]).length, `${p} 를 옮기지 못함`);
    for (const f of ACTIVITY_FIELD_VALUES) for (const p of programsFromFields([f])) assert.ok(PROGRAMS.includes(p), `${f}→${p}`);
    assert.deepEqual(programsFromFields(["회화·드로잉"]), ["전시"]);
});

test("활동 분야는 한 묶음만 — 화면에 안 보이는 값이 함께 보내지지 않는다", () => {
    assert.deepEqual(fieldsFromPrograms(["전시", "클래식", "마켓"], "gallery"), ["전시"]);
    assert.deepEqual(fieldsFromPrograms(["전시", "클래식", "재즈"], "salon_classical"), ["클래식·오페라", "대중음악"]);
    assert.deepEqual(fieldsFromPrograms(["마켓", "강연·북토크"], "special"), ["강연·북토크", "마켓"]);
    assert.deepEqual(fieldsFromPrograms(undefined), []);
});

const survey = { name: "갤러리 봄", insta: "@Bom.Gallery", address: "부산 해운대구 달맞이길 1", type: "gallery", respondent: "김봄 대표", contact: "010-1234-5678", phonePublic: "051-123-4567", programs: ["전시"] };

test("설문 → 신청: 빈 양식을 채우고 동의는 건드리지 않는다", () => {
    const { form, filled } = fillAgreement(EMPTY_AGREEMENT, agreementFillFrom(survey));
    assert.deepEqual(filled, ["이름", "활동 분야", "인스타그램", "활동하는 곳", "공간 주소", "담당자 이름", "전화", "공개 연락처"]);
    const row = toRow(form);
    assert.equal(row.org_name, "갤러리 봄"); assert.equal(row.insta_handle, "bom.gallery"); assert.equal(row.region, "부산"); assert.equal(row.district, "해운대구");
    assert.equal(row.runs_space, true); assert.equal(row.space_address, survey.address); assert.equal(row.contact_private, "010-1234-5678"); assert.equal(row.contact_public, "051-123-4567");
    for (const k of ["agree_listing", "agree_collect", "agree_confirm", "agree_privacy"]) assert.equal(row[k], false);
    assert.equal(row.image_use, "");
});

test("연락처 종류: 메일은 메일 칸, 인스타 계정은 전화 칸에 넣지 않는다", () => {
    assert.equal(agreementFillFrom({ ...survey, contact: "bom@example.com" }).contact_email, "bom@example.com");
    const insta = agreementFillFrom({ ...survey, contact: "@bom.gallery" });
    assert.equal(insta.contact_private, undefined); assert.equal(insta.contact_email, undefined);
});

test("이미 적은 값은 덮어쓰지 않고, 고른 지역에 다른 구·군을 섞지 않는다", () => {
    const typed = { ...EMPTY_AGREEMENT, org_name: "내가 적은 이름", region: "김해", contact_name: "이가을" };
    const { form, filled } = fillAgreement(typed, agreementFillFrom(survey));
    assert.equal(form.org_name, "내가 적은 이름"); assert.equal(form.region, "김해"); assert.equal(form.district, ""); assert.equal(form.contact_name, "이가을");
    assert.ok(!filled.includes("이름") && !filled.includes("활동하는 곳"));
});

const mine = (o) => ({ id: "a", org_name: "공간 봄", insta_handle: "bom", space_address: "부산 중구 1", contact_name: "김봄", contact_private: "010-1111-2222", contact_email: null, contact_public: "예매 문의는 DM", fields: ["연극"], status: "new", runs_space: true, withdraw_requested_at: null, ...o });

test("다른 공간을 적고 있었으면 하나도 채우지 않는다", () => {
    const a = { name: "공간 봄", insta: "bom", address: "부산 중구 1" };
    assert.ok(fitsFill({ name: "", insta: "", address: "" }, a)); assert.ok(fitsFill({ name: "공간봄", insta: "@Bom" }, a)); assert.ok(fitsFill({ address: "부산  중구 1" }, a));
    assert.ok(!fitsFill({ name: "공간 여름" }, a)); assert.ok(!fitsFill({ name: "공간 봄", insta: "@other" }, a)); assert.ok(!fitsFill({ address: "김해시 2" }, a));
});

test("신청 → 설문: 전화번호 모양이 아닌 공개 연락처는 넘기지 않는다", () => {
    const f = surveyFillFrom(mine({}));
    assert.deepEqual(f, { name: "공간 봄", insta: "bom", address: "부산 중구 1", answers: { c_respondent: "김봄", c_contact: "010-1111-2222", c_programs: ["연극"] } });
    assert.equal(surveyFillFrom(mine({ contact_public: "051-1234-5678" })).answers.c_phone_public, "051-1234-5678");
});

test("어느 신청으로 채우나: 다른 공간의 링크에는 채우지 않는다", () => {
    const a = mine({}), b = mine({ id: "b", org_name: "극단 여름", insta_handle: "summer", runs_space: false }), c = mine({ id: "c", org_name: "겨울홀", insta_handle: "winter" });
    assert.equal(pickForSurvey([a, b], { name: "다른 공간", insta: "@other" }, "a"), null);
    assert.equal(pickForSurvey([a, b], { name: "공간봄", insta: null }, null)?.id, "a");
    assert.equal(pickForSurvey([mine({ org_name: "관객조합 봄", insta_handle: null, official_url: "https://www.instagram.com/bom/?hl=ko" })], { name: "공간 봄", insta: "@bom" }, null)?.id, "a");
    assert.equal(pickForSurvey([a, b], null, null)?.id, "a");
    assert.equal(pickForSurvey([a, c], null, null), null);          // 공간이 둘이면 짐작하지 않는다
    assert.equal(pickForSurvey([a, c], null, "c")?.id, "c");
    assert.equal(pickForSurvey([mine({ withdraw_requested_at: "2026-12-24" })], null, "a"), null);
});

test("파트너십 상태와 같은 공간 판단", () => {
    assert.equal(partnerStateOf(mine({ status: "rejected" })), null);
    assert.equal(partnerStateOf(mine({ status: "confirmed", withdraw_requested_at: "x" })), "withdrawn");
    assert.equal(myAgreementFor([mine({}), mine({ id: "b", status: "confirmed" })], { name: "공간봄" })?.id, "b");
    assert.ok(sameSpace({ name: "드리운 스튜디오" }, { name: "드리운스튜디오" }));
    assert.ok(!sameSpace({ name: "갤러리", insta: "@a" }, { name: "갤러리", insta: "@b" }));
    assert.ok(!sameSpace({ name: "" }, { name: "" }));
});
