// 실행(frontend 폴더): node --experimental-strip-types --test src/lib/__tests__/partnerDays.test.mjs
// 관리자 «협약 신청»을 날짜별로 묶고 협약 완료 건수를 센다(운영자 2026-12-06 «협약 날짜 별로 묶어서 보여줘», «완료 건수를 표시해줘»)
import { test } from "node:test";
import assert from "node:assert/strict";
import { agreementDay, groupByAgreementDay, statusCounts } from "../partnerAgreement.ts";

const a = (id, status, created_at, handled_at = null) => ({ id, status, created_at, handled_at });

test("묶는 날: 처리한 신청은 처리한 날, 처리 전은 신청한 날(한국 날짜)", () => {
    assert.equal(agreementDay(a("1", "confirmed", "2026-12-01T05:00:00Z", "2026-12-03T16:30:00Z")), "2026-12-04");
    assert.equal(agreementDay(a("2", "new", "2026-12-05T14:59:00Z")), "2026-12-05");
    assert.equal(agreementDay(a("3", "new", "2026-12-05T15:00:00Z", "2026-12-01T00:00:00Z")), "2026-12-06", "처리 전이면 handled_at 은 보지 않는다");
});

test("날짜별 묶음은 최근 날부터, 그날 협약 확인 건수", () => {
    const rows = [a("x", "new", "2026-12-05T03:00:00Z"), a("y", "confirmed", "2026-11-28T03:00:00Z", "2026-12-05T01:00:00Z"),
        a("z", "confirmed", "2026-11-27T03:00:00Z", "2026-11-28T01:00:00Z"), a("w", "rejected", "2026-11-27T03:00:00Z", "2026-11-28T02:00:00Z")];
    const g = groupByAgreementDay(rows);
    assert.deepEqual(g.map(x => [x.day, x.rows.map(r => r.id), x.confirmed]), [["2026-12-05", ["x", "y"], 1], ["2026-11-28", ["z", "w"], 1]]);
    assert.deepEqual(statusCounts(rows), { new: 1, confirmed: 2, rejected: 1, withdrawn: 0 });
});
