// 우표첩 접근 규칙 시험 (specs/035 SC-003). 운영 DB 를 쓰지 않는다: 메모리에서 도는 Postgres(PGlite)에 migration 을 그대로 적용한다.
// 실행: node supabase/tests/stamps_rls.mjs <@electric-sql/pglite 가 있는 폴더>
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const need = createRequire(path.resolve(process.argv[2] || ".", "x.js"));
const { PGlite } = await import(pathToFileURL(need.resolve("@electric-sql/pglite")).href);
const sql = fs.readFileSync(new URL("../migrations/20261225100000_stamps.sql", import.meta.url), "utf8");
const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", ADMIN = "cccccccc-0000-4000-8000-000000000003";
const E1 = "e1e1e1e1-0000-4000-8000-000000000001", E2 = "e2e2e2e2-0000-4000-8000-000000000002";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY);
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('test.uid', true), '')::uuid $$;
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT auth.uid() = '${ADMIN}'::uuid $$;
CREATE TABLE public.events (id uuid PRIMARY KEY, title text);
CREATE TABLE public.site_counts_daily (day date, kind text, n int, PRIMARY KEY (day, kind), CONSTRAINT site_counts_daily_kind_check CHECK (kind <> ''));
CREATE TABLE public.push_sent (user_id uuid, kind text, ref text, CONSTRAINT push_sent_kind_check CHECK (kind <> ''));
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
INSERT INTO auth.users VALUES ('${A}'), ('${B}'), ('${ADMIN}');
INSERT INTO public.events VALUES ('${E1}', '하나'), ('${E2}', '둘');`);
await db.exec(sql);
await db.exec(sql);   // 두 번 적용해도 된다

const setStart = d => db.exec(`CREATE OR REPLACE FUNCTION public.stamps_start() RETURNS date LANGUAGE sql IMMUTABLE AS $$ SELECT date '${d}' $$`);
async function as(uid, q, args) {
    await db.exec(`SELECT set_config('test.uid', '${uid || ""}', false); SET ROLE ${uid ? "authenticated" : "anon"}`);
    try { const r = await db.query(q, args); return { rows: r.rows, n: r.affectedRows }; }
    catch (e) { return { error: e.code }; }
    finally { await db.exec("RESET ROLE"); }
}
const add = (uid, ev, day = "2026-12-20", extra = "") => as(uid, `INSERT INTO stamps (event_id, title, seen_on ${extra && ", note"}) VALUES ($1, '제목', $2 ${extra && ", '" + extra + "'"})`, [ev, day]);
let n = 0; const ok = (name, v) => { assert.ok(v, name); n++; console.log("✔", name); };

await setStart("2999-01-01");
ok("시행일 전에는 본인도 넣을 수 없다", (await add(A, E1)).error === "42501");
await setStart("2020-01-01");
ok("시행일부터 본인은 넣을 수 있다", (await add(A, E1)).n === 1);
ok("비로그인은 넣을 수 없다", (await add("", E1)).error === "42501");
ok("비로그인은 읽을 수 없다", (await as("", "SELECT * FROM stamps")).error === "42501");
ok("남의 이름으로 넣을 수 없다", (await as(B, `INSERT INTO stamps (user_id, title, seen_on) VALUES ('${A}', 'x', '2026-12-20')`)).error === "42501");
ok("다른 회원에게는 보이지 않는다", (await as(B, "SELECT * FROM stamps")).rows.length === 0);
ok("관리자에게도 보이지 않는다", (await as(ADMIN, "SELECT * FROM stamps")).rows.length === 0);
ok("다른 회원은 고칠 수 없다", (await as(B, "UPDATE stamps SET note = 'x'")).n === 0);
ok("다른 회원은 지울 수 없다", (await as(B, "DELETE FROM stamps")).n === 0);
ok("비로그인은 고치거나 지울 수 없다", (await as("", "UPDATE stamps SET note = 'x'")).error === "42501" && (await as("", "DELETE FROM stamps")).error === "42501");
ok("주인을 바꿀 수 없다", (await as(A, `UPDATE stamps SET user_id = '${B}'`)).error === "42501");
ok("본인은 고칠 수 있다", (await as(A, "UPDATE stamps SET note = '좋았다', who = 'solo'")).n === 1);
ok("같은 행사 같은 날은 한 장", (await add(A, E1)).error === "23505");
ok("같은 우표를 다시 보내면 그냥 지나간다", (await as(A, `INSERT INTO stamps (event_id, title, seen_on) VALUES ('${E1}', '제목', '2026-12-20') ON CONFLICT (user_id, event_id, seen_on) DO NOTHING`)).n === 0);
ok("다른 날은 한 장 더", (await add(A, E1, "2026-12-21")).n === 1);
ok("다른 회원도 같은 행사 우표를 붙인다", (await add(B, E1)).n === 1);
ok("직접 적은 것은 같은 날 여러 장", (await add(A, null)).n === 1 && (await add(A, null)).n === 1);
ok("내일 날짜는 안 된다", (await add(A, E2, "2999-01-01")).error === "42501");
ok("한 줄은 80자까지", (await add(A, E2, "2026-12-20", "가".repeat(81))).error === "23514" && (await add(A, E2, "2026-12-20", "가".repeat(80))).n === 1);
const SAME = "11111111-2222-4333-8444-555555555555", put = uid => as(uid, `INSERT INTO stamps (id, title, seen_on) VALUES ('${SAME}', '같은 번호', '2026-12-19') ON CONFLICT (user_id, id) DO NOTHING RETURNING id`);
ok("번호가 같아도 회원마다 한 장씩, 다시 보내면 지나간다", (await put(A)).rows.length === 1 && (await put(B)).rows.length === 1 && (await put(A)).rows.length === 0);
ok("시행일인지 물어볼 수 있다", (await as(A, "SELECT stamps_open() AS o")).rows[0].o === true);
await db.query("DELETE FROM events WHERE id = $1", [E1]);
const left = (await as(A, "SELECT * FROM stamps WHERE title = '제목' AND event_id IS NULL")).rows;
ok("행사가 지워져도 우표가 남는다", left.length === 4 && left.some(r => r.note === "좋았다"));
ok("합계는 관리자만", (await as(A, "SELECT * FROM admin_stamp_stats()")).error === "42501" && (await as("", "SELECT * FROM admin_stamp_stats()")).error === "42501");
await db.exec(`DELETE FROM stamps; INSERT INTO stamps (user_id, title, seen_on, made_at) VALUES
 ('${A}', 'a', '2026-01-01', now() - interval '60 days'), ('${A}', 'b', '2026-01-02', now() - interval '40 days'),
 ('${B}', 'c', '2026-01-01', now() - interval '60 days'), ('${B}', 'd', '2026-01-02', now() - interval '5 days'), ('${ADMIN}', 'e', '2026-01-02', now())`);
const st = (await as(ADMIN, "SELECT * FROM admin_stamp_stats()")).rows[0];
ok("한 달 안에 두 번째: 둘 가운데 하나", [st.members, st.stamps, st.first_month, st.second_month].join() === "3,5,2,1");
await as(A, "SELECT count_site('stamp_added')"); await as(ADMIN, "SELECT count_site('stamp_added')"); await as("", "SELECT count_site('stamp_added')");
ok("붙인 횟수는 합계로, 관리자는 뺀다", (await db.query("SELECT n FROM site_counts_daily WHERE kind = 'stamp_added'")).rows[0].n === 2);
await db.exec(fs.readFileSync(new URL("../migrations/20261225240000_push_show_after.sql", import.meta.url), "utf8"));
const kind = k => db.query("INSERT INTO push_sent VALUES ($1, $2, 'x')", [A, k]).then(() => true, () => false);
ok("보낸 기록은 다섯 종류만 받는다", (await Promise.all(["favorite_eve", "weekend", "venue_new", "favorite_ending", "show_after"].map(kind))).every(Boolean) && !(await kind("other")));
await db.query("DELETE FROM auth.users WHERE id = $1", [A]);
ok("탈퇴하면 함께 지워진다", (await db.query("SELECT 1 FROM stamps WHERE user_id = $1", [A])).rows.length === 0);
console.log(`${n}개 통과`);
