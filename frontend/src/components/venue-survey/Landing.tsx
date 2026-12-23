import Link from "next/link";

// 공간 안내 설문 랜딩 문구 (specs/033). 원본: docs/partner/venue_survey_landing.md — 문구를 고칠 때는 원본도 함께 고친다.
// «약속» 세 가지(싣기 전에 보여 드림·결과 먼저 보내 드림·7일 안에 내림)는 2026-12-17 운영자 «그대로 배포해»로 확인됐다.
// 2026-12-18 운영자 «partners 페이지 처럼 디자인 정리해»: /partners 개편(시안 docs/design/partners_landing_2026-12-18)과 같은 모양으로 —
// 큰 숫자, 짧은 문단, 쓰임 카드, 번호 카드, 초록 약속 면, 카드 FAQ. 문구는 그대로 두고 배치만 바꿨다.

export type LandingStats = { events: number; venues: number } | null;

const eyebrow = "text-[13px] font-bold tracking-[0.02em] text-accent";
const h2 = "pica-display text-[26px] leading-[1.3] text-ink";
const body = "text-[16px] leading-[1.7] text-ink";
const card = "rounded-[20px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.06)]";

export function LandingHero({ name, stats, children }: { name?: string | null; stats: LandingStats; children?: React.ReactNode }) {
    return (
        <header className="pt-7">
            <p className={eyebrow}>pica · 공간 안내 설문</p>
            <h1 className="pica-display mt-2 text-[30px] leading-[1.3] text-ink" style={{ textWrap: "balance" }}>
                작은 문 하나 열기가 어려운 사람들에게, 공간이 직접 길을 알려 주세요
            </h1>
            <p className="mt-3 text-[17px] leading-[1.7] text-ink-soft">피카가 부산·경남의 작은 극장, 갤러리, 음악 공간, 문화공간에 묻는 이용 안내 설문이에요.</p>
            {stats && stats.events > 0 && (
                <div className="mt-5 grid grid-cols-2 gap-2.5" aria-label="지금 피카에 실린 행사·공간">
                    <Stat n={stats.events} unit="건" label="지금 피카에 실린 행사" />
                    <Stat n={stats.venues} unit="곳" label="공간" />
                </div>
            )}
            <ol className="mt-5 grid list-none gap-2.5 p-0">
                <PartStep n={1} title="1부 이용 안내">5분 안팎, 대부분 고르기</PartStep>
                <PartStep n={2} title="2부 공간 이야기·숫자">5분 안팎, 원하실 때만</PartStep>
            </ol>
            {name && (
                <p className="mt-5 rounded-[16px] bg-accent-soft px-4 py-3.5 text-[15.5px] leading-[1.65] text-ink">
                    <b className="text-accent">{name}</b>에 보내 드린 설문이에요. 답은 이 링크로 언제든 이어서 하거나 고칠 수 있어요.
                </p>
            )}
            {children}
        </header>
    );
}

function Stat({ n, unit, label }: { n: number; unit: string; label: string }) {
    return (
        <p className={`${card} m-0 px-4 py-3.5`}>
            <span className="block text-[13px] font-semibold text-ink-soft">{label}</span>
            <b className="pica-num text-[30px] leading-tight text-accent">{n.toLocaleString("ko-KR")}</b><b className="ml-0.5 text-[15px] text-ink">{unit}</b>
        </p>
    );
}

