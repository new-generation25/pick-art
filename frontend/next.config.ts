import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // 관리자 흐름도 API 가 서버에서 읽는 HTML(public/ 에 두지 않음 — 관리자 확인 뒤에만 내준다). 서버 묶음에 함께 실리게 한다
  outputFileTracingIncludes: { "/api/admin/flow": ["./src/content/pipeline_flow.html"] },
  // 개발 서버(webpack)는 컴파일이 끝나고 잠시 쉬는 동안 캐시를 .next/dev/cache/webpack/*.pack.gz 로 직렬화하는데,
  // 이때 메모리가 2초 만에 1.8GB → 3.9GB로 튀었다(2026-11-01 12:38 실측, 요청 로그 없음, pack 파일 쓰기 시각과 일치).
  // 개발 중에는 디스크 캐시를 쓰지 않고 메모리 캐시만 쓴다. 재시작 후 첫 컴파일이 조금 느려지는 대신 이 급증이 없어진다.
  webpack: (config, { dev }) => {
    if (dev) config.cache = Object.freeze({ type: "memory" as const });
    return config;
  },
  // 단체 동의 칸 주소 (specs/016). 인스타 프로필 링크는 «#»을 «%23»으로 바꿔 저장해서 /partners%23join 이 404가 됐다(2026-11-26).
  // 짧은 주소 /join 도 같은 자리로 보낸다(문안·QR용)
  async redirects() {
    return [
      { source: "/join", destination: "/partners#join", permanent: true },
      { source: "/partners%23join", destination: "/partners#join", permanent: true },
      // 없앤 관리자 화면(specs/019 A0: 이메일 구독자·시스템 설정·AI 프롬프트)을 즐겨찾기로 열면 관리자 첫 화면으로
      { source: "/admin/subscribers", destination: "/admin", permanent: false },
      { source: "/admin/configs", destination: "/admin", permanent: false },
      { source: "/admin/ai-prompt", destination: "/admin", permanent: false },
      { source: "/admin/manual", destination: "/admin/events/new", permanent: false },
    ];
  },
  // 서비스 워커(public/sw.js)는 브라우저가 늘 새 판을 확인하도록 캐시하지 않는다
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
    ];
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'https',
        hostname: '**.supabase.co',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
      },
      {
        protocol: 'http',
        hostname: '127.0.0.1',
      },
      {
        protocol: 'http',
        hostname: 'localhost',
      },
    ],
  },
};

export default nextConfig;
