const escapeAttr = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Zalo requires verifying the webhook domain. Set ZALO_SITE_VERIFICATION (the meta tag's
 * content value from developers.zalo.me) on Vercel and the build injects the tag into index.html.
 */
export function siteVerificationMeta(env: Record<string, string | undefined>): string {
  const content = env.ZALO_SITE_VERIFICATION?.trim();
  return content
    ? `<meta name="zalo-platform-site-verification" content="${escapeAttr(content)}" />`
    : "";
}
