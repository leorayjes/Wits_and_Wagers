// Create or join a game (SPEC R-2, R-3, R-8, R-9).
import type { SessionInfo } from '@wits/shared';
import { DEFAULT_MAX_PLAYERS, MAX_MAX_PLAYERS, MIN_MAX_PLAYERS } from '@wits/shared/rules';
import { type FormEvent, useState } from 'react';
import { useAskForControls } from '../components/HandOver';
import { socket } from '../socket';
import { unlockAudio } from '../sounds';

export function Landing({ onEnter }: { onEnter: (info: SessionInfo) => void }) {
  // A scanned QR opens /?code=1234, so the player only types a name (R-9).
  const [code, setCode] = useState(
    () => new URLSearchParams(window.location.search).get('code') ?? '',
  );
  const [name, setName] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(DEFAULT_MAX_PLAYERS);
  const [hostCode, setHostCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fromQr = code.length === 4;

  const asking = useAskForControls();

  /** Runs a create or join; a null result means the user cancelled it. */
  const run = async (
    call: () => Promise<{ ok: true; data: SessionInfo } | { ok: false; message: string } | null>,
  ) => {
    setBusy(true);
    setError(null);
    try {
      const result = await call();
      if (!result) return;
      if (result.ok) onEnter(result.data);
      else setError(result.message);
    } catch {
      setError('Could not reach the game server.');
    } finally {
      setBusy(false);
    }
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    void run(() => socket.emitWithAck('game:join', { lobbyCode: code, name }));
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    unlockAudio(); // this tap lets the display play sounds later (AD-10)
    void run(() => socket.emitWithAck('game:create', { maxPlayers }));
  };

  const joinAsHost = (e: FormEvent) => {
    e.preventDefault();
    // While the host's device is connected, this waits for its approval (R-13).
    void run(() => asking.ask(() => socket.emitWithAck('host:join', { hostCode })));
  };

  return (
    <main className="landing">
      <h1 className="logo">
        Wits <span>&amp;</span> Wagers
      </h1>

      <form className="card" onSubmit={join}>
        <h2>Join a game</h2>
        <label>
          Game code
          <input
            inputMode="numeric"
            pattern="\d{4}"
            maxLength={4}
            placeholder="1234"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
            required
          />
        </label>
        <label>
          Your name
          <input
            maxLength={20}
            placeholder="Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus={fromQr}
            autoComplete="nickname"
            required
          />
        </label>
        <button className="primary" disabled={busy}>
          Join
        </button>
      </form>

      {error && <p className="error">{error}</p>}

      <details className="card host-options">
        <summary>Hosting a game? Start here</summary>
        <form onSubmit={create}>
          <h2>Host a new game</h2>
          <label>
            Max players
            <input
              type="number"
              min={MIN_MAX_PLAYERS}
              max={MAX_MAX_PLAYERS}
              value={maxPlayers}
              onChange={(e) => setMaxPlayers(Number(e.target.value))}
            />
          </label>
          <button className="primary" disabled={busy}>
            Create game
          </button>
          <p className="hint">This screen becomes the board. Put it on the TV or share it.</p>
        </form>
        <form onSubmit={joinAsHost}>
          <h2>Use this device as the host controller</h2>
          <label>
            Host code
            <input
              placeholder="ABCD2345"
              maxLength={8}
              value={hostCode}
              onChange={(e) => setHostCode(e.target.value.toUpperCase())}
              autoCapitalize="characters"
              required
            />
          </label>
          {asking.waiting ? (
            <p className="handover-waiting" role="status">
              Waiting for the host to approve on their screen…{' '}
              <button type="button" className="link" onClick={asking.cancel}>
                Cancel
              </button>
            </p>
          ) : (
            <button disabled={busy}>Join as controller</button>
          )}
        </form>
      </details>
    </main>
  );
}
