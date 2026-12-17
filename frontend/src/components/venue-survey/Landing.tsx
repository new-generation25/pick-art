import Link from "next/link";

// 공간 안내 설문 랜딩 문구 (specs/033). 원본: docs/partner/venue_survey_landing.md — 문구를 고칠 때는 원본도 함께 고친다.
// «약속» 세 가지(싣기 전에 보여 드림·결과 먼저 보내 드림·7일 안에 내림)는 2026-12-17 현재 운영자 확인 전이다. 확인되기 전에는 main 에 배포하지 않는다.

export type LandingStats = { events: number; venues: number } | null;

const h2 = "pica-display text-[22px] leading-tight text-ink sm:text-[24px]";
const p = "mt-2 text-[15.5px] leading-relaxed text-ink";
const li = "text-[15.5px] leading-relaxed text-ink";

export function LandingHero({ name, stats, children }: { name?: string | null; stats: LandingStats; children?: React.ReactNode }) {
    return (
        <header>
            <p className="text-[13px] font-bold tracking-wide text-ink-soft">pica · 공간 안내 설문</p>
            <h1 className="pica-display mt-2 text-[27px] leading-[1.3] text-ink sm:text-[36px]" style={{ textWrap: "balance" }}>
                작은 문 하나 열기가 어려운 사람들에게, 공간이 직접 길을 알려 주세요
            </h1>
            <p className={`${p} mt-4`}>피카가 부산·경남의 작은 극장, 갤러리, 음악 공간, 문화공간에 묻는 이용 안내 설문이에요.</p>
            <ul className="mt-3 flex flex-col gap-1.5">
                <li className={li}><b>1부 이용 안내</b> · 5분 안팎, 대부분 고르기</li>
                <li className={li}><b>2부 공간 이야기·숫자</b> · 5분 안팎, 원하실 때만</li>
            </ul>
            {name && (
                <p className="mt-4 border-l-4 border-[var(--pk-accent)] bg-[var(--pk-card)] px-4 py-3 text-[15.5px] leading-relaxed text-ink">
                    <b>{name}</b>에 보내 드린 설문이에요. 답은 이 링크로 언제든 이어서 하거나 고칠 수 있어요.
                </p>
            )}
            {children}
            {stats && stats.events > 0 && (
                <p className="mt-3 text-[13.5px] text-ink-soft">지금 피카에 실린 행사 <b className="text-ink">{stats.events.toLocaleString("ko-KR")}건</b> · 공간 <b className="text-ink">{stats.venues.toLocaleString("ko-KR")}곳</b></p>
            )}
        </header>
    );
}

export function LandingBody({ actions }: { actions?: React.ReactNode }) {
    return (
        <>
            <section>
                <h2 className={h2}>피카는요</h2>
                <ul className="mt-3 list-disc space-y-1.5 pl-5">
                    <li className={li}><b>피카(픽아트)</b>는 가까운 곳의 공연·전시·축제를 골라 날짜순으로 알려 주는 서비스예요. 사이트 picka.news와 인스타그램 @picka.news에서 볼 수 있어요.</li>
                    <li className={li}>행사 정보는 공식 출처로 확인한 것만 싣고, 출처 링크를 같이 달아요.</li>
                    <li className={li}>작은 단체의 공연·전시도 큰 기관 행사와 같은 크기로 보여 줘요.</li>
                    <li className={li}>광고비를 받고 고르지 않아요. 이 설문도 비용이 들지 않아요.</li>
                </ul>
            </section>

            <section>
                <h2 className={h2}>왜 묻나요</h2>
                <p className={p}>소극장, 갤러리, 라이브홀에 한 번도 가 보지 않은 사람은 작은 것에서 망설여요.</p>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                    <li className={li}>표는 어디서 받지?</li>
                    <li className={li}>그냥 들어가도 되나?</li>
                    <li className={li}>혼자 가면 어색하지 않을까?</li>
                </ul>
                <p className={p}>
                    피카는 이런 걱정을 덜어 주는 안내를 만들고 싶어요. 그런데 큰 공연장은 관람 안내를 누리집에 올려 두지만,
                    작은 공간의 이용 방법은 공간에 직접 묻지 않으면 알 수 없어요. 그래서 여쭤봐요.
                </p>
            </section>

            <section>
                <h2 className={h2}>답하신 내용은 이렇게 쓰여요</h2>
                <ol className="mt-3 flex flex-col gap-4">
                    <Use n={1} title="공간 페이지 「처음 가는 분께」">
                        입구 찾는 법, 좌석, 늦게 오면 어떻게 하는지, 주차·휠체어 같은 안내가 공간 페이지에 붙어요. 「공간 답변 · 날짜」로 표시해요.
                    </Use>
                    <Use n={2} title="행사 소식에 한 줄">
                        그 공간 행사가 피카에 실릴 때 행사 상세에 「비지정석 · 입장 30분 전」처럼 짧게 붙어요.
                    </Use>
                    <Use n={3} title="처음 가는 사람을 위한 콘텐츠">
                        유형마다 이런 안내를 만들어요.
                        <ul className="mt-1 list-disc space-y-0.5 pl-5">
                            <li>연극 소극장: 「소극장, 문 열고 들어가기까지」</li>
                            <li>전시 갤러리: 「갤러리, 그냥 들어가도 돼요」</li>
                            <li>음악 공연장: 「라이브홀 처음 가는 날」</li>
                            <li>특수·복합 문화공간: 「이런 곳도 있어요」</li>
                        </ul>
                        <span className="mt-1 block">공간 이름이 나오는 문장은 싣기 전에 보여 드려요.</span>
                    </Use>
                    <Use n={4} title="숫자로 보는 우리 지역 문화공간">
                        「부산·경남 민간 소극장 평균 객석」, 「늘 무료인 갤러리 비율」처럼 합계로만 써요. 공간 이름은 나오지 않아요.
                        정리한 결과는 답해 주신 공간에 먼저 보내 드려요.
                    </Use>
                </ol>
            </section>

            <section>
                <h2 className={h2}>약속</h2>
                <ul className="mt-3 list-disc space-y-1.5 pl-5">
                    <li className={li}>답하신 것만 실어요. 비워 둔 칸은 비워 둔 채로 둬요.</li>
                    <li className={li}>같은 링크로 들어오면 언제든 고칠 수 있어요. 내려 달라고 하시면 7일 안에 내려요.</li>
                    <li className={li}>답한 분의 이름과 연락처는 공개하지 않아요.</li>
                    <li className={li}>피카 협약과 상관없이 답할 수 있어요. 협약은 <Link href="/partners" className="font-bold underline underline-offset-2">따로 안내</Link>해요.</li>
                </ul>
            </section>

            <section>
                <h2 className={h2}>자주 묻는 것</h2>
                <dl className="mt-3 flex flex-col gap-4">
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

function Use({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
    return (
        <li className="flex gap-3">
            <span className="pica-num flex h-8 w-8 flex-none items-center justify-center bg-[var(--pk-ink)] text-[15px] font-bold text-[var(--pk-paper)]">{n}</span>
            <div className="min-w-0 text-[15px] leading-relaxed text-ink"><b className="block text-[16px]">{title}</b>{children}</div>
        </li>
    );
}

function Qa({ q, children }: { q: string; children: React.ReactNode }) {
    return (
        <div>
            <dt className="text-[16px] font-bold text-ink">{q}</dt>
            <dd className="mt-1 text-[15px] leading-relaxed text-ink">{children}</dd>
        </div>
    );
}
