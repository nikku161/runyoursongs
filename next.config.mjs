/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  basePath: "/runyoursongs",
  // The Neon serverless driver is fine to bundle, but keep node built-ins external.
  serverExternalPackages: ["@neondatabase/serverless"],
  async headers() {
    return [
      {
        // The API + the authenticated app internals should never be indexed; the public
        // landing and /p/<slug> share pages stay indexable (that's P5's job).
        source: "/api/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
