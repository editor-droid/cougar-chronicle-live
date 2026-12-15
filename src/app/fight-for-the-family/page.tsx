import type { Metadata } from 'next';
import FightForTheFamilyEmbed from './form-embed';

export const metadata: Metadata = {
  title: 'Fight for the Family Contest',
  robots: {
    index: false,
    follow: false,
    googleBot: {
      index: false,
      follow: false,
    },
  },
};

export default function FightForTheFamilyPage() {
  return (
    <div className="container animate-fade-in" style={{ maxWidth: '720px', marginTop: '2rem', marginBottom: '5rem' }}>
      <h1 className="font-serif" style={{ fontSize: '2.5rem', marginBottom: '1rem' }}>
        Fight for the Family Contest
      </h1>
      <FightForTheFamilyEmbed />
    </div>
  );
}
