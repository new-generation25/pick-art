import test from "node:test";
import assert from "node:assert/strict";
import { fieldOf, kindOf, NO_REGION, regionCounts, splitEvidence } from "../expansion.ts";

test("발굴 때 적은 종류를 다섯으로 묶는다", () => {
    assert.equal(kindOf("venue(도서관)"), "공간");
    assert.equal(kindOf("curator"), "개인");
    assert.equal(kindOf("company"), "단체");
    assert.equal(kindOf("official"), "기관·공식 계정");
    assert.equal(kindOf(null), "단체");
});
test("분야를 묶는다", () => {
    assert.equal(fieldOf("회화·판화"), "전시·미술");
    assert.equal(fieldOf("음악·미술"), "음악");
    assert.equal(fieldOf("뮤지컬"), "연극·뮤지컬");
    assert.equal(fieldOf(null), "복합·기타");
});
test("지역은 많은 곳부터, 해외와 미확인은 맨 뒤", () => {
    const row = region => ({ region });
    const r = regionCounts([row(null), row(null), row(null), row("해외"), row("해외"), row("대구"), row("서울"), row("서울")]);
    assert.deepEqual(r.map(x => x.region), ["서울", "대구", "해외", NO_REGION]);
});
test("근거에서 주소를 떼고 원래 지역 표기를 앞에 둔다", () => {
    assert.deepEqual(splitEvidence("기사에 기반 지역 표기 · https://a.kr/b?c=1"), { text: "기사에 기반 지역 표기", link: "https://a.kr/b?c=1" });
    assert.deepEqual(splitEvidence("단체전 참여 (https://www.instagram.com/p/X/)"), { text: "단체전 참여", link: "https://www.instagram.com/p/X/" });
    assert.equal(splitEvidence("[원래 지역 표기: 울산 남구] 전시 기사").text, "울산 남구 · 전시 기사");
});
