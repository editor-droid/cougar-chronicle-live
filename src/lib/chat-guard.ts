export const CHAT_MAX_INPUT_CHARS = 4000;

/**
 * Free, published stories only. Premium and print copies are paywalled and
 * must not be copied into the public chatbot prompt.
 */
export const publicChatArticleWhere = {
  state: 'PUBLISHED' as const,
  isPremium: false,
  printEditionId: null,
};

export function isPublicChatArticle(post: {
  state?: string | null;
  isPremium?: boolean | null;
  printEditionId?: string | null;
}): boolean {
  return post.state === 'PUBLISHED' && post.isPremium !== true && !post.printEditionId;
}

export type PublicChatMessage = { role: 'user' | 'assistant'; content: string };

/**
 * Client messages may only be user or assistant. A system or developer
 * message is rejected so it cannot replace the server prompt.
 */
export function publicChatMessages(
  messages: unknown,
): { ok: true; messages: PublicChatMessage[] } | { ok: false; reason?: 'long' } {
  if (!Array.isArray(messages) || messages.length === 0) return { ok: false };
  const recent = messages.slice(-12);
  const out: PublicChatMessage[] = [];
  for (const message of recent) {
    if (!message || typeof message !== 'object') return { ok: false };
    const record = message as { role?: unknown; content?: unknown };
    const role = typeof record.role === 'string' ? record.role.toLowerCase() : '';
    if (role === 'system' || role === 'developer') return { ok: false };
    if (role !== 'user' && role !== 'assistant') return { ok: false };
    if (typeof record.content === 'string' && record.content.length > CHAT_MAX_INPUT_CHARS) {
      return { ok: false, reason: 'long' };
    }
    const content = typeof record.content === 'string' ? record.content : '';
    out.push({ role, content });
  }
  if (out.length === 0) return { ok: false };
  return { ok: true, messages: out };
}

/** Current-page context is only for free article URLs, never premium or print. */
export function chatMayUseArticlePath(pathname: unknown): pathname is string {
  if (typeof pathname !== 'string' || pathname.length === 0 || pathname.length > 300) {
    return false;
  }
  if (
    pathname.startsWith('/premium-article') ||
    pathname.startsWith('/print-edition')
  ) {
    return false;
  }
  return (
    pathname.startsWith('/article/') ||
    /^\/[a-z0-9]+(?:-[a-z0-9]+)*\/?$/i.test(pathname)
  );
}
