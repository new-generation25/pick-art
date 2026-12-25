// 보관 기한 정리 시험. 운영 DB 를 쓰지 않는다: 메모리에서 도는 Postgres(PGlite)에 migration 을 그대로 적용한다.
// 실행: node supabase/tests/usage_cleanup.mjs <@electric-sql/pglite 가 있는 폴더>
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const need = createRequire(path.resolve(process.argv[2] || ".", "x.js"));
const { PGlite } = await import(pathToFileURL(need.resolve("@electric-sql/pglite")).href);
const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const sql = read("../migrations/20261225250000_push_sent_cleanup.sql");
const U = "aaaaaaaa-0000-4000-8000-000000000001";
const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
CREATE FUNCTION public.is_admin() RETURNS boolean LANGUAGE sql AS $$ SELECT current_setting('test.admin', true) = 'y' $$;
CREATE TABLE public.member_days (day date); CREATE TABLE public.search_terms_daily (day date);
CREATE TABLE public.push_subscriptions (user_id uuid, fail_count int DEFAULT 0);
CREATE TABLE public.push_sent (user_id uuid, kind text, ref text, sent_at timestamptz);
INSERT INTO member_days SELECT (now() AT TIME ZONE 'Asia/Seoul')::date - n FROM unnest(ARRAY[1, 380, 420]) n;
INSERT INTO search_terms_daily SELECT (now() AT TIME ZONE 'Asia/Seoul')::date - n FROM unnest(ARRAY[1, 90, 91]) n;
INSERT INTO push_sent SELECT '${U}', 'weekend', n::text, now() - make_interval(hours => n) FROM unnest(ARRAY[1, 72, 479, 481, 700]) n;`);
await db.exec(sql); await db.exec(sql);   // 두 번 적용해도 된다
let n = 0; const ok = (name, v) => { assert.ok(v, name); n++; console.log("✔", name); };
const days = async t => (await db.query(`SELECT count(*)::int c FROM ${t}`)).rows[0].c;

await db.exec("SELECT set_config('test.admin', 'y', false)");
const before = (await db.query("SELECT admin_push_stats() s")).rows[0].s.sent.reduce((a, r) => a + r.n, 0);
ok("알림 통계는 20일 안 기록만 센다", before === 3);
const r = (await db.query("SELECT usage_log_cleanup() r")).rows[0].r;
ok("20일이 지난 알림 기록 두 줄만 지운다", r.push_sent === 2 && (await db.query("SELECT ref FROM push_sent ORDER BY ref::int")).rows.map(x => x.ref).join() === "1,72,479");
ok("방문 13개월·검색어 90일 기한은 그대로다", r.member_days === 1 && r.search_terms_daily === 1 && await days("member_days") === 2 && await days("search_terms_daily") === 2);
ok("다시 불러도 더 지우지 않는다", (await db.query("SELECT usage_log_cleanup() r")).rows[0].r.push_sent === 0);
for (const role of ["anon", "authenticated"]) {
    await db.exec(`SET ROLE ${role}`);
    ok(`${role} 는 정리를 부를 수 없다`, await db.query("SELECT usage_log_cleanup()").then(() => false, e => e.code === "42501"));
    await db.exec("RESET ROLE");
}
const page = read("../../frontend/src/app/privacy/page.tsx");
ok("처리방침에 적은 보관 기한과 같다", page.includes("보낸 기록은 20일 뒤 지웁니다") && /push_sent WHERE sent_at < now\(\) - interval '20 days'/.test(sql));
console.log(`${n}개 통과`);
