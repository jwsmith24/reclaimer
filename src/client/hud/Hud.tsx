import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import { debugging, config, sendIntent, useUi } from '../store';
import { loadProgress, preloadShop } from '../scene/assets';
import { startSound } from '../audio/music';
import { describeSave, play, savedWhen, saveStatus, storedSave } from '../save';
import type { Save } from '../../core/save';
import { fromCode, type CodeProblem } from '../../core/saveCode';
import { goThrough, toBeat } from '../opening';
import { overlay } from '../overlay';
import { ActionBar, ActionPrompt, BagPanel, CombatFlash, Messages, Nameplates, PlayerCastBar, PlayerFrame, TargetFrame, Tooltip, TravelFade, ZoneLabel } from './Frames';
import { Compass } from './Compass';
import { CombatLog } from './CombatLog';
import { QuestBanner, QuestTracker } from './Quests';
import { SkillsPanel, XpBar } from './Skills';
import { CogIcon } from './icons';
import { Menu } from './Menu';
import { StanceBar } from './StanceBar';
import { MoveButtons, Stick, TouchMenu, UseButton } from './Touch';
import { HeldStack } from './Slots';
import { DebugPanel, HelpPanel, HexMap, PanelRange, StructurePanels } from './Panels';

/** Covers the world until the models have downloaded. */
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

/**
 * What there is before play, once the models have loaded: the mage takes you on in his shop, or you go on from where
 * you left off. Until then no key reaches the game.
 */
function Intro() {
  const { done } = useSyncExternalStore(loadProgress.subscribe, loadProgress.get);
  const [open, setOpen] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [name, setName] = useState('');
  const [stored] = useState(storedSave);
  const saved = stored && typeof stored === 'object' ? stored : null;
  const [view, setView] = useState<'return' | 'new' | 'code'>(saved ? 'return' : 'new');
  const input = useRef<HTMLInputElement>(null);
  const { title, says, answers, prompt } = config.zone.intro;
  const opening = useUi((u) => u.opening);
  const ready = useUi((u) => u.shopReady);
  const talking = view === 'new';
  useEffect(() => {
    if (leaving) return;
    if (talking) preloadShop();
    toBeat(talking && done ? 'hire' : null);
  }, [talking, done, leaving]);
  useEffect(() => {
    if (!done || !open || leaving) return;
    input.current?.focus();
    const swallow = (e: KeyboardEvent) => {
      if (e.target === input.current || (e.target as Element | null)?.closest?.('.intro')) return;
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', swallow, { capture: true });
    return () => window.removeEventListener('keydown', swallow, { capture: true });
  }, [done, open, leaving, view]);
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setOpen(false), 600);
    return () => clearTimeout(t);
  }, [leaving]);
  if (!done || !open) return null;
  // Another tab may have played on since this one opened.
  const latest = () => {
    const now = storedSave();
    return now && typeof now === 'object' ? now : saved;
  };
  const start = (from: Save | null) => {
    if (leaving) return;
    // Browsers only let a page make a sound once it has been pressed.
    startSound();
    play(from);
    // Give the keyboard back to the game right away, not after the fade.
    (document.activeElement as HTMLElement | null)?.blur();
    setLeaving(true);
  };
  const sign = (e: FormEvent) => {
    e.preventDefault();
    startSound();
    toBeat('job');
  };
  const leave = (skip?: boolean) => {
    if (leaving) return;
    sendIntent({ type: 'setName', name });
    start(null);
    goThrough(skip);
  };
  const beat = opening === 'job' || opening === 'gate' ? opening : 'hire';
  return (
    <div
      className={`intro ${leaving ? 'leaving' : ''} ${talking ? 'talk' : ''} ${ready ? 'ready' : ''}`}
      onKeyDown={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="intro-card">
        {talking ? <div className="intro-who">The mage</div> : <div className="intro-title">{title}</div>}
        {talking && (
          <p key={beat} className="intro-line">
            “{says[beat].replace('{name}', name.trim() || config.player.name)}”
          </p>
        )}
        {talking && beat !== 'hire' && (
          <div key={`${beat} answer`} className="intro-choices">
            <button className="primary" autoFocus onClick={() => (beat === 'job' ? toBeat('gate') : leave())}>
              {answers[beat]}
            </button>
            <button type="button" className="intro-link" onClick={() => leave(true)}>
              Skip
            </button>
          </div>
        )}
        {talking && beat === 'hire' && (
          <>
            <form className="intro-sign" onSubmit={sign}>
              <div className="intro-sign-row">
                <input
                  aria-label={prompt}
                  id="player-name"
                  ref={input}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={config.player.nameMaxLength}
                  placeholder={config.player.name}
                  autoComplete="off"
                  spellCheck={false}
                />
                <button type="submit" className="primary">
                  {answers.hire}
                </button>
              </div>
            </form>
            {saved && (
              <p className="intro-note">
                Beginning again erases {saved.hero.name || config.player.name}’s progress.{' '}
                <button type="button" className="intro-link" onClick={() => setView('return')}>
                  Go back
                </button>
              </p>
            )}
            {stored === 'newer' && <p className="intro-note">Your save is from a newer version. Reload the page to update. Starting now will replace it.</p>}
            {stored === 'outdated' && <p className="intro-note">The game has changed too much to load your old save. You will start a new game.</p>}
            {stored === 'unreadable' && <p className="intro-note">Your old save can’t be read.</p>}
          </>
        )}
        {view === 'return' && saved && <Return save={saved} onContinue={() => start(latest())} onNew={() => setView('new')} />}
        {view === 'code' ? (
          <LoadCode replacing={saved} onLoad={start} onBack={() => setView(saved ? 'return' : 'new')} />
        ) : (
          beat === 'hire' && (
            <p className="intro-note">
              <button type="button" className="intro-link" onClick={() => setView('code')}>
                Load a save code
              </button>
            </p>
          )
        )}
      </div>
    </div>
  );
}

