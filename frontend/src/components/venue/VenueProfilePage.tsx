import Link from "next/link";
import { ArrowLeft, Building2, CalendarPlus, ExternalLink, Landmark, Users } from "lucide-react";
import { PartnerSeal } from "@/components/PlacePage";
import { AdminPartnerControl } from "@/components/ui/AdminPartnerControl";
import { VenueFollowButton } from "@/components/ui/VenueFollowButton";
import { VenueRoute } from "@/components/ui/VenueRoute";
import { SpaceEditEntry } from "@/components/space-edit/SpaceEditEntry";
import { PosterOrText } from "@/components/ui/PosterOrText";
import { HeroSlider, PhotoViewerProvider, ZoomButton, type ViewItem } from "@/components/venue/PhotoViewer";
import { categoryLabel } from "@/lib/categories";
import { needsTextPoster, posterSrc, shortPeriod } from "@/lib/posters";
import { SITE_URL } from "@/lib/site";
import { formatPeriod } from "@/lib/utils";
import type { Host, PlaceEvent, Venue } from "@/lib/places";
import { hasContent, venuePhotoUrl, type PublicFact, type VenueProfile } from "@/lib/venuePublic";

/**
 * 공간 페이지 /venues/<id> (2026-12-23 요청서 «공간페이지_제작요청» 1·7절, 시안 docs/partner/venue_page_mock.html).
 * 순서: 사진(넘겨 보기)·이름·한 줄 소개·길찾기·소식 받기 → 다가오는 행사 → 기본 정보(PC 왼쪽)·처음 오시는 분께(PC 오른쪽) → 공간 소개
 *   → 공간이 전하는 말 → 출처 줄 → 이곳 행사를 여는 곳·지난 행사·캘린더 구독(예전 기능). 값이 없는 칸·묶음은 숨긴다. 휴대폰 폭은 한 줄로.
 * «공간이 직접 알려 준 정보»(profile)는 설문 답에서 공개해도 되는 칸만 고른 것(lib/venuePublic). 없으면 행사만 보인다.
 * 맨 아래 «이 공간을 운영하시나요?»는 공간이 로그인해 고치는 입구(specs/036). canEdit = 페이지를 원하지 않는다고 하지 않은 공간.
 */
