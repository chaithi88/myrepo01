'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

export function QrDisplay(props: {
  opaqueToken: string;
  dimmed?: boolean;
  label?: string;
}) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [fail, setFail] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setFail(false);
    void QRCode.toDataURL(props.opaqueToken, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 280,
      color: { dark: '#001C49', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setFail(true);
      });
    return () => {
      cancelled = true;
    };
  }, [props.opaqueToken]);

  if (fail) {
    return (
      <div className="qr qr--error" role="alert">
        Could not render QR. Refresh the pass.
      </div>
    );
  }

  return (
    <div
      className={`qr ${props.dimmed ? 'qr--dimmed' : ''}`}
      data-testid="qr-display"
      aria-label={props.label ?? 'Pickup presentation QR'}
    >
      {dataUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={dataUrl} alt="" width={280} height={280} />
      ) : (
        <div className="qr__skeleton" aria-busy="true">
          Updating pass…
        </div>
      )}
    </div>
  );
}
