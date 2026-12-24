/**
 * 배포 뒤 없어진 화면 파일 때문에 난 오류인지, 그때 저절로 새로 고쳐도 되는지 (2026-12-24 운영자
 * «사용자들이 사용중에 자꾸 푸시를 하면 앱에 오류가 생기나?», «자동 새로고침하면 입력하던 내용이 없어지지 않아?», «만들어 줘»).
 * 글을 쓰는 화면(설문·협약·제보·로그인·내 정보·관리자)은 저절로 새로 고치지 않고 단추만 보인다.
 */
export function isMissingFile(e: { name?: string; message?: string } | null | undefined): boolean {
    return e?.name === "ChunkLoadError" || /Loading (CSS )?chunk [^ ]+ failed|Failed to load chunk |Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(e?.message || "");
}
/** 보기만 하는 화면만 적는다. 새 화면은 여기에 넣기 전까지 저절로 새로 고치지 않는다 */
const VIEW_ONLY = [/^\/$/, /^\/region\/[^/]+(\/[^/]+)?\/?$/, /^\/events\/[^/]+\/?$/, /^\/venues(\/[^/]+)?\/?$/, /^\/orgs\/[^/]+\/?$/, /^\/about\/?$/, /^\/calendar\/?$/];
export const RELOAD_KEY = "pica-reload-at";
export const RELOAD_GAP = 10 * 60 * 1000;
/** 저절로 새로 고칠까: 없어진 파일 + 보기만 하는 화면 + 인터넷에 연결됨 + 10분 안에 이미 한 적 없음(되풀이 방지) */
export function shouldReload(e: { name?: string; message?: string } | null, path: string, lastAt: string | null, now: number, online = true): boolean {
    const last = Number(lastAt) || 0;
    return online && isMissingFile(e) && VIEW_ONLY.some(r => r.test(path)) && !(last > 0 && now - last < RELOAD_GAP);
}
