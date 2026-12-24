import { test } from "node:test";
import assert from "node:assert/strict";
import { RELOAD_GAP, isMissingFile, shouldReload } from "../chunkError.ts";

const gone = { name: "ChunkLoadError", message: "Loading chunk 123 failed." };
const now = 1_800_000_000_000;

test("없어진 파일 오류만 알아본다", () => {
    assert.ok(isMissingFile(gone));
    assert.ok(isMissingFile({ name: "Error", message: "Failed to load chunk /_next/static/chunks/a1.js from module 5" }));
    assert.ok(isMissingFile({ name: "TypeError", message: "Failed to fetch dynamically imported module: https://x/y.js" }));
    assert.ok(!isMissingFile({ name: "TypeError", message: "Failed to fetch" }));
    assert.ok(!isMissingFile(null));
});
test("보기만 하는 화면에서만 저절로 새로 고친다", () => {
    for (const p of ["/", "/region/gimhae", "/events/abc", "/venues", "/venues/abc", "/orgs/abc"]) assert.ok(shouldReload(gone, p, null, now), p);
    for (const p of ["/venue-survey/tok", "/venue-survey", "/partner", "/partners", "/tip", "/login", "/signup", "/me", "/settings", "/welcome", "/admin", "/admin/collected"]) assert.ok(!shouldReload(gone, p, null, now), p);
});
test("10분 안에는 한 번만, 다른 오류에는 하지 않는다", () => {
    assert.ok(!shouldReload(gone, "/", String(now - 1000), now));
    assert.ok(shouldReload(gone, "/", String(now - RELOAD_GAP - 1), now));
    assert.ok(!shouldReload(gone, "/", null, now, false));   // 인터넷이 끊겼을 때
    assert.ok(!shouldReload({ name: "Error", message: "x" }, "/", null, now));
});