/** For someone who has been here before. */
function Return({ save, onContinue, onNew }: { save: Save; onContinue: () => void; onNew: () => void }) {
  return (
    <div className="intro-return">
      <p className="intro-line">Welcome back, {save.hero.name || config.player.name}.</p>
      <p className="intro-note">
        {describeSave(save)}. Saved {savedWhen(save)}.
      </p>
      <div className="intro-choices">
        <button className="primary" autoFocus onClick={onContinue}>
          Continue
        </button>
        <button onClick={onNew}>New game</button>
      </div>
    </div>
  );
}

const CODE_TROUBLE: Record<CodeProblem, string> = {
  'not-a-code': 'That isn’t a save code. One starts with RCL1.',
  damaged: 'Part of that code is missing or changed. Try copying all of it again.',
  unreadable: 'That code can’t be read.',
  outdated: 'That code is from an old version of the game and no longer works.',
  newer: 'That code is from a newer version of the game. Reload the page to get that version.',
};

/** Progress brought from somewhere else. It says what is in the code before anything is replaced. */
function LoadCode({ replacing, onLoad, onBack }: { replacing: Save | null; onLoad: (s: Save) => void; onBack: () => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Save | CodeProblem | null>(null);
  useEffect(() => {
    let current = true;
    setFound(null);
    if (text.trim()) void fromCode(text, config).then((f) => current && setFound(f));
    return () => {
      current = false;
    };
  }, [text]);
  const save = found && typeof found === 'object' ? found : null;
  const name = (s: Save) => s.hero.name || config.player.name;
  return (
    <div className="intro-return">
      <p className="intro-note">Copy a save code from the menu <CogIcon /> on your other device, and paste it here.</p>
      <textarea className="intro-code" aria-label="Save code" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
      {typeof found === 'string' && <p className="intro-note">{CODE_TROUBLE[found]}</p>}
      {save && (
        <p className="intro-note">
          {name(save)}: {describeSave(save).toLowerCase()}. Saved {savedWhen(save)}.
          {replacing && ` Loading it erases ${name(replacing)}’s progress here.`}
        </p>
      )}
      <div className="intro-choices">
        <button className="primary" disabled={!save} onClick={() => save && onLoad(save)}>
          Load this save
        </button>
        <button onClick={onBack}>Go back</button>
      </div>
    </div>
  );
}

/** Says so when progress is no longer being kept here. */
function SaveTrouble() {
  const status = useSyncExternalStore(saveStatus.subscribe, saveStatus.get);
  if (status === 'failed') return <div className="save-trouble">This browser isn’t storing your progress. It will be lost when you close the page.</div>;
  if (status !== 'elsewhere') return null;
  return (
    <div className="intro">
      <div className="intro-card">
        <div className="intro-title">Playing elsewhere</div>
        <p className="intro-note">The game is open in another tab, and your progress is being kept there. This tab has stopped saving.</p>
        <div className="intro-choices">
          <button className="primary" onClick={() => location.reload()}>
            Play here instead
          </button>
        </div>
      </div>
    </div>
  );
}

/** HTML HUD over the canvas. It reads state and sends intents; it never changes game state. */
export function Hud() {
  const touch = useUi((u) => u.touch);
  const arriving = useUi((u) => u.arriving || u.opening === 'through');
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    overlay.layer = layer.current;
    return () => {
      overlay.layer = null;
    };
  }, []);
  return (
    <div className={`hud ${touch ? 'touch' : ''} ${arriving ? 'arriving' : ''}`} onContextMenu={(e) => touch && e.preventDefault()}>
      {touch && <Stick />}
      <div className="vignette" />
      <CombatFlash />
      <TravelFade />
      <LoadingOverlay />
      <Intro />
      <SaveTrouble />
      <div className="world-layer" ref={layer}>
        <Nameplates />
        {!touch && <ActionPrompt />}
      </div>
      <div className="frames">
        <div className="frame-column">
          <PlayerFrame />
          {debugging && <DebugPanel />}
          <QuestTracker />
        </div>
        <TargetFrame />
      </div>
      <QuestBanner />
      <Compass />
      <ZoneLabel />
      <Messages />
      <div className="bottom-center">
        <XpBar />
        <PlayerCastBar />
        {!touch && <ActionBar />}
      </div>
      {touch ? (
        <>
          <div className="thumb-pad">
            <UseButton />
            <div className="thumb-row">
              <MoveButtons />
              <StanceBar />
            </div>
            <ActionBar />
          </div>
          <TouchMenu />
        </>
      ) : (
        <>
          <CombatLog />
          <StanceBar />
        </>
      )}
      <BagPanel />
      <StructurePanels />
      <HeldStack />
      <HexMap />
      <SkillsPanel />
      <HelpPanel />
      <Menu />
      <Tooltip />
      <PanelRange />
    </div>
  );
}
