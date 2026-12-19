import type { Metadata } from "next";
import Link from "next/link";
import { AgreementForm } from "@/components/partners/AgreementForm";
import { PartnerCount } from "@/components/partners/PartnerCount";
import { JoinBar } from "@/components/partners/JoinBar";

// 예술가·작은 단체 안내 + 정보 제공 동의(정식 협약) 받기 (specs/016).
// 2026-12-18 개편: 운영자 «상품소개 페이지 처럼 모바일에서 읽기 편하게 조금더 여유로운 디자인», «무료를 너무 강조하지 마»,
// «피카가 만들어진 이유», «단체와 시민이 서로 만나지 못한다. 그것을 이어주는 것이 피카다 이것을 이미지로», «이렇게 실려요에 실제 캡처화면»
// → 디자인 세션 시안 docs/design/partners_landing_2026-12-18(«이대로 넘겨»). «무료»라는 말은 FAQ «돈이 드나요?»에만 둔다.
// 「지금 되는 것」과 「곧 생겨요」는 실제 기능 기준으로 적는다(헌장 I). 기능이 바뀌면 이 표시부터 고친다.
// 기관용 설명(KOPIS·공연법)은 맨 아래 접는 칸에 남기고, 395/722 숫자는 «피카를 만든 이유»로 올렸다.
// 동의서 문구는 src/lib/partnerAgreement.ts 한곳에 있다(초안 표시·버전 포함).
export const metadata: Metadata = {
    title: "예술가·단체 안내 | 피카 pica",
    description: "작은 무대의 공연·전시도 큰 무대만큼 닿도록. 공식 SNS에 올리면 피카가 찾아 확인해 싣고, 한 번 동의해 주시면 묻지 않고 바로 실어요.",
    alternates: { canonical: "/partners" },
};

/** 카카오톡 채널 «피카» 채팅방 (specs/017). 챗봇이 동의를 받고 사진·글을 리플렛 검토함으로 넣는다 */
const KAKAO_CHAT = "https://pf.kakao.com/_xoxdxkvX/chat";
/** «이렇게 실려요» 캡처의 협약 단체 «극단 피크닉» 페이지 */
const SAMPLE_ORG = "/orgs/0e15e6c6-af4e-4005-9852-4e72e93b1ae9";

const eyebrow = "text-[13px] font-bold tracking-[0.02em] text-accent";
const h2 = "pica-display mt-2 text-[26px] leading-[1.3] text-ink";
const lead = "mt-3 text-[16px] leading-[1.7] text-ink-soft";
const card = "rounded-[20px] bg-card shadow-[0_1px_4px_rgba(30,26,21,.06)]";
const pill = "flex min-h-[52px] w-full items-center justify-center rounded-full px-6 text-[16px] font-bold no-underline";
const textLink = "font-bold text-accent no-underline";

function Check() {
    return <svg viewBox="0 0 24 24" aria-hidden="true" className="h-3.5 w-3.5 fill-none stroke-accent stroke-[2.4] [stroke-linecap:round] [stroke-linejoin:round]"><path d="M5 12l5 5L20 7" /></svg>;
}

function Icon({ d }: { d: React.ReactNode }) {
    return (
        <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-accent-soft">
            <svg viewBox="0 0 24 24" aria-hidden="true" className="h-[22px] w-[22px] fill-none stroke-accent stroke-2 [stroke-linecap:round] [stroke-linejoin:round]">{d}</svg>
        </div>
    );
}

