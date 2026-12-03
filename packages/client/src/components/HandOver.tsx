// Shows the host code and opens a two-minute hand-over, so another device can take the
// controls (SPEC R-3, R-11). Only shown on the device that holds them.
import type { HostInfo } from '@wits/shared';
import { useState } from 'react';
import { socket } from '../socket';

export function HandOver({ host, label }: { host: HostInfo; label: string }) {
  const [shown, setShown] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reveal = async () => {
    if (shown) return setShown(false);
    setShown(true);
    const result = await socket.emitWithAck('host:offerControls');
    setError(result.ok ? null : result.message);
  };

  return (
    <span className="handover">
      <button className="link" onClick={() => void reveal()}>
        {shown ? `Host code: ${host.hostCode}` : label}
      </button>
      {shown && host.handoffOpen && (
        <span className="muted">another device can take the controls for 2 min</span>
      )}
      {error && <span className="error">{error}</span>}
    </span>
  );
}
