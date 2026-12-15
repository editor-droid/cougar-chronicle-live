'use client';

import Script from 'next/script';

const IFRAME_ID = 'JotFormIFrame-fightforthefamily';

type JotformWindow = Window & {
  jotformEmbedHandler?: (selector: string, baseUrl: string) => void;
};

export default function FightForTheFamilyEmbed() {
  return (
    <>
      <iframe
        id={IFRAME_ID}
        title="Fight for the Family Contest"
        src="https://form.jotform.com/prolifeutah/fightforthefamily"
        allow="geolocation; microphone; camera; fullscreen"
        style={{ width: '100%', minHeight: '800px', border: 'none', display: 'block' }}
      />
      <Script
        src="https://cdn.jotform.com/s/umd/latest/for-form-embed-handler.js"
        strategy="afterInteractive"
        onLoad={() => {
          (window as JotformWindow).jotformEmbedHandler?.(
            `iframe[id='${IFRAME_ID}']`,
            'https://form.jotform.com/'
          );
        }}
      />
    </>
  );
}