function Feat({ icon, title, children, small, go }: { icon: React.ReactNode; title: string; children: React.ReactNode; small?: string; go?: { href: string; label: string } }) {
    return (
        <div className={`${card} px-5 py-[22px]`}>
            <Icon d={icon} />
            <h3 className="mt-3.5 text-[18px] font-bold leading-[1.4] text-ink">{title}</h3>
            <p className="mt-1.5 text-[15px] leading-[1.65] text-ink-soft">{children}</p>
            {small && <p className="mt-2.5 text-[13px] text-ink-soft">{small}</p>}
            {go && <Link href={go.href} className={`mt-3 inline-block text-[15px] ${textLink}`}>{go.label} →</Link>}
        </div>
    );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
    return (
        <li className={`${card} flex items-start gap-4 p-5`}>
            <span className="pica-num flex h-10 w-10 flex-none items-center justify-center rounded-full bg-accent-soft text-[18px] font-bold text-accent">{n}</span>
            <div>
                <b className="block text-[17px] leading-[1.4] text-ink">{title}</b>
                <p className="mt-1.5 text-[15px] leading-[1.65] text-ink-soft [&_a]:font-bold [&_a]:text-ink">{children}</p>
            </div>
        </li>
    );
}

function Shot({ src, alt, title, cap }: { src: string; alt: string; title: string; cap: string }) {
    return (
        <figure className="m-0 w-[216px] flex-none">
            <div className="m-[7px] overflow-hidden rounded-[26px] bg-card shadow-[0_0_0_6px_#fff,0_0_0_7px_var(--pk-line),0_10px_24px_rgba(30,26,21,.12)]">
                {/* eslint-disable-next-line @next/next/no-img-element -- 정적 캡처(public), 크기 고정 */}
                <img src={src} alt={alt} width={432} height={935} loading="lazy" className="block h-auto w-full" />
            </div>
            <figcaption className="mt-3.5 text-[14px] leading-[1.5] text-ink-soft"><b className="block text-[15px] text-ink">{title}</b>{cap}</figcaption>
        </figure>
    );
}

const PROMISES: [string, string][] = [
    ["공연 정보는 단체의 것이에요", "요청하시면 7일 안에 내려요."],
    ["돈을 낸 단체가 위에 뜨지 않아요", "목록은 날짜·지역 규칙으로만 정렬해요. 광고가 생겨도 «광고» 표시를 단 따로 된 자리에만 둬요."],
    ["연락처는 공개하지 않아요", "연락에만 써요."],
    ["확인한 정보만 실어요", "날짜가 없거나 확인이 안 되면 먼저 물어봐요."],
    ["단체 개별 정보를 팔지 않아요", "지역·장르별 건수 같은 비식별 통계만 공공에 제공할 수 있어요."],
];

const FAQ: [string, string][] = [
    ["돈이 드나요?", "게재, 정정, 단체·공간 페이지, 리플렛 등록, 노출·클릭 정리는 모두 무료예요. 준비 중인 예매·결제 대행만 결제 수수료가 생길 수 있고, 정해지면 미리 알려 드려요."],
    ["동의 안 하면 안 실리나요?", "공식 SNS에 공개한 공지는 확인한 뒤 실을 수 있어요. 다만 작은 단체·개인 계정은 먼저 여쭙고 실어요. 동의해 두시면 묻는 단계 없이 바로 실려요."],
    ["홍보물도 만들어 주나요?", "피카는 홍보물을 만들지 않아요. 맡길 곳을 묻는 단체를 위해 추천 업체 목록을 준비하고 있어요(준비 중). 소개 수수료는 받지 않아요."],
    ["예매·결제도 맡길 수 있나요?", "준비하고 있어요. 수수료와 정산 날짜가 정해지면 이 페이지에 먼저 알려 드릴게요. 미리 써 보고 싶으면 메일로 알려 주세요."],
    ["이미 KOPIS에 올리는데 따로 알려야 하나요?", "KOPIS에 올린 공연은 피카가 자동으로 받아요. 전시나 무료 공연처럼 KOPIS에 안 들어가는 행사는 리플렛이나 제보로 알려 주세요."],
    ["사진·포스터는 어떻게 쓰나요?", "허락한 범위에서 피카 사이트와 인스타그램 @picka.news 소개에만 써요. 휴대폰으로 찍은 사진은 포스터로 쓰지 않아요."],
    ["내리고 싶으면요?", "메일 한 통이나, 로그인해서 보낸 신청이면 위 «내가 보낸 신청»의 «철회 요청»으로요. 7일 안에 단체 정보를 내려요."],
];

