'use server';

import { auth } from '@/auth';
import { revalidatePath } from 'next/cache';
import { saveSubscriberPreferences } from '@/lib/subscriber-admin';
import { prefsFromForm } from '@/lib/subscriber-prefs';

export async function toggleNewsletter(formData: FormData) {
  const session = await auth();
  if (!session?.user?.email) return;

  try {
    await saveSubscriberPreferences(
      session.user.email,
      prefsFromForm(formData),
      session.user.name,
    );
    revalidatePath('/account');
  } catch (error) {
    console.error('Error toggling newsletter:', error);
  }
}
