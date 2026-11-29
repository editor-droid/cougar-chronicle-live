/**
 * Hosts next/image is allowed to optimize.
 * Proven from live HTML (homepage, articles, sports, videos, recruiting)
 * and from code that passes those URLs to next/image.
 * `**` is not used. A host that was not seen is not listed.
 */
export type ImageRemotePattern = {
  protocol: 'https';
  hostname: string;
};

export const imageRemotePatterns: ImageRemotePattern[] = [
  // Article, sports, and print images on the R2 custom domain.
  { protocol: 'https', hostname: 'cdn.thecougarchronicle.com' },
  // Older WordPress uploads still stored on the site host.
  { protocol: 'https', hostname: 'thecougarchronicle.com' },
  { protocol: 'https', hostname: 'www.thecougarchronicle.com' },
  // Recruiting portraits and some legacy body images are WordPress.com photon URLs.
  { protocol: 'https', hostname: 'i0.wp.com' },
  // YouTube thumbs (video cards). Stream thumbs use the customer host below.
  { protocol: 'https', hostname: 'i.ytimg.com' },
  // streamCustomerHost() is `${subdomain}.cloudflarestream.com`. Live host is
  // customer-rid446xgvtipvf0g.cloudflarestream.com.
  { protocol: 'https', hostname: '*.cloudflarestream.com' },
  // Google profile photos rendered on author pages via next/image.
  { protocol: 'https', hostname: 'lh3.googleusercontent.com' },
];