export default function PartnersPage() {
    return (
        <main className="min-h-screen pb-24">
            <div className="mx-auto max-w-[480px] pt-[76px]">
                {/* 1. 첫 화면 */}
                <header className="px-6 pt-7">
                    <div className="relative aspect-[16/10] overflow-hidden rounded-[28px] bg-[#f5e8cf]">
                        {/* eslint-disable-next-line @next/next/no-img-element -- 브랜드 캐릭터(BRAND_GUIDE 사이트 안내 화면 허용), 가장자리 흐림 마스크 */}
                        <img src="/partners/pica_02_deliver.webp" alt="편지를 물고 나는 까치 피카" width={560} height={564}
                            className="absolute left-1/2 top-1/2 h-auto w-[78%] -translate-x-[44%] -translate-y-1/2 [mask-image:radial-gradient(closest-side,#000_72%,transparent_100%)]" />
                        <PartnerCount size="stamp" className="absolute bottom-4 left-4" />
                    </div>
                    <p className={`${eyebrow} mt-7`}>예술가·작은 단체께</p>
                    <h1 className="pica-display mt-2 text-[32px] leading-[1.3] text-ink"><em className="not-italic text-accent">작은 무대</em>의 공연·전시도<br />큰 무대만큼 닿도록</h1>
                    <p className="mt-3 text-[17px] leading-[1.7] text-ink-soft">
                        피카는 부산과 김해·창원·진주의 공연·전시를 모아, 가까운 곳·장르·날짜로 찾아볼 수 있게 보여 주는 곳이에요. 작은 극단, 동네 갤러리 행사도 찾아 실어요.
                    </p>
                    <div id="partners-hero-cta" className="mt-7 grid gap-3">
                        <a href="#join" className={`${pill} bg-accent text-on-accent`}>파트너십 맺기</a>
                        <Link href="/tip/leaflet" className={`${pill} bg-card text-ink shadow-[inset_0_0_0_1.5px_#cfc5b4]`}>리플렛 한 장으로 알리기</Link>
                    </div>
                    <div className="mt-5 flex flex-wrap gap-2">
                        {["한 번 동의", "언제든 그만두기"].map(t => (
                            <span key={t} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-card px-3 text-[13px] font-semibold text-ink-soft shadow-[inset_0_0_0_1px_var(--pk-line)]"><Check />{t}</span>
                        ))}
                    </div>
                </header>

                {/* 1-2. 피카를 만든 이유 (BRAND_GUIDE 8절 브랜드 스토리) */}
                <section className="px-6 pt-14">
                    <p className={eyebrow}>피카를 만든 이유</p>
                    <h2 className={h2}>몇 달을 준비한 공연이<br />포스터 한 장으로 끝나지 않게</h2>
                    <video className="mt-6 mb-5 block aspect-[6/5] w-full rounded-[24px] bg-paper" src="/partners/pica_bridge.mp4" poster="/partners/pica_bridge_poster.jpg"
                        autoPlay muted loop playsInline preload="auto" width={720} height={600}
                        aria-label="지금은 단체·예술가와 동네 관객 사이에 소식이 흩어져 서로 못 만난다. 피카가 양쪽을 이어 소식을 모아 확인해 전한다." />
                    <p className="text-[16px] leading-[1.7] text-ink">동네 극단, 작은 합창단, 지역 작가 모임이 몇 달을 준비한 공연과 전시가 있어요. 그런데 홍보비도 담당자도 없으니 포스터 한 장 붙이고 끝나는 경우가 많아요.</p>
                    <p className="mt-3.5 text-[16px] leading-[1.7] text-ink">소식은 시청 공지, 문화재단 누리집, 공연장 인스타그램, 현수막에 흩어져 있어요. 관객은 끝난 뒤에야 «그런 게 있었어?» 하고 듣게 되고요.</p>
                    <div className={`${card} mt-6 mb-2 border-l-4 border-accent px-5 py-[22px]`}>
                        <p className="m-0 flex items-baseline gap-1.5"><span className="pica-num text-[44px] font-bold leading-none text-accent">395</span><small className="pica-num text-[16px] text-ink-soft">/ 722건</small></p>
                        <p className="mt-2.5 text-[14px] leading-[1.65] text-ink-soft">11월 25일 피카에 오른 부산·경남 행사 722건 가운데, 공공 데이터 중심 서비스에는 없던 행사예요. 대부분 작은 단체 인스타그램과 기관 누리집에서 직접 찾았어요.</p>
                    </div>
                    <p className="mt-3.5 text-[16px] leading-[1.7] text-ink">그래서 피카는 흩어진 공지를 매일 모아 공식 출처로 확인하고, 가까운 곳·장르·날짜로 찾아볼 수 있게 보여 줘요. 광고비를 받고 고르지 않아요.</p>
                </section>

                {/* 2. 이렇게 실려요 — 실제 화면 캡처(운영자 «이렇게 실려요에 실제 캡처화면으로 대체해») */}
                <section className="px-6 pt-14">
                    <p className={eyebrow}>미리 보기</p>
                    <h2 className={h2}>이렇게 실려요</h2>
                    <p className={lead}>날짜가 먼저 보이고, 누르면 원본 공지·예매 링크로 이어져요.</p>
                    <div className="-mx-6 mt-6 flex gap-3.5 overflow-x-auto px-6 pb-2 [scrollbar-width:none]">
                        <Shot src="/partners/real_home_375.webp" alt="피카 홈 화면: 오늘·이번 주 행사가 포스터와 날짜로 줄지어 보인다" title="홈" cap="날짜순으로 포스터와 함께" />
                        <Shot src="/partners/real_event_375.webp" alt="행사 상세 화면: 포스터, 제목, 날짜, 장소, 길찾기, 출처, 원본 안내 페이지 열기 버튼" title="행사 상세" cap="원본 안내·길찾기로 바로" />
                        <Shot src="/partners/real_org_375.webp" alt="협약 단체 페이지: 협약 단체 표시, 다가오는 행사, 일정 캘린더로 받기" title="단체 페이지" cap="«협약 단체» 표시와 캘린더 구독" />
                    </div>
                    <p className="mt-2 text-[13px] leading-[1.6] text-ink-soft">12월 18일 피카 화면이에요. 협약 단체 «극단 피크닉»의 실제 페이지예요. <Link href={SAMPLE_ORG} className={`text-[13px] ${textLink}`}>직접 보기 →</Link></p>
                </section>

                {/* 3. 하실 일 */}
                <section className="px-6 pt-14">
                    <p className={eyebrow}>하실 일</p>
                    <h2 className={h2}>세 가지면 끝이에요</h2>
                    <ol className="mt-7 grid gap-3 p-0">
                        <Step n={1} title="평소처럼 공식 SNS에 올리세요">피카가 기관 누리집·단체 인스타그램 300여 곳을 살펴, 공지가 올라오면 찾아 확인한 뒤 실어요.</Step>
                        {/* 2026-12-01 담당자 이름이 필수 칸으로 늘어 «네 칸»(이름·공식 계정·담당자 이름·연락처) */}
                        <Step n={2} title="한 번 동의해 주세요"><a href="#join">아래 신청 칸</a>에 네 칸만 적으면, 그다음 공지부터는 묻지 않고 바로 실어요.</Step>
                        <Step n={3} title="빠진 게 있으면 알려 주세요"><Link href="/tip/leaflet">리플렛 사진 한 장</Link>이나 <Link href="/tip">행사 제보</Link>로 보내 주세요. 카카오톡 채널 <a href={KAKAO_CHAT}>«피카»</a>에서 보내셔도 돼요.</Step>
                    </ol>
                    <p className="mt-4 text-[14px] leading-[1.65] text-ink-soft">관객·출연자 개인 연락처, 잔여석, 매출은 받지 않아요. 정기 회의나 보고도 없어요.</p>
                </section>

                {/* 4. 함께하면 생기는 것(지금 되는 것) + 곧 생겨요 */}
                <section className="px-6 pt-14">
                    <p className={eyebrow}>지금 되는 것</p>
                    <h2 className={h2}>함께하면 생기는 것</h2>
                    <div className="mt-7 grid gap-3">
                        <Feat title="날짜·장소·예매를 한눈에" icon={<><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M3 9h18M8 2v4M16 2v4" /></>}>
                            원본 링크와 함께 실려요(네이버 폼·계좌 안내도 그대로). 관객은 «내 주변» 지도로 찾고, 즐겨찾기와 내 캘린더에 넣을 수 있어요.
                        </Feat>
                        <Feat title="단체·공간 페이지" icon={<><path d="M4 21V8l8-5 8 5v13" /><path d="M9 21v-6h6v6" /></>}>
                            다가오는 행사와 지난 행사를 한 페이지에. 그 단체 일정만 캘린더로 구독할 수 있고, 행사 상세에 «주최·주관»으로 이어져요.
                        </Feat>
                        <Feat title="사진 한 장으로 등록" small="로그인 필요 · 하루 5장까지" go={{ href: "/tip/leaflet", label: "사진 올리기" }}
                            icon={<><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="9" cy="11" r="2" /><path d="M21 16l-5-5-8 8" /></>}>
                            리플렛·포스터를 올리면 피카가 글자를 읽어 정리해요. 운영자 확인 뒤 실려요.
                        </Feat>
                        <Feat title="카카오톡으로 보내기" small="하루 5건까지 · 받은 사진은 포스터로 쓰지 않아요" go={{ href: KAKAO_CHAT, label: "카카오톡 채널 열기" }}
                            icon={<path d="M4 5h16v11H9l-5 4z" />}>
                            채널 «피카»(검색 ID pickanews)에서 «행사 제보하기»를 누르고 사진을 보내 주세요. 로그인은 필요 없어요.
                        </Feat>
                        <Feat title="노출·클릭 정리" small="직접 보는 화면은 준비 중 · 예매·관람 수는 알 수 없어요" icon={<path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />}>
                            피카에서 몇 번 보였고 원본 안내·캘린더 추가가 몇 번 눌렸는지, 메일로 요청하시면 달마다 보내 드려요.
                        </Feat>
                    </div>
                    <div className="mt-5 rounded-[20px] bg-soft p-5">
                        <p className="m-0 text-[14px] font-bold text-ink-soft">곧 생겨요</p>
                        {[
                            ["예매·결제 대행", "계좌이체로 파는 공연도 카드·간편결제로 바로 예매하게. 수수료는 정해지면 먼저 알려 드려요."],
                            ["맞춤 지원사업 알림", "단체 조건에 맞을 수 있는 공고만, 마감 2주 전에."],
                        ].map(([t, d]) => (
                            <div key={t} className="mt-3.5 flex items-start gap-3">
                                <span className="mt-0.5 flex-none rounded-[10px] bg-card px-2 py-0.5 text-[11px] font-bold text-ink-soft">준비 중</span>
                                <div><b className="block text-[16px] text-ink">{t}</b><p className="mt-1 text-[14px] leading-[1.6] text-ink-soft">{d}</p></div>
                            </div>
                        ))}
                    </div>
                </section>

                {/* 5. 약속 */}
                <section className="px-6 pt-14">
                    <div className="rounded-[24px] bg-accent px-[22px] py-7 text-on-accent">
                        <h2 className="pica-display m-0 text-[24px] leading-[1.3]">피카가 지키는 약속</h2>
                        <ul className="mt-5 grid list-none gap-4 p-0">
                            {PROMISES.map(([b, t]) => (
                                <li key={b} className="flex gap-3">
                                    <svg viewBox="0 0 24 24" aria-hidden="true" className="mt-0.5 h-5 w-5 flex-none fill-none stroke-current stroke-[2.4] [stroke-linecap:round] [stroke-linejoin:round]"><path d="M5 12l5 5L20 7" /></svg>
                                    <div><b className="block text-[16px]">{b}</b><span className="mt-0.5 block text-[14px] leading-[1.6] opacity-85">{t}</span></div>
                                </li>
                            ))}
                        </ul>
                    </div>
                </section>

                {/* 6. 신청 */}
                <section id="join" className="scroll-mt-16 px-6 pt-14">
                    <p className={eyebrow}>신청</p>
                    <h2 className={h2}>파트너십 맺기</h2>
                    <p className={lead}>한 번 동의해 주시면 그다음 공지부터는 묻지 않고 바로 실어요. 언제든 그만둘 수 있어요.</p>
                    <div className={`${card} mt-6 rounded-[24px] px-5 py-7`}>
                        <PartnerCount size="sm" className="mb-5" />
                        <AgreementForm />
                    </div>
                    <p className="mt-4 text-[14px] leading-[1.65] text-ink-soft">메일로 보내셔도 돼요: <span className="select-all font-bold text-ink">pick.art.pica@gmail.com</span></p>
                </section>

                {/* 7. 자주 묻는 것 — 처음엔 모두 접힘 */}
                <section className="px-6 pt-14">
                    <h2 className={h2}>자주 묻는 것</h2>
                    <div className="mt-5 grid gap-2.5">
                        {FAQ.map(([q, a]) => (
                            <details key={q} className="group rounded-[16px] bg-card px-[18px] shadow-[0_1px_3px_rgba(30,26,21,.05)]">
                                <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 text-[16px] font-bold text-ink [&::-webkit-details-marker]:hidden">
                                    {q}
                                    <span aria-hidden="true" className="pica-num text-[22px] text-accent group-open:hidden">+</span>
                                    <span aria-hidden="true" className="pica-num hidden text-[22px] text-accent group-open:inline">−</span>
                                </summary>
                                <p className="mt-0 mb-[18px] text-[15px] leading-[1.7] text-ink-soft">{a}</p>
                            </details>
                        ))}
                    </div>
                    <details className="group mt-7 rounded-[16px] bg-soft px-[18px]">
                        <summary className="flex min-h-14 cursor-pointer list-none items-center text-[15px] font-bold text-ink [&::-webkit-details-marker]:hidden">기관·공공 담당자께: 공공 데이터에 안 잡히는 공연</summary>
                        <p className="mt-0 mb-4 text-[14px] leading-[1.7] text-ink-soft">
                            공연 정보는 공연예술통합전산망(KOPIS)에 모이는데, 공연법은 <b className="text-ink">전산 예매 시스템으로 표를 팔지 않는 공연</b>을 전송 의무에서 빼요.
                            네이버 폼으로 예약받고 계좌이체로 파는 공연, 현장에서만 파는 공연은 공공 데이터에 없어요. 전시는 KOPIS 대상이 아니에요.
                            숫자는 위 «피카를 만든 이유»의 395 / 722건(2026-11-25 기준)이에요.
                        </p>
                    </details>
                </section>

                <p className="px-6 pt-7 text-[13px] leading-[1.6] text-ink-soft">
                    일반 이용자를 위한 소개는 <Link href="/about" className="underline underline-offset-2">피카 소개</Link>에 있어요.
                </p>
            </div>
            <JoinBar />
        </main>
    );
}
