// Only our own Supabase project may feed the image optimizer (not any *.supabase.co,
// which anyone can create and upload files to).
function supabaseHost() {
  try {
    return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname || "**.supabase.co";
  } catch {
    return "**.supabase.co";
  }
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  // A separate build folder lets "next build" run while the dev server uses .next.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  reactStrictMode: true,
  images: {
    // Modern formats first, WebP as the safe fallback for older browsers.
    formats: ["image/avif", "image/webp"],
    // Product photos are replaced rarely; a long cache TTL keeps repeat
    // visits and carousel swipes from re-downloading the same bytes.
    minimumCacheTTL: 60 * 60 * 24 * 30,
    remotePatterns: [
      { protocol: "https", hostname: supabaseHost() },
      { protocol: "https", hostname: "images.unsplash.com" },
      { protocol: "https", hostname: "**.googleusercontent.com" },
    ],
  },
};

export default nextConfig;