const LONG_DAYS = 32;
const days = (a: string, b: string) => (Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000;
const h2 = "pica-display text-[23px] leading-[1.3] tracking-[-0.4px] text-ink min-[900px]:text-[27px]";
const sec = "px-4 pt-[30px] min-[900px]:px-0 min-[900px]:pt-11";

function FactValue({ f }: { f: PublicFact }) {
    if (!f.href) return <>{f.value}</>;
    return f.external ? (
        <a href={f.href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-7 items-center gap-1 break-all text-accent underline underline-offset-[3px]">
            {f.value}<ExternalLink className="h-3 w-3 flex-none" aria-hidden /><span className="sr-only">(새 창에서 열기)</span>
        </a>
    ) : (
        <a href={f.href} className="inline-flex min-h-7 items-center text-accent underline underline-offset-[3px]">{f.value}</a>
    );
}

export function VenueProfilePage({ venue, profile, canEdit = false, upcoming, past, hosts }: {
    venue: Venue; profile: VenueProfile | null; canEdit?: boolean; upcoming: PlaceEvent[]; past: PlaceEvent[]; hosts: Host[];
}) {
    const where = [venue.region, venue.district].filter(Boolean).join(" ");
    const isLong = (e: PlaceEvent) => !!e.event_date_start && !!e.event_date_end && days(e.event_date_start, e.event_date_end) + 1 >= LONG_DAYS;
    const shelf = upcoming.filter(e => !isLong(e)).slice(0, 20);
    const long = upcoming.filter(isLong);

    // 사진: lib/venuePublic 이 정한 순서(고른 순서·대표·입구). 주소는 공개 사본 — 설문 링크 토큰이 든 원본 경로는 쓰지 않는다
    const photos: ViewItem[] = (profile?.photoPaths || []).map((p, i) => {
        const ent = i === profile?.entrance;
        return { src: venuePhotoUrl(p), // 공개 사본(venue-photos, 토큰 없는 무작위 이름, 1년 캐시)
            alt: `${venue.name} ${ent ? "입구" : "사진"}`, caption: `${ent ? "입구 · " : ""}사진 제공 ${venue.name}` };
    });
    const posterEvents = shelf.filter(e => !needsTextPoster(e));
    const posters: ViewItem[] = posterEvents.map(e => ({ src: posterSrc(e.poster_image_url), alt: `${e.title} 포스터`, caption: e.title, href: `/events/${e.id}` }));

    // 기본 정보: 공간이 알려 준 칸 + (그 칸이 없으면) 피카가 공식 안내로 확인한 객석·휴관일
    const facts: PublicFact[] = [...(profile?.facts || [])];
    const has = (...ls: string[]) => facts.some(f => ls.includes(f.label));
    const at = (i: number) => (i < 0 ? facts.length : i);
    if (venue.closed_days && !has("쉬는 날") && !profile?.hidden?.includes("쉬는 날")) facts.splice(at(facts.findIndex(f => !["주소", "운영 시간", "영업 시간"].includes(f.label))), 0, { label: "쉬는 날", value: venue.closed_days });
    if (venue.capacity && !has("객석", "수용 인원", "객석·수용 인원")) facts.splice(at(facts.findIndex(f => f.label === "전화" || f.label === "인스타그램")), 0, { label: "객석", value: `${venue.capacity.toLocaleString()}석` });
    const steps = profile?.steps || [];
    const entranceN = profile?.entrance ?? null;

    const ics = `${SITE_URL}/calendar.ics?venue=${venue.id}`;
    const webcal = ics.replace(/^https?:\/\//, "webcal://");

    return (
        <PhotoViewerProvider sets={{ g: photos, p: posters }}>
            <main className="min-h-screen pb-16">
                {/* 머리: 사진 넘겨 보기 + 이름 */}
                <div className="bg-soft">
                    <div className="mx-auto max-w-6xl px-4 min-[900px]:px-6">
                        <div className="-mx-2.5 flex h-[52px] items-center">
                            <Link href="/" className="inline-flex h-11 items-center gap-1 rounded-full px-2 text-[14px] font-semibold text-ink-soft hover:text-ink">
                                <ArrowLeft className="h-5 w-5" aria-hidden /> 행사 목록
                            </Link>
                        </div>
                    </div>
                    <div className={`mx-auto max-w-6xl min-[900px]:px-6 ${photos.length ? "min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] min-[900px]:items-center min-[900px]:gap-11 min-[900px]:pb-9 min-[900px]:pt-2" : ""}`}>
                        {photos.length > 0 && (
                            <div className="aspect-[4/3] overflow-hidden min-[900px]:aspect-[3/2] min-[900px]:rounded-2xl">
                                <HeroSlider set="g" items={photos} name={venue.name} />
                            </div>
                        )}
                        <div className={`px-4 py-5 min-[900px]:px-0 ${photos.length ? "" : "min-[900px]:max-w-[680px] min-[900px]:pb-11 min-[900px]:pt-4"}`}>
                            <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-ink-soft">
                                <span className="inline-flex items-center gap-[5px]"><Building2 className="h-[17px] w-[17px]" aria-hidden />{profile?.kind || "공간"} · {where || "지역 정보 없음"}</span>
                                {venue.partner_since && <PartnerSeal label="협약 공간" />}
                            </p>
                            <h1 className="pica-display mt-1.5 text-[32px] leading-[1.22] tracking-[-0.6px] text-ink min-[900px]:text-[46px]">{venue.name}</h1>
                            {profile?.oneline && <p className="mt-2.5 text-[15.5px] leading-[1.65] text-ink min-[900px]:text-[17px]">{profile.oneline}</p>}
                            <div className="mt-4 flex gap-2 min-[900px]:max-w-[420px]">
                                {/* 길찾기·소식 받기(장소 찜)는 지금 쓰는 단추 그대로 */}
                                <VenueActions venue={venue} hideRoute={profile?.hideRoute} />
                            </div>
                            <AdminPartnerControl table="venues" id={venue.id} since={venue.partner_since ?? null} />
                        </div>
                    </div>
                </div>

                <div className="mx-auto max-w-6xl min-[900px]:px-6">
                    {/* 다가오는 행사 */}
                    <section className={sec} aria-labelledby="v-up">
                        <h2 id="v-up" className={`${h2} flex items-baseline gap-1`}>다가오는 행사{shelf.length > 0 && <span className="pica-num text-[20px] font-semibold text-accent">{shelf.length}</span>}</h2>
                        {shelf.length === 0 ? (
                            <p className="mt-3 text-[15px] text-ink-soft">지금 올라온 행사가 없습니다. 하트를 눌러 두면 새 행사가 올라올 때 알려 드려요.</p>
                        ) : (
                            <ul className={shelf.length === 1 ? "mt-3.5" : "-mx-4 mt-3.5 flex gap-3 overflow-x-auto px-4 [scrollbar-width:none] min-[900px]:mx-0 min-[900px]:gap-[18px] min-[900px]:px-0"}>
                                {shelf.map(e => {
                                    const pn = posterEvents.indexOf(e);
                                    const poster = <PosterOrText event={{ title: e.title, event_date_start: e.event_date_start, event_date_end: e.event_date_end, poster_image_url: e.poster_image_url, poster_thumb_url: e.poster_thumb_url, poster_placeholder: e.poster_placeholder, venue: e.venue || e.region, source: e.source }} />;
                                    const solo = shelf.length === 1;
                                    return (
                                        <li key={e.id} className={solo ? "grid grid-cols-[128px_minmax(0,1fr)] items-center gap-4 min-[900px]:grid-cols-[190px_minmax(0,1fr)] min-[900px]:gap-[26px]" : "w-[146px] flex-none min-[900px]:w-[176px]"}>
                                            <div className="overflow-hidden rounded-[10px]">
                                                {pn >= 0 ? <ZoomButton set="p" n={pn} label={`${e.title} 포스터`}>{poster}</ZoomButton>
                                                    : <Link href={`/events/${e.id}`} prefetch={false} aria-label={e.title} className="block">{poster}</Link>}
                                            </div>
                                            <div>
                                                <p className={`font-bold text-accent ${solo ? "text-[14px]" : "mt-2 text-[12.5px]"}`}>
                                                    {categoryLabel(e.category, null)}
                                                    <span className={`pica-num font-semibold text-ink ${solo ? "my-0.5 block text-[28px] leading-[1.15] min-[900px]:text-[38px]" : "ml-1"}`}>{shortPeriod(e.event_date_start, e.event_date_end)}</span>
                                                </p>
                                                <h3 className={`font-bold leading-[1.35] ${solo ? "text-[18px] min-[900px]:text-[22px]" : "text-[14.5px]"}`}>
                                                    <Link href={`/events/${e.id}`} prefetch={false} className="text-ink no-underline hover:underline">{e.title}</Link>
                                                </h3>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ul>
                        )}
                        {long.map(e => (
                            <Link key={e.id} href={`/events/${e.id}`} prefetch={false} className="mt-3 flex items-center gap-2.5 rounded-xl bg-card px-3.5 py-3 text-[14px] text-ink no-underline shadow-[0_0_0_1px_var(--pk-line)]">
                                <em className="flex-none text-[12px] font-bold not-italic text-accent">상시</em>
                                <span className="min-w-0 flex-1 truncate font-semibold">{e.title}</span>
                                <small className="pica-num flex-none text-[12.5px] text-ink-soft">~{(e.event_date_end || "").slice(0, 7).replace("-", ".")}</small>
                            </Link>
                        ))}
                    </section>

                    {/* 기본 정보(PC 왼쪽) · 처음 오시는 분께(PC 오른쪽) · 공간 소개(PC 왼쪽 아래) */}
                    {(facts.length > 0 || steps.length > 0 || profile?.intro) && (
                        <div className="min-[900px]:grid min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] min-[900px]:grid-rows-[auto_1fr] min-[900px]:items-start min-[900px]:gap-x-16">
                            {facts.length > 0 && (
                                <section className={`${sec} min-[900px]:col-start-1 min-[900px]:row-start-1`} aria-labelledby="v-facts">
                                    <h2 id="v-facts" className={h2}>기본 정보</h2>
                                    <dl className="mt-2">
                                        {facts.map(f => (
                                            <div key={f.label} className="grid grid-cols-[86px_minmax(0,1fr)] gap-3 border-b border-line/20 py-[11px]">
                                                <dt className="text-[14px] text-ink-soft">{f.label}</dt>
                                                <dd className="font-semibold text-ink"><FactValue f={f} />{f.note && <span className="mt-0.5 block whitespace-pre-line text-[13px] font-normal text-ink-soft">{f.note}</span>}</dd>
                                            </div>
                                        ))}
                                    </dl>
                                </section>
                            )}
                            {(steps.length > 0 || profile?.vary) && (
                                <section className={`${sec} min-[900px]:col-start-2 min-[900px]:row-span-2 min-[900px]:row-start-1`} aria-labelledby="v-way">
                                    <h2 id="v-way" className={h2}>처음 오시는 분께</h2>
                                    <p className="mt-[3px] text-[13px] text-ink-soft">문 앞에 도착해서 나올 때까지, 순서대로 적었어요.</p>
                                    <ol className="mt-[18px]">
                                        {steps.map((s, k) => (
                                            <li key={s.title} className="relative pb-[26px] pl-[26px] last:pb-0">
                                                {k < steps.length - 1 && <span className="absolute bottom-[-6px] left-[5px] top-5 w-0.5 bg-line/20" aria-hidden />}
                                                <span className="absolute left-0 top-[7px] h-3 w-3 rounded-full bg-accent" aria-hidden />
                                                <h3 className="text-[17px] font-bold leading-[1.5] text-ink">{s.title}</h3>
                                                {s.lines.length > 0 && (
                                                    <ul>{s.lines.map(l => <li key={l} className="border-b border-line/20 py-[7px] text-ink last:border-b-0">{l}</li>)}</ul>
                                                )}
                                                {s.entrance && entranceN !== null && photos[entranceN] && (
                                                    <div className="mt-2.5 aspect-[3/2] overflow-hidden rounded-xl min-[900px]:max-w-[440px]">
                                                        <ZoomButton set="g" n={entranceN} label={photos[entranceN].alt}>
                                                            {/* eslint-disable-next-line @next/next/no-img-element -- 사진 주소는 서명 주소로 넘겨주는 라우트라 이미지 최적화를 거치지 않는다 */}
                                                            <img src={photos[entranceN].src} alt={photos[entranceN].alt} loading="lazy" className="block h-full w-full object-cover" />
                                                        </ZoomButton>
                                                    </div>
                                                )}
                                            </li>
                                        ))}
                                    </ol>
                                    {profile?.vary && <p className="mt-5 rounded-xl bg-soft px-3.5 py-3 text-[14px] text-ink">{profile.vary}</p>}
                                </section>
                            )}
                            {profile?.intro && (
                                <section className={`${sec} min-[900px]:col-start-1 min-[900px]:row-start-2`} aria-labelledby="v-intro">
                                    <h2 id="v-intro" className={h2}>공간 소개</h2>
                                    <p className="mt-2.5 whitespace-pre-line leading-[1.75] text-ink">{profile.intro}</p>
                                    {!profile.introByPica && <p className="mt-[3px] text-[13px] text-ink-soft">공간이 직접 쓴 소개</p>}
                                </section>
                            )}
                        </div>
                    )}

                    {/* 공간이 전하는 말 */}
                    {profile && profile.say.length > 0 && (
                        <section className={sec} aria-labelledby="v-say">
                            <h2 id="v-say" className={h2}>공간이 전하는 말</h2>
                            <dl className="mt-3.5 grid gap-2.5 min-[900px]:grid-cols-2 min-[900px]:gap-3">
                                {profile.say.map((s, k) => (
                                    <div key={s.title} className={`rounded-[14px] bg-accent-soft px-[18px] py-4 ${k === profile.say.length - 1 && profile.say.length % 2 === 1 ? "min-[900px]:col-span-2" : ""}`}>
                                        <dt className="text-[13px] font-bold text-accent">{s.title}</dt>
                                        <dd className="mt-1 whitespace-pre-line text-[16px] leading-[1.65] text-ink">{s.text}</dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    )}

                    {/* 출처 줄 */}
                    {hasContent(profile) && (
                        <p className="mx-4 mt-8 border-t border-line/20 pt-4 text-[13px] text-ink-soft min-[900px]:mx-0 min-[900px]:mt-11">
                            {profile.partPica ? `${venue.name}에서 알려 준 정보에 피카가 확인한 내용을 더했어요.` : `${profile.byPica ? "피카가 확인한 정보" : `${venue.name}에서 직접 알려 준 정보`}${photos.length ? "와 사진이에요" : "예요"}.`} <span className="pica-num">{profile.at}</span> 기준.
                        </p>
                    )}

                    {/* 이곳 행사를 여는 곳 */}
                    {hosts.length > 0 && (
                        <section className={sec} aria-labelledby="v-hosts">
                            <h2 id="v-hosts" className={h2}>이곳 행사를 여는 곳</h2>
                            <ul className="mt-2">
                                {hosts.map(h => (
                                    <li key={h.org.id}>
                                        <Link href={`/orgs/${h.org.id}`} className="grid grid-cols-[40px_minmax(0,1fr)_auto] items-center gap-2.5 border-b border-line py-2.5 text-ink no-underline">
                                            <span className={`grid h-10 w-10 place-items-center rounded-full ${h.org.kind === "기관" ? "bg-ink text-white" : "bg-card shadow-[0_0_0_1px_var(--pk-line)]"}`}>
                                                {h.org.kind === "기관" ? <Landmark className="h-[19px] w-[19px]" aria-hidden /> : <Users className="h-[19px] w-[19px]" aria-hidden />}
                                            </span>
                                            <span className="min-w-0">
                                                <span className="flex flex-wrap items-center gap-1.5 text-[14.5px] font-bold leading-[1.35]">{h.org.name}{h.org.partner_since && <PartnerSeal small />}</span>
                                                <span className="mt-px block text-[12.5px] text-ink-soft">{h.org.kind === "기관" ? "기관" : h.org.kind === "개인" ? "예술가" : "단체"} · {h.roles.join("·")}</span>
                                            </span>
                                            <span className="pica-num whitespace-nowrap text-[13px] font-semibold text-ink-soft">{h.count}건</span>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {/* 지난 행사 */}
                    {past.length > 0 && (
                        <section className={sec} aria-labelledby="v-past">
                            <h2 id="v-past" className={h2}>지난 행사 <span className="text-[14px] font-normal text-ink-soft" style={{ fontFamily: "inherit" }}>최근 1년 {past.length}건</span></h2>
                            <ul className="mt-1">
                                {past.map(e => (
                                    <li key={e.id} className="grid grid-cols-[96px_minmax(0,1fr)] gap-2.5 border-b border-line py-2.5 text-[14px]">
                                        <span className="pica-num text-[13px] text-ink-soft">{formatPeriod(e.event_date_start, e.event_date_end).replace(/^\d{4}\./, "")}</span>
                                        <Link href={`/events/${e.id}`} prefetch={false} className="min-w-0 truncate font-semibold text-ink hover:underline">{e.title}</Link>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {/* 캘린더 구독 */}
                    <section className={sec} aria-label="이곳 일정 캘린더로 받기">
                        <a href={`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`} target="_blank" rel="noopener noreferrer"
                            className="flex h-[46px] items-center justify-center gap-1.5 rounded-full bg-card text-[15px] font-bold text-ink shadow-[0_0_0_1px_var(--pk-line)] min-[900px]:max-w-[420px]">
                            <CalendarPlus className="h-[18px] w-[18px]" aria-hidden /> 이곳 일정 캘린더로 받기
                        </a>
                        <p className="mt-1.5 text-[12px] text-ink-soft">애플·기타 캘린더: <a href={webcal} className="underline">구독 주소 열기</a></p>
                    </section>

                    <p className="mx-4 mb-6 mt-5 rounded-xl border-[1.5px] border-dashed border-line px-3.5 py-3 text-[13px] leading-[1.6] text-ink-soft min-[900px]:mx-0">
                        {profile ? "공간이 알려 준 정보는 공간이 공개에 동의한 것만 싣습니다. " : "휴관일·객석은 공식 안내로 확인한 값만 적습니다. "}일정과 예매는 각 행사의 원본 안내 페이지에서 확인해 주세요.
                    </p>
                    {canEdit && <SpaceEditEntry venueId={venue.id} />}
                </div>
            </main>
        </PhotoViewerProvider>
    );
}

function VenueActions({ venue, hideRoute }: { venue: Venue; hideRoute?: boolean }) {
    return <><VenueFollowButton venueId={venue.id} icon />{!hideRoute && <VenueRoute name={venue.name} region={venue.region} lat={venue.lat} lng={venue.lng} appname={new URL(SITE_URL).host} block />}</>;
}
