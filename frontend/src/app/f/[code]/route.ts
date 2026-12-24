// 짧은 주소 /f/<id 앞 8자> → 페이스북용(행사 먼저, 없으면 공간). lib/shortLinkServer
import { shortResponse } from "@/lib/shortLinkServer";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
    return shortResponse(req, "f", (await params).code);
}
