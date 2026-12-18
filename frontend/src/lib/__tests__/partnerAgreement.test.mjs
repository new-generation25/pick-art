// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/partnerAgreement.test.mjs
// 협약 신청의 활동 분야(선택, 운영자 2026-11-28): 고르지 않아도 보내지고, 목록에 있는 값만 목록 순서로 저장된다
import { test } from "node:test";
import assert from "node:assert/strict";
import { ACTIVITY_FIELD_VALUES, EMPTY_AGREEMENT, checkAgreement, toRow } from "../partnerAgreement.ts";

const ok = { ...EMPTY_AGREEMENT, applicant_type: "org", org_name: "극단 시험", official_url: "https://instagram.com/test_group", contact_name: "홍길동", contact_private: "010-0000-0000",
    agree_listing: true, agree_collect: true, agree_confirm: true, agree_privacy: true, image_use: "yes" };

test("분야를 고르지 않아도 검사를 통과하고 빈 배열로 저장된다", () => {
    assert.deepEqual(checkAgreement(ok), []);
    assert.deepEqual(toRow(ok).fields, []);
});

test("목록에 있는 값만, 목록 순서로", () => {
    const row = toRow({ ...ok, fields: ["회화·드로잉", "연극", "해킹", "연극"] });
    assert.deepEqual(row.fields, ["연극", "회화·드로잉"]);
});

test("목록은 DB 함수의 allowed 와 같은 24개(분야만 고른 «공연»·«전시», «기획» 포함)", () => {
    assert.equal(ACTIVITY_FIELD_VALUES.length, 24);
    assert.equal(new Set(ACTIVITY_FIELD_VALUES).size, 24);
    assert.deepEqual(toRow({ ...ok, fields: ["공연"] }).fields, ["공연"]);
    assert.deepEqual(toRow({ ...ok, fields: ["기획"] }).fields, ["기획"]);
});

test("빈 양식: 누구인가요·동의를 묻는다(12/18 개편으로 번호 없앰)", () => {
    const errs = checkAgreement(EMPTY_AGREEMENT);
    assert.ok(errs.some(e => e.startsWith("개인인지")));
    assert.ok(errs.some(e => e.startsWith("«전체 동의»")));
});

test("instagram.com/@계정 주소에서도 계정을 읽는다(11/28 앙상블 블랑쉬)", async () => {
    const { normInsta } = await import("../partnerAgreement.ts");
    assert.equal(normInsta("https://www.instagram.com/@ensemble__blanche"), "ensemble__blanche");
    assert.equal(normInsta("instagram.com/soundof_lele?hvrq=x"), "soundof_lele");
    assert.equal(normInsta("@Foo.Bar"), "foo.bar");
});

// 2026-12-18 신청 칸 개편(운영자 «홈페이지나 인스타 1개는 필수», 전화·이메일 하나 필수, 지역 2단계, 단체 공간 칸)
const base = { ...EMPTY_AGREEMENT, applicant_type: "org", org_name: "극단 시험", contact_name: "홍길동",
    agree_listing: true, agree_collect: true, agree_confirm: true, agree_privacy: true, image_use: "yes" };

test("인스타·홈페이지가 둘 다 비면, 전화·이메일이 둘 다 비면 막는다", async () => {
    const { LINK_REQUIRED, CONTACT_REQUIRED } = await import("../partnerAgreement.ts");
    const errs = checkAgreement(base);
    assert.ok(errs.includes(LINK_REQUIRED));
    assert.ok(errs.includes(CONTACT_REQUIRED));
    assert.deepEqual(checkAgreement({ ...base, insta_handle: "@test_group", contact_email: "a@b.kr" }), []);
    assert.deepEqual(checkAgreement({ ...base, homepage: "https://test.kr", contact_private: "010-0000-0000" }), []);
    assert.ok(checkAgreement({ ...base, homepage: "test.kr", contact_email: "a@b.kr" }).some(e => e.includes("https://")));
    assert.ok(checkAgreement({ ...base, insta_handle: "x", contact_email: "ab.kr" }).some(e => e.includes("이메일")));
});

test("저장: 공식 주소는 홈페이지, 없으면 인스타 주소. 이메일은 따로", () => {
    const r1 = toRow({ ...base, insta_handle: "@Test_Group", contact_email: "A@B.kr" });
    assert.equal(r1.insta_handle, "test_group");
    assert.equal(r1.official_url, "https://www.instagram.com/test_group/");
    assert.equal(r1.homepage, null);
    assert.equal(r1.contact_email, "a@b.kr");
    assert.equal(r1.contact_private, "");
    const r2 = toRow({ ...base, insta_handle: "tg", homepage: "https://tg.kr", contact_private: "010" });
    assert.equal(r2.official_url, "https://tg.kr");
    assert.equal(r2.homepage, "https://tg.kr");
});

test("옛 한 칸 주소(임시 저장)도 인스타·홈페이지로 읽는다", () => {
    assert.equal(toRow({ ...base, official_url: "https://instagram.com/old_one" }).insta_handle, "old_one");
    assert.equal(toRow({ ...base, official_url: "https://old.kr" }).homepage, "https://old.kr");
});

test("지역 2단계와 단체 공간 칸: 구·군은 부산일 때만, 공간 칸은 단체만", () => {
    const busan = toRow({ ...base, region: "부산", district: "해운대구", venue_name: "○○소극장", runs_space: true, space_address: "부산 해운대구 1" });
    assert.equal(busan.region, "부산"); assert.equal(busan.district, "해운대구");
    assert.equal(busan.venue_name, "○○소극장"); assert.equal(busan.runs_space, true); assert.equal(busan.space_address, "부산 해운대구 1");
    const gn = toRow({ ...base, region: "창원", district: "해운대구" });
    assert.equal(gn.district, null);
    const person = toRow({ ...base, applicant_type: "person", venue_name: "x", runs_space: true, space_address: "y" });
    assert.equal(person.venue_name, null); assert.equal(person.runs_space, false); assert.equal(person.space_address, null);
    assert.ok(!("reg_no" in person));
});

test("경남 시군 18곳 이름은 지역 목록과 같다", async () => {
    const { GN_CITIES } = await import("../partnerAgreement.ts");
    const { GN_REGIONS } = await import("../regions.ts");
    assert.equal(GN_CITIES.length, 18);
    assert.deepEqual([...GN_CITIES.map(c => c.value)].sort(), GN_REGIONS.filter(r => r !== "부산").sort());
});
