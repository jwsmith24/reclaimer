import { useEffect, useRef } from 'react';
import { overlay } from '../overlay';
import { ActionBar, BagPanel, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, ZoneLabel } from './Frames';
import { CombatLog } from './CombatLog';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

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
      <div className="world-layer" ref={layer}>
        <Nameplates />
      </div>
      <div className="frames">
        <PlayerFrame />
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
      <DebugPanel />
      <HelpPanel />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
