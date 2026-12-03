// Join QR, generated in the browser (SPEC R-9, R-10; ARCHITECTURE AD-13).
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';

export function joinLink(joinUrl: string, lobbyCode: string): string {
  return `${joinUrl}/?code=${lobbyCode}`;
}

export function JoinQr({
  joinUrl,
  lobbyCode,
  size,
  showText = true,
}: {
  joinUrl: string;
  lobbyCode: string;
  size: number;
  showText?: boolean;
}) {
  const link = joinLink(joinUrl, lobbyCode);
  const [qr, setQr] = useState<{ link: string; src: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(link, { margin: 1, width: size * 2, errorCorrectionLevel: 'M' })
      .then((src) => {
        if (!cancelled) setQr({ link, src });
      })
      .catch(() => {
        /* the plain-text address below still works */
      });
    return () => {
      cancelled = true;
    };
  }, [link, size]);

  return (
    <div className="join-qr">
      {qr?.link === link ? (
        <img src={qr.src} width={size} height={size} alt={`QR code to join: ${link}`} />
      ) : (
        <div style={{ width: size, height: size }} />
      )}
      {showText && (
        <div className="join-text">
          <div className="muted">Scan, or go to</div>
          <div className="join-url">{joinUrl.replace(/^https?:\/\//, '')}</div>
          <div className="muted">and enter code</div>
          <div className="join-code">{lobbyCode}</div>
        </div>
      )}
    </div>
  );
}
