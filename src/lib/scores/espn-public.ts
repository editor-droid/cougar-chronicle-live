import { espnWebMirror } from './constants';

async function readJson(url: string, fetchFn: typeof fetch): Promise<unknown> {
  const response = await fetchFn(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`ESPN ${response.status}`);
  return response.json();
}

/** Browser ESPN read. A site.api failure is retried once on site.web.api. */
export async function fetchEspnJson(
  url: string,
  fetchFn: typeof fetch = ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)),
): Promise<unknown> {
  try {
    return await readJson(url, fetchFn);
  } catch (error) {
    const mirror = espnWebMirror(url);
    if (!mirror) throw error;
    return readJson(mirror, fetchFn);
  }
}
