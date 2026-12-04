// The host's private second device: answer + controls (SPEC R-3).
import type { GameView } from '@wits/shared';
import { HandOver, HandOverRequest } from '../components/HandOver';
import { HostControls } from '../components/HostControls';
import { JudgementFx } from '../components/JudgementFx';

export function ControllerView({ view, onLeave }: { view: GameView; onLeave: () => void }) {
  return (
    <main className="controller">
      <header className="bar">
        <strong>Controller</strong>
        <span className="muted">Game {view.lobbyCode}</span>
        {view.host && <HandOver host={view.host} label="Hand over" />}
        <button className="link" onClick={onLeave}>
          Leave
        </button>
      </header>
      {/* Another device, or the display, asking for the controls (R-13). */}
      {view.host && <HandOverRequest host={view.host} />}
      <HostControls view={view} showBoard />
      {/* Sound plays on the display only, so the room hears one cue (AD-10). */}
      <JudgementFx judgement={view.lastJudgement} sound={false} />
    </main>
  );
}
