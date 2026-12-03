// Role router (SPEC R-1; ARCHITECTURE AD-4): one app, three experiences.
import type { GameView, SessionInfo } from '@wits/shared';
import { useEffect, useState } from 'react';
import { clearSession, loadSession, saveSession, socket } from './socket';
import { useScreenWake } from './wake';
import { ControllerView } from './views/ControllerView';
import { DisplayView } from './views/DisplayView';
import { Landing } from './views/Landing';
import { PlayerView } from './views/PlayerView';

export function App() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [view, setView] = useState<GameView | null>(null);
  const [connected, setConnected] = useState(socket.connected);
  const [resuming, setResuming] = useState(() => loadSession() !== null);
  const [notice, setNotice] = useState<string | null>(null);
  // Every device in a game stays awake, lobby to final standings (SPEC N-11, N-12).
  const wake = useScreenWake(session !== null && view !== null);

  useEffect(() => {
    const onView = (v: GameView) => setView(v);
    const onDisconnect = () => setConnected(false);
    // Another device took over hosting (SPEC R-11): back to the start, with the reason.
    const onEnded = (reason: string) => {
      clearSession();
      setSession(null);
      setView(null);
      setNotice(reason);
    };
    // Runs on first connect and after every reconnect (SPEC N-5).
    const onConnect = async () => {
      setConnected(true);
      const saved = loadSession();
      if (saved) {
        const result = await socket.emitWithAck('session:resume', { token: saved.token });
        if (result.ok) {
          setSession(result.data);
        } else {
          clearSession();
          setSession(null);
          setView(null);
        }
      }
      setResuming(false);
    };
    socket.on('game:view', onView);
    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('session:ended', onEnded);
    if (socket.connected) void onConnect();
    return () => {
      socket.off('game:view', onView);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('session:ended', onEnded);
    };
  }, []);

  const enter = (info: SessionInfo) => {
    saveSession(info);
    setSession(info);
  };

  const leave = () => {
    clearSession();
    setSession(null);
    setView(null);
    // A fresh connection drops this tab's seat binding on the server.
    socket.disconnect().connect();
  };

  const banner = !connected && <div className="banner">Reconnecting…</div>;

  if (resuming || (session && !view)) {
    return (
      <>
        {banner}
        <main className="center-screen">
          <p className="muted">Connecting…</p>
        </main>
      </>
    );
  }

  let screen;
  if (!session || !view)
    screen = (
      <>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        <Landing
          onEnter={(info) => {
            setNotice(null);
            enter(info);
          }}
        />
      </>
    );
  else if (view.role === 'player') screen = <PlayerView view={view} onLeave={leave} />;
  else if (view.host?.view === 'controller')
    screen = <ControllerView view={view} onLeave={leave} />;
  else screen = <DisplayView view={view} onLeave={leave} />;

  return (
    <>
      {banner}
      {screen}
      {wake === 'blocked' && (
        // SPEC N-13: the game still works; this only explains why the screen may lock.
        <div className="wake-hint" role="status">
          This screen may go to sleep. Turn off auto-lock for the game.
        </div>
      )}
    </>
  );
}
