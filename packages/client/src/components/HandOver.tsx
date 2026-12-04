// Handing the host controls to another device (SPEC R-3, R-11, R-13; ARCHITECTURE AD-25).
// The holder shows the host code; the other device enters it and asks; the holder approves.
import type { HostInfo, Result } from '@wits/shared';
import { useEffect, useRef, useState } from 'react';
import { socket } from '../socket';

/** Shows the host code, so another device can ask for the controls. Holder only. */
export function HandOver({ host, label }: { host: HostInfo; label: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="handover">
      <button className="link" onClick={() => setShown(!shown)}>
        {shown ? `Host code: ${host.hostCode}` : label}
      </button>
      {shown && <span className="muted">enter it on the other device, then approve here</span>}
    </span>
  );
}

/** The holder's answer to a device asking for the controls (R-13). Renders nothing otherwise. */
export function HandOverRequest({ host }: { host: HostInfo }) {
  const [error, setError] = useState<string | null>(null);
  const from = host.controlsRequest;
  if (!from) return null;

  const answer = async (approve: boolean) => {
    const result = await socket.emitWithAck('host:answerRequest', { approve });
    setError(result.ok ? null : result.message);
  };

  const asking =
    from === 'display'
      ? 'The display is asking for its controls back.'
      : 'Another device is asking for the host controls.';
  const effect =
    host.view === 'controller'
      ? 'If you approve, it runs the game and this device leaves it.'
      : 'If you approve, it runs the game and this screen shows only the board.';

  return (
    <div className="handover-request" role="alertdialog" aria-label="Hand over the controls?">
      <p>
        <strong>{asking}</strong> {effect}
      </p>
      <div className="handover-request-actions">
        <button className="primary" onClick={() => void answer(true)}>
          Approve
        </button>
        <button onClick={() => void answer(false)}>Decline</button>
      </div>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/**
 * For a device asking for the controls (R-13): `waiting` turns on when the server says the
 * holder must answer, and `cancel` withdraws the request. `ask` resolves to the claim's result,
 * or to null if the user cancelled it.
 */
export function useAskForControls() {
  const [waiting, setWaiting] = useState(false);
  const cancelled = useRef(false);

  useEffect(() => {
    const onAwaiting = () => setWaiting(true);
    socket.on('host:awaitingApproval', onAwaiting);
    return () => {
      socket.off('host:awaitingApproval', onAwaiting);
    };
  }, []);

  const ask = async <T,>(call: () => Promise<Result<T>>): Promise<Result<T> | null> => {
    cancelled.current = false;
    try {
      const result = await call();
      return !result.ok && cancelled.current ? null : result;
    } finally {
      setWaiting(false);
    }
  };

  const cancel = () => {
    cancelled.current = true;
    void socket.emitWithAck('host:cancelRequest');
  };

  return { waiting, ask, cancel };
}
