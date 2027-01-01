/**
 * Must match next.config.mjs's `basePath`. Plain <a href> and fetch() calls
 * aren't auto-prefixed by Next's basePath (only <Link>/next/image are), so
 * every hardcoded root-absolute API/page path needs this manually.
 */
export const BASE_PATH = "/runyoursongs";
