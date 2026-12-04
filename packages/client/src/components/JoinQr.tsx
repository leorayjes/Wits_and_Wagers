// Join QR, generated in the browser, and the host's pick of its address (SPEC R-9, R-10, R-14;
// ARCHITECTURE AD-13, AD-31).
import type { HostInfo } from '@wits/shared';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { socket } from '../socket';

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

/**
 * Which address the join QR shows, when phones could use more than one (SPEC R-14; AD-31).
 * The host's pick holds for the lobby; every screen in it follows.
 */
export function JoinAddressPicker({ host }: { host: HostInfo }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (host.joinOptions.length < 2) return null;

  const pick = async (url: string) => {
    setBusy(true);
    setError(null);
    const result = await socket.emitWithAck('host:setJoinUrl', { url }).catch(() => null);
    if (!result) setError('Could not reach the server.');
    else if (!result.ok) setError(result.message);
    setBusy(false);
  };

  return (
    <div className="join-address">
      <label>
        <span>Join address</span>
        <select value={host.joinUrl} disabled={busy} onChange={(e) => void pick(e.target.value)}>
          {host.joinOptions.map((o) => (
            <option key={o.url} value={o.url}>
              {o.label}: {o.url.replace(/^https?:\/\//, '')}
            </option>
          ))}
        </select>
      </label>
      <p className="muted">If phones can't open the address in the QR, pick another one here.</p>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
