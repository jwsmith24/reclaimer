import { useEffect, useRef, useSyncExternalStore } from 'react';
import { loadProgress } from '../scene/assets';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, ZoneLabel } from './Frames';
import { CombatLog } from './CombatLog';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

/** Covers the world until the KayKit models have downloaded. */
function LoadingOverlay() {
  const { loaded, total, done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  return (
    <div className={`loading ${done ? 'done' : ''}`}>
      <div className="loading-title">Reclaimer</div>
      <div className="loading-sub">Approaching the Reach…</div>
      <div className="bar loading-bar">
        <div className="bar-fill" style={{ width: `${(total ? loaded / total : 0) * 100}%` }} />
      </div>
    </div>
  );
}

/** HTML HUD over the canvas. It reads state and sends intents; it never changes game state. */
export function Hud() {
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.layer = layer.current;
    return () => {
      overlay.layer = null;
    };
  }, []);
  return (
    <div className="hud">
      <CombatFlash />
      <LoadingOverlay />
      <div className="world-layer" ref={layer}>
        <Nameplates />
        <ActionPrompt />
      </div>
      <div className="frames">
        <div className="frame-column">
          <PlayerFrame />
          <DebugPanel />
        </div>
        <TargetFrame />
      </div>
      <ZoneLabel />
      <Messages />
      <div className="bottom-center">
        <PlayerCastBar />
        <ActionBar />
      </div>
      <CombatLog />
      <BagPanel />
      <StructurePanels />
      <HexMap />
      <HelpPanel />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
