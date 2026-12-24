import Link from "next/link";
import { cachedDistrictVenueIds as getDistrictVenueIds, cachedPublishedEvents as getPublishedEvents } from "@/lib/publicCache";
import { FeedSections } from "@/components/ui/FeedSections";
import { FilterBar } from "@/components/ui/FilterBar";
import { EventList } from "@/components/ui/EventList";
import { MapButton } from "@/components/ui/MapButton";
import { GN_REGIONS, guList, regionList, regionPath, splitList } from "@/lib/regions";
import { SECTION_LABELS, type SectionKey } from "@/lib/feedOrder";
import { Box } from "@mantine/core";
import { ArrowLeft, CalendarPlus, MessageCircle } from "lucide-react";
import { INSTAGRAM_URL, InstagramIcon } from "@/components/ui/InstagramLink";
import { PushButton } from "@/components/ui/PushButton";
import { InstallHint } from "@/components/ui/InstallApp";
import { SearchTermCounter } from "@/components/ui/SearchTermCounter";
import { HomeSpecials } from "@/components/special/HomeSpecials";

/** 카카오톡 채널 «피카» 홈 (specs/017) */
const KAKAO_CHANNEL = "https://pf.kakao.com/_xoxdxkvX";

import { formatPeriod, todayKST } from "@/lib/utils";
import { orderFeed } from "@/lib/feedOrder";
import { ageLabel, fitsAge, kidsInfo, readKidsParam } from "@/lib/kids";
import { isEndingSoon } from "@/lib/eventDetails";
import { CATEGORIES, SUBCATEGORIES, SHOW_SUBCATEGORY, normalizeCategory } from "@/lib/categories";
import { homeDate } from "@/lib/homeDate";
import { toShelfCard } from "@/lib/shelfCard";
import { SpaceCard } from "@/components/venue/SpaceCard";
import { searchSpaces, spaceGroups, todaySpaces } from "@/lib/spaceList";
import { loadSpaces } from "@/lib/spaceListServer";

const DATE_LABEL: Record<string, string> = { today: "오늘", week: "이번 주", month: "이번 달", ending: "곧 끝남" };

export type HomeParams = {
  region?: string;
  category?: string;
  q?: string;
  date?: string;
  ended?: string;
  kids?: string;
  subscribed?: string;
  section?: string;
  sub?: string;
  gu?: string;
};

