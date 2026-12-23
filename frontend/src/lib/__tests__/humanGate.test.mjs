// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/humanGate.test.mjs
// 사람으로 본 뒤에만 센다 (2026-12-23 «로봇이 들어오면 감지해서 통계에서 빼자»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { HUMAN_WAIT_MS, createHumanGate } from "../humanGate.ts";

/** 가짜 시계·화면·타이머 */
function fakeEnv(visible = true) {
    const env = { t: 0, vis: visible, timers: [] };
    env.now = () => env.t;
    env.visible = () => env.vis;
    env.later = (fn, ms) => { const tm = { at: env.t + ms, fn, live: true }; env.timers.push(tm); return () => { tm.live = false; }; };
    env.advance = ms => {
        const end = env.t + ms;
        for (;;) {
            const next = env.timers.filter(x => x.live && x.at <= end).sort((a, b) => a.at - b.at)[0];
            if (!next) break;
            env.t = next.at; next.live = false; next.fn();
        }
        env.t = end;
    };
    return env;
}

test("화면이 보인 채 입력이 있으면 바로 보낸다(대기열에 있던 것도)", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    assert.deepEqual(sent, []);
    env.advance(1000);
    g.input();
    assert.deepEqual(sent, ["view"]);
    g.whenHuman(() => sent.push("click"));
    assert.deepEqual(sent, ["view", "click"]);
});

test("입력이 없어도 화면이 보인 채 5초가 넘으면 보낸다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    env.advance(HUMAN_WAIT_MS - 1);
    assert.deepEqual(sent, []);
    env.advance(1);
    assert.deepEqual(sent, ["view"]);
    assert.equal(g.isHuman(), true);
});

test("화면이 가려진 동안은 5초에 들어가지 않고, 가려진 채 입력해도 사람으로 보지 않는다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    env.advance(3000);
    env.vis = false; g.visibility();
    g.input();
    env.advance(60000);
    assert.deepEqual(sent, []);
    env.vis = true; g.visibility();
    env.advance(1999);
    assert.deepEqual(sent, []);
    env.advance(1);
    assert.deepEqual(sent, ["view"]);
});

test("백그라운드 탭으로 열리면 보이기 전에는 세지 않는다", () => {
    const env = fakeEnv(false);
    const g = createHumanGate(env);
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    env.advance(30000);
    assert.deepEqual(sent, []);
});

test("5초 안에 행동 없이 떠나면 대기열을 버리고 «빨리 나감» 한 번, 그 뒤에는 아무것도 보내지 않는다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    env.advance(2000);
    assert.equal(g.leave(), true);
    assert.equal(g.leave(), false);
    env.advance(10000);
    g.input();
    g.whenHuman(() => sent.push("late"));
    assert.deepEqual(sent, []);
});

test("사람으로 본 뒤 떠나면 «빨리 나감»이 아니다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    g.input();
    assert.equal(g.leave(), false);
});

test("뒤로 가기 캐시로 되살아나면 다시 기다린다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env);
    g.leave();
    g.resume();
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    env.advance(HUMAN_WAIT_MS);
    assert.deepEqual(sent, ["view"]);
});

test("같은 창에서 이미 사람으로 봤으면(human: true) 바로 보낸다", () => {
    const env = fakeEnv(true);
    const g = createHumanGate(env, { human: true });
    const sent = [];
    g.whenHuman(() => sent.push("view"));
    assert.deepEqual(sent, ["view"]);
});

test("사람으로 보는 순간 onHuman 을 한 번 부른다(창에 기억)", () => {
    const env = fakeEnv(true);
    let n = 0;
    const g = createHumanGate(env, { onHuman: () => n++ });
    g.input(); g.input();
    env.advance(HUMAN_WAIT_MS * 2);
    assert.equal(n, 1);
});
