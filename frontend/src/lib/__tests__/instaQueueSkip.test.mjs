// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/instaQueueSkip.test.mjs
// 12/7 〈크리스마스 겨울이야기〉: 같은 출처가 전날 게시됐는데 경고 없이 승인됐고, 건너뛴 이유가 «같은 출처 주 1건»뿐이었다
import { test } from "node:test";
import assert from "node:assert/strict";
import { sameSourceFreeFrom, skipText, warningsOf } from "../instaQueue.ts";

const TODAY = "2026-12-07";
let n = 0;
const row = (o) => ({
    id: `r${++n}`, event_id: `e${n}`, kind: "feed", title: "t", region: "부산", source_account: "@music_piano_pedagogy", mentions: [],
    caption: "", card_urls: [], why: null, consent_basis: "허락 DM", status: "queued", planned_date: TODAY, slot: 1,
    assigned_by: "auto", note: null, skipped_reason: null, posted_url: null, posted_at: null, created_by: null,
    created_at: "2026-12-05T00:00:00Z", updated_at: "", updated_by: null, ...o,
});
const posted = row({ title: "Adieu 2026", status: "posted", planned_date: "2026-12-06", posted_at: "2026-12-06T03:08:35Z" });

test("어제 게시한 같은 출처 줄도 경고에 센다", () => {
    const r = row({ status: "approved" });
    const w = warningsOf(r, [r, posted], undefined, TODAY);
    assert.equal(w[0]?.code, "same_source");
    assert.match(w[0].text, /12\/6에 올라갔습니다/);
    assert.match(w[0].text, /12\/13부터/);
});

test("건너뛴 이유: 누구 때문에, 언제부터", () => {
    const r = row({ status: "skipped", skipped_reason: "같은 출처 주 1건" });
    const t = skipText(r, [r, posted], TODAY);
    assert.match(t, /〈Adieu 2026〉가 12\/6에/);
    assert.match(t, /12\/13부터 올릴 수 있습니다/);
    assert.equal(sameSourceFreeFrom([r, posted], r.source_account, r.id), "2026-12-13");
});

test("사유만 있는 건너뜀은 그대로 + 할 일", () => {
    const r = row({ status: "skipped", skipped_reason: "허락 없음" });
    assert.match(skipText(r, [r], TODAY), /허락 없음.*승인하면 «올라갈 것»에서 날짜를 다시/);
});