function PartStep({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
    return (
        <li className={`${card} flex items-center gap-4 px-5 py-4`}>
            <span className="pica-num flex h-10 w-10 flex-none items-center justify-center rounded-full bg-accent-soft text-[18px] font-bold text-accent">{n}</span>
            <div><b className="block text-[17px] leading-[1.4] text-ink">{title}</b><span className="text-[15px] leading-[1.6] text-ink-soft">{children}</span></div>
        </li>
    );
}

function Icon({ children }: { children: React.ReactNode }) {
    return (
        <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-accent-soft">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[22px] w-[22px] fill-none stroke-accent stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">{children}</svg>
        </div>
    );
}

function Use({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
    return (
        <div className={`${card} min-w-0 px-5 py-[22px]`}>
            <Icon>{icon}</Icon>
            <h3 className="mt-3.5 text-[18px] font-bold leading-[1.4] text-ink">{title}</h3>
            <div className="mt-1.5 text-[15px] leading-[1.65] text-ink-soft">{children}</div>
        </div>
    );
}

/** «처음 오시는 분께» 칸이 공간 페이지에 붙은 모양(예시). 실제 공간 답이 생기면 실제 화면 캡처로 바꾼다 */
function FirstVisitSample() {
    return (
        <div className="mt-4 rounded-[16px] bg-paper p-4 shadow-[inset_0_0_0_1px_var(--pk-line)]" aria-label="공간 페이지 «처음 오시는 분께» 예시">
            <p className="m-0 flex items-center justify-between text-[12px] font-bold text-ink-soft"><span>공간 페이지</span><span className="rounded-full bg-card px-2 py-0.5">예시예요</span></p>
            <p className="mt-2 text-[16px] font-bold text-ink">처음 오시는 분께</p>
            <ul className="mt-2 grid list-none gap-1.5 p-0 text-[14px] leading-[1.5] text-ink">
                <li>· 입구: 건물 옆 계단으로 지하 1층</li>
                <li>· 좌석: 비지정석 · 입장 30분 전</li>
                <li>· 늦게 오면: 조용히 바로 들어가요</li>
                <li>· 주차: 근처 공영주차장</li>
            </ul>
            <p className="mt-2 text-[12px] text-ink-soft">공간 답변 · 12월 18일</p>
        </div>
    );
}

const PROMISES = [
    "답하신 것만 실어요. 비워 둔 칸은 비워 둔 채로 둬요.",
    "같은 링크로 들어오면 언제든 고칠 수 있어요. 내려 달라고 하시면 7일 안에 내려요.",
    "답한 분의 이름과 연락처는 공개하지 않아요.",
];

export function LandingBody({ actions }: { actions?: React.ReactNode }) {
    return (
        <>
            <section className="pt-14">
                <h2 className={h2}>피카는요</h2>
                <p className={`${body} mt-4`}>
                    <b>피카(픽아트)</b>는 정성껏 준비한 작은 공연과 전시가 몰라서 못 가는 일 없이 관객을 만났으면 하는 마음으로 시작했어요. 부산·경남의 공연·전시·축제를 picka.news에 모으고, 가까운 곳·좋아하는 장르·가고 싶은 날짜로 찾아볼 수 있게 하고 있어요.
                </p>
                <p className={`${body} mt-3`}>
                    행사 정보는 공식 출처로 확인한 것만 싣고, 출처 링크를 같이 달아요.
                    광고비를 받고 고르지 않아요. 이 설문도 비용이 들지 않아요.
                </p>
            </section>

            <section className="pt-14">
                <h2 className={h2}>왜 묻나요</h2>
                <p className={`${body} mt-4`}>소극장, 갤러리, 라이브홀에 한 번도 가 보지 않은 사람은 작은 것에서 망설여요.</p>
                <div className="mt-4 flex flex-wrap gap-2">
                    {["표는 어디서 받지?", "그냥 들어가도 되나?", "혼자 가면 어색하지 않을까?"].map(q => (
                        <span key={q} className="rounded-[16px] rounded-bl-[4px] bg-card px-3.5 py-2 text-[15px] font-semibold text-ink shadow-[0_1px_4px_rgba(30,26,21,.08)]">{q}</span>
                    ))}
                </div>
                <p className={`${body} mt-4`}>
                    피카는 이런 걱정을 덜어 주는 안내를 만들고 싶어요. 그런데 큰 공연장은 관람 안내를 누리집에 올려 두지만,
                    작은 공간의 이용 방법은 공간에 직접 묻지 않으면 알 수 없어요. 그래서 여쭤봐요.
                </p>
            </section>

            <section className="pt-14">
                <h2 className={h2}>답하신 내용은 이렇게 쓰여요</h2>
                <div className="mt-7 grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                        <Use title="공간 페이지 「처음 오시는 분께」" icon={<><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-6h6v6" /></>}>
                            입구 찾는 법, 좌석, 늦게 오면 어떻게 하는지, 주차·휠체어 같은 안내가 공간 페이지에 붙어요. 「공간 답변 · 날짜」로 표시해요.
                            <FirstVisitSample />
                        </Use>
                    </div>
                    <Use title="행사 소식에 한 줄" icon={<><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M3 9h18M8 2v4M16 2v4" /></>}>
                        그 공간 행사가 피카에 실릴 때 행사 상세에 「비지정석 · 입장 30분 전」처럼 짧게 붙어요.
                    </Use>
                    <div>
                        <Use title="처음 가는 사람을 위한 콘텐츠" icon={<><path d="M4 5h16v11H9l-5 4z" /></>}>
                            유형마다 이런 안내를 만들어요.
                            <ul className="mt-2 grid list-none gap-1.5 p-0">
                                {[["연극 소극장", "소극장, 문 열고 들어가기까지"], ["전시 갤러리", "갤러리, 그냥 들어가도 돼요"], ["음악 공연장", "라이브홀 처음 가는 날"], ["특수·복합 문화공간", "이런 곳도 있어요"]].map(([k, t]) => (
                                    <li key={k} className="rounded-[12px] bg-paper px-3 py-2 text-[14px] text-ink"><span className="text-ink-soft">{k}:</span> 「{t}」</li>
                                ))}
                            </ul>
                            <span className="mt-2 block">공간 이름이 나오는 문장은 싣기 전에 보여 드려요.</span>
                        </Use>
                    </div>
                    <div className="sm:col-span-2">
                        <Use title="숫자로 보는 우리 지역 문화공간" icon={<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />}>
                        「부산·경남 민간 소극장 평균 객석」, 「늘 무료인 갤러리 비율」처럼 합계로만 써요. 공간 이름은 나오지 않아요.
                            정리한 결과는 답해 주신 공간에 먼저 보내 드려요.
                        </Use>
                    </div>
                </div>
            </section>

            <section className="pt-14">
                <div className="rounded-[24px] bg-accent px-[22px] py-7 text-on-accent">
                    <h2 className="pica-display m-0 text-[24px] leading-[1.3]">약속</h2>
                    <ul className="mt-5 grid list-none gap-4 p-0">
                        {PROMISES.map(t => <PromiseItem key={t}>{t}</PromiseItem>)}
                        <PromiseItem>피카 협약과 상관없이 답할 수 있어요. 협약은 <Link href="/partners" className="font-bold text-on-accent underline underline-offset-2">따로 안내</Link>해요.</PromiseItem>
                    </ul>
                </div>
            </section>

            <section className="pt-14">
                <h2 className={h2}>자주 묻는 것</h2>
                <dl className="mt-5 grid gap-2.5">
                    <Qa q="비용이 드나요?">들지 않아요.</Qa>
                    <Qa q="답하면 피카가 홍보해 주나요?">
                        피카는 공식 출처로 확인한 행사를 날짜순으로 실어요. 설문에 답했다고 순서가 바뀌지는 않아요.
                        다만 공간 페이지에 안내가 붙고, 처음 가는 사람을 위한 콘텐츠에 공간이 나올 수 있어요.
                    </Qa>
                    <Qa q="목록에 없는 공간도 답할 수 있나요?">네. 「우리 공간도 답하기」를 누르고 공간 이름, 주소, 인스타그램을 적은 뒤 답하시면 돼요.</Qa>
                    <Qa q="물어볼 곳은요?">인스타그램 @picka.news로 DM 주세요.</Qa>
                </dl>
                {actions}
            </section>
        </>
    );
}

function PromiseItem({ children }: { children: React.ReactNode }) {
    return (
        <li className="flex gap-3">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none fill-none stroke-current stroke-[2.4] [stroke-linecap:round] [stroke-linejoin:round]"><path d="M5 12l5 5L20 7" /></svg>
            <span className="text-[15.5px] leading-[1.6]">{children}</span>
        </li>
    );
}

function Qa({ q, children }: { q: string; children: React.ReactNode }) {
    return (
        <div className={`${card} px-[18px] py-4`}>
            <dt className="text-[16px] font-bold text-ink">{q}</dt>
            <dd className="m-0 mt-1.5 text-[15px] leading-[1.7] text-ink-soft">{children}</dd>
        </div>
    );
}
