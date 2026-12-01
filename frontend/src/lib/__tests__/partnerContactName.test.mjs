// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/partnerContactName.test.mjs
// 협약 신청 «담당자 이름»(필수, 운영자 2026-12-01 «협약하는 사람 이름도 입력칸을 만들어»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_AGREEMENT, checkAgreement, toRow } from "../partnerAgreement.ts";

const ok = {
    ...EMPTY_AGREEMENT, applicant_type: "org", org_name: "모퉁이극장", official_url: "https://instagram.com/corner_theater",
    contact_name: "  홍길동 ", contact_private: "010-0000-0000", image_use: "yes",
    agree_listing: true, agree_collect: true, agree_confirm: true, agree_privacy: true,
};

test("이름이 있으면 통과, 저장 값은 앞뒤 빈칸을 뺀다", () => {
    assert.deepEqual(checkAgreement(ok), []);
    assert.equal(toRow(ok).contact_name, "홍길동");
});

test("이름이 비면 막는다(개인·단체 모두)", () => {
    for (const t of ["org", "person"]) {
        const errs = checkAgreement({ ...ok, applicant_type: t, contact_name: "   " });
        assert.ok(errs.includes("담당자 이름을 적어 주세요."), t);
    }
});

test("빈 양식에는 이름 칸이 있고, 60자를 넘기면 자른다", () => {
    assert.equal(EMPTY_AGREEMENT.contact_name, "");
    assert.equal(toRow({ ...ok, contact_name: "가".repeat(80) }).contact_name.length, 60);
});
