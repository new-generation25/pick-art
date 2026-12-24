/** 행사 화면에서 «내 우표 보기»를 누르면 우표첩이 그 우표를 바로 편다. 주소에는 남기지 않는다(방문 통계에 어느 우표인지 나가지 않게, specs/035 FR-011) */
let waiting: string | null = null;
export function openInBook(id: string) { waiting = id; }
export function takeOpen(): string | null { const id = waiting; waiting = null; return id; }
