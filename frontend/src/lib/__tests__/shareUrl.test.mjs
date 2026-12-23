// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/shareUrl.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { partnerTarget, shareUrl } from "../shareUrl.ts";

test("공유 주소: 있던 utm 은 지우고 share/link, 다른 값은 그대로", () => {
    assert.equal(shareUrl("https://picka.news/events/1?utm_source=threads&utm_medium=post&utm_campaign=x&region=busan#top"),
        "https://picka.news/events/1?region=busan&utm_source=share&utm_medium=link");
    assert.equal(shareUrl("https://picka.news/region/busan"), "https://picka.news/region/busan?utm_source=share&utm_medium=link");
});

test("/partner: 국내만 utm", () => {
    assert.equal(partnerTarget("KR"), "/partners?utm_source=instagram&utm_medium=dm&utm_campaign=partners");
    assert.equal(partnerTarget("US"), "/partners");
    assert.equal(partnerTarget(null), "/partners");
});
