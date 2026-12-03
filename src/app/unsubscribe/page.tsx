import { redirect } from 'next/navigation';

export const dynamic = 'force-dynamic';

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] || '';
  return value || '';
}

/**
 * Old unsubscribe links land here. A signed token opens preferences.
 * A bare email does not unsubscribe anyone; it starts the email-in flow.
 */
export default async function UnsubscribePage(props: {
  searchParams: Promise<{ token?: string | string[]; email?: string | string[] }>;
}) {
  const params = await props.searchParams;
  const token = first(params.token);
  if (token) redirect(`/email-preferences?token=${encodeURIComponent(token)}`);
  redirect('/email-preferences');
}