/** 홈 목록 화면. 지역 페이지(/region/[name])는 region 을 고정해 같은 화면을 쓴다 */
export async function HomeFeed({ params: resolvedParams, region, district }: { params: HomeParams; region?: string; district?: string }) {
  // 지역·분야는 필터 창에서 여러 개 고를 수 있다(«김해,양산», «공연,전시»). 위쪽 칩은 하나씩 (2026-11-26)
  const regions = region ? [region] : regionList(resolvedParams.region);
  const gus = district ? [district] : guList(resolvedParams.gu);
  if (gus.length && !regions.includes("부산")) regions.push("부산");
  // 예전 «체험·교육» 주소도 «체험»으로 (specs/015)
  const cats = [...new Set(splitList(resolvedParams.category).map(c => normalizeCategory(c)))].filter(c => (CATEGORIES as readonly string[]).includes(c));
  // 기간: 주소에 없으면 «이번 주»가 기본, «전체»는 date=all (lib/homeDate.ts)
  const dateKey = homeDate(resolvedParams.date, resolvedParams.q, resolvedParams.section);
  const filters = {
    region: regions.length === 1 ? regions[0] : undefined,
    regions: regions.length > 1 ? regions : undefined,
    category: cats.length === 1 ? cats[0] : undefined,
    categories: cats.length > 1 ? cats : undefined,
    search: resolvedParams.q,
    date: dateKey === "all" ? undefined : dateKey,
    ended: resolvedParams.ended
  };

  // 부산 구·군: 그 구에 있는 장소의 행사만 (장소를 모르는 행사는 «부산» 전체에만 나온다). 다른 지역 행사는 그대로
  const guVenues = new Set<string>();
  for (const g of gus) for (const id of await getDistrictVenueIds(g)) guVenues.add(id);
  const fetched = (await getPublishedEvents(filters)).filter((e: any) => !gus.length || e.region !== "부산" || guVenues.has(e.venue_id));

  // 아이와 같이 가기 좋은 곳(specs/004): 규칙·운영자 수정으로 행사마다 구분을 매기고, 「아이」 필터가 켜지면 맞는 것만 남긴다
  const kids = readKidsParam(resolvedParams.kids);
  const kidsOf = new Map(fetched.map((e: any) => [e.id, kidsInfo(e)]));
  const today = todayKST();
  // 「곧 끝남」(specs/006): 7일 넘게 하는 행사 중 7일 안에 끝나는 것
  const beforeSub = fetched
    .filter((e: any) => !kids.on || fitsAge(kidsOf.get(e.id)!, kids.age))
    .filter((e: any) => filters.date !== "ending" || isEndingSoon(e, today));
  // 세부 갈래(specs/015): 분야를 골랐을 때만. 칩에 쓸 세부별 건수는 세부로 거르기 전에 센다
  const subList = SHOW_SUBCATEGORY && filters.category ? SUBCATEGORIES[filters.category] ?? [] : [];
  const sub = subList.includes(resolvedParams.sub || "") ? resolvedParams.sub! : undefined;
  const subCounts = subList.map(name => ({ name, n: beforeSub.filter((e: any) => e.subcategory === name).length })).filter(x => x.n > 0);
  const dbEvents = sub ? beforeSub.filter((e: any) => e.subcategory === sub) : beforeSub;

  // DB 행을 EventCard 모양으로
  const toCard = (event: any) => ({
    kidMark: kidsOf.get(event.id)?.group === "target",
    endingSoon: isEndingSoon(event, today),
    ageBadge: kids.on ? ageLabel(kidsOf.get(event.id)?.minMonths ?? null) : undefined,
    kidRank: kids.on ? (kidsOf.get(event.id)?.group === "target" ? 0 : 1) : 0,
    id: event.id,
    title: event.title,
    category: event.category,
    subcategory: event.subcategory,
    date: formatPeriod(event.event_date_start, event.event_date_end),
    location: event.venue || event.region,
    imageUrl: event.poster_image_url,
    thumbUrl: event.poster_thumb_url,
    posterPlaceholder: event.poster_placeholder,
    source: event.source,
    isFree: event.is_free,
    isEnded: !!event.event_date_end && event.event_date_end < today,
  });

  // 선반 칸 (specs/014): lib/shelfCard.ts
  const toShelf = (e: any) => ({
    ...toShelfCard(e, today, kidsOf.get(e.id)?.group === "target"),
    kidRank: kids.on ? (kidsOf.get(e.id)?.group === "target" ? 0 : 1) : 0,
  });

  // 날짜 묶음(오늘·이번 주·다음 주·그 이후·상시·장기·최근 끝난 행사)과 묶음 안의 순서
  // 「아이」 필터가 켜지면 묶음 안에서 «아이 대상»을 먼저 (안정 정렬이라 그 안의 날짜 순서는 그대로)
  // 기간 «오늘»·«이번 주»(기본)·«이번 달»이면 오늘 열린 행사를 기간 길이와 상관없이 모두 «오늘»에
  // (12/7 운영자 — 긴 전시가 «상시·장기»로 접혀 숨던 일. «전체»·«곧 끝남»은 그대로)
  const ordered = orderFeed(dbEvents, today, { openToday: ["today", "week", "month"].includes(filters.date || "") });
  const sections = ordered.map(s => ({
    key: s.key,
    cards: s.items.map(toShelf).sort((a, b) => a.kidRank - b.kidRank),
  }));

  // 기간 필터(오늘·이번 주)를 걸었어도 그 뒤 기간 행사는 아래에 접힌 한 줄로 보여 준다(«상시·장기»처럼, 11/27 운영자).
  // 다른 조건(지역·분야·세부·아이·검색)은 그대로 둔다
  const AFTER: Record<string, SectionKey[]> = { today: ["week", "next"], week: ["next"] };
  const extraKeys = resolvedParams.section ? [] : AFTER[filters.date || ""] ?? [];
  let extraSections: typeof sections = [];
  if (extraKeys.length) {
    const rest = (await getPublishedEvents({ ...filters, date: undefined }))
      .filter((e: any) => !gus.length || e.region !== "부산" || guVenues.has(e.venue_id));
    for (const e of rest) if (!kidsOf.has(e.id)) kidsOf.set(e.id, kidsInfo(e));
    const restRows = rest
      .filter((e: any) => !kids.on || fitsAge(kidsOf.get(e.id)!, kids.age))
      .filter((e: any) => !sub || e.subcategory === sub);
    extraSections = orderFeed(restRows, today)
      .filter(s => extraKeys.includes(s.key))
      .map(s => ({ key: s.key, cards: s.items.map(toShelf).sort((a, b) => a.kidRank - b.kidRank) }));
  }
  // 순서: 기간 안 묶음 → 접힌 다음 기간 → 상시·장기 → 최근 끝난 행사
  const tailKeys: SectionKey[] = ["long", "ended"];
  // 묶음마다 앞 24장만 넘긴다(그리는 것은 12장, 관심 분야로 다시 줄 세울 여유). 건수는 total 로 따로
  // (2026-12-23 홈 무게: 638장을 다 실어 홈 HTML 533KB 중 약 429KB 가 카드 자료였다. «모두 보기»는 ?section= 으로 다 보여 준다)
  const SECTION_CARDS = 24;
  const shown = [
    ...sections.filter(s => !tailKeys.includes(s.key)),
    ...extraSections,
    ...sections.filter(s => tailKeys.includes(s.key)),
  ].map(s => ({ ...s, total: s.cards.length, cards: s.cards.slice(0, SECTION_CARDS) }));

  // «모두 보기»(?section=…): 그 묶음만 세로 목록. 다른 조건은 그대로 둔다
  const base = region ? regionPath(region, district) : "/";
  const keep = new URLSearchParams();
  for (const [k, v] of Object.entries(resolvedParams)) {
    if (typeof v === "string" && v && k !== "section" && k !== "subscribed" && !(region && k === "region")) keep.set(k, v);
  }
  const moreBase = `${base}${keep.toString() ? `?${keep.toString()}` : ""}`;
  // 접힌 다음 기간의 «모두 보기»는 기간 필터를 뺀 주소로
  const keepNoDate = new URLSearchParams(keep);
  keepNoDate.delete("date");
  const extraMoreBase = `${base}${keepNoDate.toString() ? `?${keepNoDate.toString()}` : ""}`;
  const sectionKey = resolvedParams.section as SectionKey | undefined;
  const one = sectionKey && SECTION_LABELS[sectionKey] ? ordered.find(s => s.key === sectionKey) : undefined;

  // 기본값(이번 주)만 걸린 상태는 «필터를 건» 것으로 치지 않는다
  const hasFilter = !!((regions.length && !region) || cats.length || sub || filters.search || resolvedParams.date || kids.on);
  // 기간 때문에 비어 보일 때 «전체 기간 보기»로 갈 주소(다른 조건은 그대로)
  const keepAllDates = new URLSearchParams(keep);
  keepAllDates.set("date", "all");
  const allDatesHref = `${base}?${keepAllDates.toString()}`;
  // 경남 18곳을 모두 골랐으면 «경남 전체»로 줄여 쓴다
  const GN_ONLY = GN_REGIONS.filter(r => r !== "부산");
  const allGn = GN_ONLY.every(r => regions.includes(r));
  const placeParts = allGn ? ["경남 전체", ...regions.filter(r => !GN_ONLY.includes(r))] : regions;
  const place = regions.length
    ? placeParts.map(r => r === "부산" && gus.length ? `부산 ${gus.join("·")}` : r).join(" · ")
    : null;

  // 공간(2026-12-24): 이름으로 찾으면 맞는 공간을 행사 위에, 필터 없는 첫 화면에는 직접 알려 준 공간으로 가는 자리를 아래에
  const plainHome = !region && !hasFilter && !one;
  const spaces = filters.search || plainHome ? await loadSpaces() : null;
  const onlySearch = !(regions.length || cats.length || sub || filters.date || kids.on); // 다른 조건 때문에 빈 것이면 «이 이름의 행사는 없어요»라고 하지 않는다
  const foundSpaces = spaces && filters.search ? searchSpaces(spaces, filters.search, regions, gus) : [];
  const toldSpaces = spaces && plainHome ? spaceGroups(spaces, null).told : [];

  return (
    <Box>

      {/* 칩 한 줄 (시안 f01). 큰 제목은 화면 읽기용으로만 둔다 */}
      <div className="mx-auto max-w-6xl px-4 pt-1 sm:px-6">
        <h1 className="sr-only">{place ? `${place}에서 열리는 공연·전시·축제` : "가까운 곳에서 열리는 공연·전시·축제"}</h1>
        <FilterBar subs={subCounts} total={beforeSub.length} />
        {(place || filters.search) && (
          <p className="mt-1 text-[13px] text-ink-soft">
            {place && <><b className="text-ink">{place}</b>에서 열리는 행사 </>}
            {filters.search && <>«<b className="text-ink">{filters.search}</b>» 찾은 결과 </>}
            <b className="pica-num text-ink">{dbEvents.length}</b>건
          </p>
        )}
        {/* 검색어 숫자(2026-12-23 C, 계정과 잇지 않음, 처리방침 새 판 시행일부터) */}
        {filters.search && <SearchTermCounter q={filters.search} region={regions.join(",")} results={dbEvents.length} />}
        {/* 특집 카드(specs/034): 거르기를 하지 않은 첫 화면에만(지역 화면은 빼고 — 카드의 건수가 전체 지역 것이다). 홈이 쓰는 공개 목록 캐시를 그대로 쓴다 */}
        {!hasFilter && !region && !filters.ended && !one && <HomeSpecials events={await getPublishedEvents()} today={today} />}

        {foundSpaces.length > 0 && (
          <section aria-label="찾은 공간" className="mt-4">
            <h2 className="text-[15px] font-bold text-ink">공간 <span className="pica-num text-accent">{foundSpaces.length}</span></h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{foundSpaces.slice(0, 6).map(s => <SpaceCard key={s.id} s={s} />)}</div>
            {foundSpaces.length > 6 && (
              <details className="mt-2">
                <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-ink-soft hover:text-ink">나머지 {foundSpaces.length - 6}곳 보기</summary>
                <div className="mt-1 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{foundSpaces.slice(6).map(s => <SpaceCard key={s.id} s={s} />)}</div>
              </details>
            )}
          </section>
        )}

      {/* 선반을 칩 줄과 같은 부모 안에 둔다: 칩 줄(sticky)은 부모 높이 안에서만 붙어 있으므로, 부모가 칩 줄 높이뿐이면
          내리자마자 같이 올라간다(specs/014 FR-006 «칩 줄 고정», 11/27 converge 에서 찾음). 좌우 여백은 예전과 같게 -mx-4 */}
      <div className="-mx-4 pb-6 pt-2">
        {one ? (
          <div className="px-4">
            <a href={moreBase} className="inline-flex items-center gap-1.5 py-2 text-[14px] font-semibold text-ink-soft hover:text-ink">
              <ArrowLeft size={16} aria-hidden /> 전체 묶음으로
            </a>
            <h2 className="pica-display mt-1 flex items-baseline gap-2 text-[25px] text-ink">
              {SECTION_LABELS[one.key].title}<span className="pica-num text-[22px] font-semibold text-accent">{one.items.length}</span>
            </h2>
            <p className="mb-4 text-[12.5px] text-ink-soft">{SECTION_LABELS[one.key].note}</p>
            <EventList initialEvents={one.items.map(toCard)} filters={filters} showEndNote={false} />
          </div>
        ) : shown.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <p className="text-[16px] font-bold text-ink">{onlySearch && foundSpaces.length ? "이 이름의 행사는 없어요. 위의 공간을 눌러 보세요" : "조건에 맞는 행사가 없어요"}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2">
              {filters.date && <a href={allDatesHref} className="inline-block rounded-full bg-accent px-5 py-2.5 text-[14px] font-bold text-on-accent">전체 기간 보기</a>}
              {hasFilter && <a href={base} className="inline-block rounded-full border border-line bg-card px-5 py-2.5 text-[14px] font-bold text-ink">필터 풀기</a>}
            </div>
          </div>
        ) : (
          <FeedSections sections={shown} moreBase={moreBase} folded={extraSections.map(s => s.key)} foldedMoreBase={extraMoreBase} />
        )}
      </div>
      </div>

      {/* «지도» 버튼 (specs/014 US3): 누르면 지금 필터 결과의 장소를 지도 시트로 */}
      {!one && (
        <MapButton
          showTip
          summary={[DATE_LABEL[filters.date || ""] || "", place || "", cats.length ? (sub ? `${cats[0]} · ${sub}` : cats.join("·")) : "", kids.on ? "아이와" : ""].filter(Boolean).join(" · ")}
          points={dbEvents.map((e: any) => ({ id: e.id, venueId: e.venue_id ?? null, today: (e.event_date_start || e.event_date_end || today) <= today }))}
          filters={filters}
        />
      )}

      {/* 공간이 직접 알려 준 안내로 가는 자리 (2026-12-24 운영자 «사용자 입장에서는?»): 날마다 여섯 곳씩 돌아가며, 모두는 공간 목록에서 */}
      {toldSpaces.length > 0 && (
        <section aria-labelledby="home-spaces" className="mx-auto max-w-6xl px-4 pt-6 sm:px-6">
          <div className="flex items-end justify-between gap-3">
            <div>
              <h2 id="home-spaces" className="pica-display text-[25px] leading-[1.15] text-ink">가 볼 만한 공간 <span className="pica-num text-[22px] font-semibold text-accent">{toldSpaces.length}</span></h2>
              <p className="mt-[3px] text-[12.5px] text-ink-soft">찾아가는 길과 처음 오시는 분께 하는 말을 공간이 직접 알려 줬어요.</p>
            </div>
            <Link href="/venues" className="inline-flex min-h-11 shrink-0 items-end pb-0.5 text-[13px] font-semibold text-ink-soft hover:text-ink">모두 보기</Link>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{todaySpaces(toldSpaces, today).map(s => <SpaceCard key={s.id} s={s} />)}</div>
        </section>
      )}

      {/* 소식 받기 (11/27): 메일을 보내는 기능이 없어 이메일 구독·키워드 알림 칸을 뺐다. 실제로 받아 볼 수 있는 길만 둔다 */}
      <section id="home-news" className="mt-6 bg-[var(--pk-soft)]">
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
          <h2 className="pica-display text-[22px] text-ink sm:text-[26px]">새 소식 받아 보기</h2>
          <p className="mt-1 text-[14px] text-ink-soft">찜한 행사 전날과 주말 행사를 휴대폰 알림으로, 또는 쓰시는 곳에서 받아 보세요.</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <PushButton compact />
            <Link href="/calendar" className="pica-chip"><CalendarPlus size={15} aria-hidden />캘린더로 받기</Link>
            <a href={KAKAO_CHANNEL} target="_blank" rel="noopener noreferrer" className="pica-chip"><MessageCircle size={15} aria-hidden />카카오톡 채널 «피카»</a>
            <a href={INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="pica-chip"><InstagramIcon size={15} />인스타그램 @picka.news</a>
          </div>
          {/* 앱으로 설치 안내 (specs/018 덧붙임). 이미 설치한 앱에서는 보이지 않는다 */}
          <InstallHint />
        </div>
      </section>
    </Box>
  );
}
