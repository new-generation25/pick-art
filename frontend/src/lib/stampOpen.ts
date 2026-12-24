/** 행사 화면에서 «내 우표 보기»를 누르면 우표첩이 그 우표를 바로 편다. 주소에는 남기지 않는다(방문 통계에 어느 우표인지 나가지 않게, specs/035 FR-011) */
let waiting: string | null = null;
export function openInBook(id: string) { waiting = id; }
export function takeOpen(): string | null { const id = waiting; waiting = null; return id; }
/** 행사 화면에서 지난해 우표를 붙이고 «우표첩 보기»를 누르면 그 해를 편다 */
let year: string | null = null;
export function openYear(y: string) { year = y; }
export function takeYear(): string | null { const y = year; year = null; return y; }
/** 우표첩을 보고 있을 때 상단 «우표첩»을 누르면 앨범으로 돌아가라는 신호 */
export const HOME_SIGNAL = "pica-stamps-home";
