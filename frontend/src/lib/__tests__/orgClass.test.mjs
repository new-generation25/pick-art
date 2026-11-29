// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/orgClass.test.mjs
// 단체·개인을 공연장·전시장·분야로 묶는 규칙
import { test } from "node:test";
import assert from "node:assert/strict";
import { classifyOrg, groupOfEvent, groupOfPartnerField, groupOfSourceField, normName, UNCLASSIFIED } from "../orgClass.ts";

const none = { eventGroups: {}, eventCats: {} };

test("묶음 제목", () => {
    assert.equal(groupOfEvent("공연", "클래식·오페라"), "음악");
    assert.equal(groupOfEvent("공연", null), "공연 기타");
    assert.equal(groupOfEvent("전시", "사진"), "전시");
    assert.equal(groupOfPartnerField("회화·드로잉"), "전시");
    assert.equal(groupOfSourceField("복합"), null);
    assert.equal(groupOfSourceField("전통"), "국악·전통");
    assert.equal(normName("(재) 스페이스 167"), "스페이스167");
});

test("공간: 이름 → 장소 목록 + 행사 대분류", () => {
    assert.equal(classifyOrg({ name: "회현동소극장", kind: "단체" }, none, new Set()).space, "공연장");
    assert.equal(classifyOrg({ name: "갤러리 이듬", kind: "단체" }, none, new Set()).space, "전시장");
    const v = new Set([normName("스페이스 167")]);
    assert.equal(classifyOrg({ name: "스페이스167", kind: "단체" }, { eventGroups: { 전시: 3 }, eventCats: { 전시: 3, 공연: 1 } }, v).space, "전시장");
    assert.equal(classifyOrg({ name: "스페이스167", kind: "단체" }, { eventGroups: {}, eventCats: {} }, v).space, "공연장");
    assert.equal(classifyOrg({ name: "극단 해연", kind: "단체" }, none, new Set()).space, null);
    assert.equal(classifyOrg({ name: "아무개 극장", kind: "개인" }, none, new Set()).space, null);   // 개인은 공간으로 보지 않는다
    // 재단은 공간으로 가르지 않고(운영자 11/29 «재단은 빼»), 괄호 안 공간 이름도 쓰지 않는다
    assert.equal(classifyOrg({ name: "창원문화재단(성산아트홀·3.15아트센터)", kind: "기관" }, { eventGroups: {}, eventCats: { 공연: 9 } }, new Set([normName("성산아트홀")])).space, null);
    // 예외: 재단 이름표만 붙은 공간 그 자체(장소 목록과 이름이 같음)는 공연장(운영자 11/29 «영화의전당은 다시 넣어»)
    assert.equal(classifyOrg({ name: "(재)영화의전당", kind: "기관" }, { eventGroups: {}, eventCats: { 공연: 5, 전시: 1 } }, new Set([normName("영화의전당")])).space, "공연장");
    assert.equal(classifyOrg({ name: "(재)부산문화회관", kind: "기관" }, none, new Set()).space, null);
    assert.equal(classifyOrg({ name: "부산광역시(부산시민회관 소극장)", kind: "기관" }, none, new Set()).space, null);
    assert.equal(classifyOrg({ name: "거제문화예술회관", kind: "기관" }, none, new Set()).space, "공연장");
    assert.equal(classifyOrg({ name: "재단 소속 연극팀", kind: "단체" }, { eventGroups: { 연극: 2 }, eventCats: { 공연: 2 } }, new Set()).field, "연극");   // 분야별에는 남는다
});

test("분야: 협약 신청 → 행사 → 출처 → 분류 안 됨", () => {
    const f = { eventGroups: { 연극: 5, 음악: 1 }, eventCats: { 공연: 6 }, partner: { applicant_type: "person", fields: ["회화·드로잉", "사진"] }, sourceField: "음악" };
    const c = classifyOrg({ name: "김작가", kind: "단체" }, f, new Set());
    assert.deepEqual([c.person, c.field, c.fieldBasis], [true, "전시", "협약 신청"]);
    assert.equal(classifyOrg({ name: "극단 해연", kind: "단체" }, { ...f, partner: null }, new Set()).field, "연극");
    assert.equal(classifyOrg({ name: "x", kind: "단체" }, { eventGroups: {}, eventCats: {}, sourceField: "공예" }, new Set()).fieldBasis, "출처");
    assert.equal(classifyOrg({ name: "x", kind: "단체" }, none, new Set()).field, UNCLASSIFIED);
});

test("출처 공간: 이름·장소 목록, 작가·제보·재단 제외", async () => {
    const { sourceSpace } = await import("../orgClass.ts");
    assert.equal(sourceSpace("회현동소극장", "group", new Set()), "공연장");
    assert.equal(sourceSpace("갤러리 이듬", "official", new Set()), "전시장");
    assert.equal(sourceSpace("김작가 극장", "artist", new Set()), null);
    assert.equal(sourceSpace("창원문화재단", "official", new Set()), null);
    const v = new Set([normName("스페이스 167")]);
    assert.equal(sourceSpace("스페이스167", "group", v, true), "전시장");
    assert.equal(sourceSpace("스페이스167", "group", v, false), "공연장");
    assert.equal(sourceSpace("극단 해연", "group", new Set()), null);
});
