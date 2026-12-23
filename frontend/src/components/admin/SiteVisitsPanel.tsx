"use client";

import { Empty, Fold, LinkPill, SectionHead, StatBand, Table } from "@/components/admin/ui";
import { dayTime } from "@/lib/adminTime";

// 사이트 방문 (specs/011 FR-001). 수집기 tools/publish_site_visits.py 가 Vercel Web Analytics 합계를 하루 두 번 올린다(쿠키 없음, 사람 단위 기록 없음)
type Count = { visitors: number; pageviews: number };
export type SiteVisits = {
    summary: { d7: Count; d30: Count; month: Count; abroad_d30?: Count };
    /** 들어온 곳 묶음(2026-12-23~): 인스타그램(인스타 앱 포함)·구글 검색·Threads·페이스북·네이버·카카오·출처 표시 없음 */
    channels?: ({ key: string } & Count)[];
    daily: ({ date: string } & Count)[];
    monthly: ({ month: string } & Count)[];
    pages: ({ key: string } & Count)[];
    referrers: ({ key: string } & Count)[];
    devices: ({ key: string } & Count)[];
};
const VERCEL_ANALYTICS = "https://vercel.com/new-generation25s-projects/pick-art/analytics";
const DEVICE: Record<string, string> = { mobile: "휴대폰", desktop: "컴퓨터", tablet: "태블릿" };
const PAGE: Record<string, string> = { "/": "홈", "/map": "지도", "/login": "로그인 화면", "/auth/callback": "로그인 마침", "/welcome": "가입 화면", "/partners": "협약 안내", "/me": "내 정보" };
const label = (k: string) => (k === "Others" ? "기타" : k);
const n = (v: number) => v.toLocaleString("ko-KR");

function TopTable({ title, rows, name = label }: { title: string; rows: ({ key: string } & Count)[]; name?: (k: string) => string }) {
    return (
        <Table caption={`${title}, 최근 30일`} head={[{ label: title }, { label: "방문자", num: true }, { label: "본 횟수", num: true }]}>
            {rows.length === 0 && <tr><td colSpan={3} className="text-ink-soft">없음</td></tr>}
            {rows.map(r => (
                <tr key={r.key}>
                    <td className="[overflow-wrap:anywhere]" title={r.key}>{name(r.key)}</td>
                    <td className="pica-num text-right">{n(r.visitors)}</td>
                    <td className="pica-num text-right text-ink-soft">{n(r.pageviews)}</td>
                </tr>
            ))}
        </Table>
    );
}

export function SiteVisitsPanel({ data, updatedAt }: { data: SiteVisits | undefined; updatedAt?: string }) {
    const link = <LinkPill href={VERCEL_ANALYTICS} external>Vercel에서 자세히</LinkPill>;
    if (!data?.summary) {
        return (
            <>
                <SectionHead id="site-visits" title="사이트 방문" right={link} />
                <Empty>방문 숫자가 아직 올라오지 않았습니다. 정기 실행이 하루 두 번 올립니다.</Empty>
            </>
        );
    }
    const stat = (label: string, c: Count) => ({ label, value: `${n(c.visitors)}명`, sub: `페이지 ${n(c.pageviews)}회` });
    const { d7, d30, month, abroad_d30: abroad } = data.summary;
    return (
        <>
            <SectionHead id="site-visits" title="사이트 방문" sub={`국내 접속만${updatedAt ? ` · ${dayTime(updatedAt)} 기준` : ""}`} right={link} />
            <StatBand items={[stat("최근 7일", d7), stat("최근 30일", d30), stat("이번 달", month),
                // 2026-12-23 부터 국내 접속만 — 해외 자동 접속(메타 서버의 DM 링크 검사 등)이 섞여 있었다. 지난 날짜도 국내 기준으로 다시 셌다
                ...(abroad ? [{ label: "뺀 해외 접속", value: `${n(abroad.visitors)}명`, sub: "최근 30일 · 자동 접속 등" }] : [])]} />
            <div className="mt-2.5 grid items-start gap-2.5 md:grid-cols-3">
                <TopTable title="많이 본 페이지" rows={data.pages} name={k => PAGE[k] ?? label(k)} />
                <TopTable title="들어온 주소" rows={data.referrers} />
                <TopTable title="기기" rows={data.devices} name={k => DEVICE[k] ?? label(k)} />
            </div>
            <Fold title="방문을 세는 기준">
                <p className="max-w-3xl text-[13px] leading-relaxed text-ink-soft">방문 집계 서비스(Vercel)가 쿠키 없이 센 합계입니다. 표 셋은 최근 30일이고, 날짜는 세계 표준시(한국보다 9시간 늦음) 기준입니다. 12/23부터 국내 접속만 세고, 지난 날짜도 같은 기준으로 다시 셌습니다.</p>
            </Fold>
        </>
    );
}
