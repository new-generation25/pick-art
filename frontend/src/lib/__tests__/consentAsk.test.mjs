// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/consentAsk.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { askLabels, askState, surveyLabel } from "../consentAsk.ts";

const TODAY = "2026-12-23";
const post = (code, ai = {}, more = {}) => ({ source_url: `https://www.instagram.com/p/${code}/`, content: { ai_suggestion: { account: "@A.b", date_start: "2027-01-05", ...ai }, ...more } });
const text = (p, c) => askState(p, c, TODAY)?.text;

test("다른 행사로 DM 을 보낸 계정은 새 글에서도 표시된다", () => {
    const c = { "a.b": { state: "waiting", at: "2026-12-05", event: "옛 전시", asked: { OLD: "sent" } } };
    assert.equal(text(post("NEW"), c), "전에 DM 보냄 · 12/5 · 답 없음");
    assert.equal(text(post("OLD"), c), "답장 받는 중 · 12/5 보냄");
    assert.equal(text(post("NEW"), { "a.b": { ...c["a.b"], replied: true } }), "전에 DM 보냄 · 12/5 · 답장 있음(허락 아님)");
});
test("보낼 차례: 연락한 적 없음·전에 허락한 계정의 새 행사·댓글로만 물은 계정", () => {
    for (const c of [{}, { "a.b": { state: "ok", asked: { OLD: "yes" } } }, { "a.b": { state: null, asked: {} } }]) assert.equal(text(post("NEW"), c), "DM 보낼 차례");
});
test("보내지 않는 까닭", () => {
    assert.equal(text(post("N"), { "a.b": { state: "failed" } }), "DM 못 받는 계정");
    assert.equal(text(post("N"), { "a.b": { state: "withdrawn" } }), "허락 철회");
    assert.equal(text(post("N", { date_start: "" }), {}), "날짜 찾는 중");
    assert.equal(text(post("N", { date_start: "2026-12-12" }), {}), "끝난 행사");
});
test("3일 안에 끝나는 행사는 먼저 보낼 차례", () => {
    assert.equal(text(post("N", { date_start: "2026-12-23" }), {}), "DM 먼저 보낼 차례 · 12/23 끝남");
    assert.equal(text(post("N", { date_start: "2026-12-01", date_end: "2026-12-26" }), {}), "DM 먼저 보낼 차례 · 12/26 끝남");
    assert.equal(text(post("N", { date_start: "2026-12-27" }), {}), "DM 보낼 차례");
});
test("제보 계정 글은 공연하는 쪽 기록을 본다", () => {
    assert.equal(text(post("N", { performer: "@team" }), { team: { state: "waiting", at: "2026-12-01" } }), "전에 DM 보냄 · 12/1 · 답 없음");
});
test("기록을 못 읽으면 보낼 차례라고 하지 않는다", () => {
    assert.equal(text(post("N"), null), undefined);
    assert.equal(text(post("N", {}, { consent_ask: { status: "sent", first_at: "2026-12-23" } }), null), "답장 받는 중 · 12/23 보냄");
});
test("계정 묶음 표시와 공간 설문", () => {
    const [w, y, t, o] = ["wait", "yes", "todo", "off"].map(tone => ({ text: tone, tone }));
    assert.deepEqual(askLabels([o, t, w, null]), [w]);
    assert.deepEqual(askLabels([t, y, o]), [y, t]);
    assert.deepEqual(askLabels([o]), [o]);
    assert.equal(surveyLabel({ state: null, survey_at: "2026-12-19" }).text, "공간 설문 보냄 · 12/19");
});
