import { useEffect, useState, type ReactNode } from 'react';
import type { WorkOrderConfig } from '../../core/config';
import type { BagSlot, BuildingId, DebugKey, Material, StackPlace } from '../../core/types';
import { isFood, isGear, isMaterial, isRelic, isUpgrade, MATERIALS } from '../../core/types';
import { canAskOf, escortOf, hasWorker, holds, knownRecipes, livesHere, nextTalk, turnsIn, scrapOf, stockOf } from '../../core/interact';
import { dist } from '../../core/world';
import { charted, FINDS, isExplored, PLACES } from '../chart';
import { config, gameStore, localPlayer, sendDebug, sendIntent, setUi, uiStore, useGame, useUi, world } from '../store';
import { controller } from '../controller';
import { amountOf, slotProps, type Amount } from './Slots';
import { buildProgress, foodStat, gearStat, MAT_ICON, MAT_NAME, upgradeStat, useFrameNow } from './Frames';

export function Modal({ title, onClose, children, wide, low }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; low?: boolean }) {
  return (
    <div className={`modal ${wide ? 'wide' : ''} ${low ? 'low' : ''}`} onPointerDown={(e) => e.stopPropagation()}>
      <div className="modal-head">
        <span>{title}</span>
        <button className="close" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </div>
  );
}

const close = () => setUi({ panel: null });

/** Closes a structure panel when the player walks away from it. */
export function PanelRange() {
  useEffect(() => {
    const t = setInterval(() => {
      const ui = uiStore.get();
      const s = gameStore.get();
      const p = localPlayer(s);
      if (!ui.panel || !s || !p) return;
      const st = s.entities[ui.panel.structureId];
      if (!st || dist(st.pos, p.pos) > 9) setUi({ panel: null });
    }, 250);
    return () => clearInterval(t);
  }, []);
  return null;
}

/** `carried` counts what is in the bag as well as in the stash. */
function Cost({ cost, times = 1, carried = false }: { cost: Partial<Record<Material, number>>; times?: number; carried?: boolean }) {
  const s = useGame((x) => x);
  return (
    <span className="cost">
      {Object.entries(cost).map(([m, n]) => {
        const need = (n ?? 0) * times;
        const have = carried ? stockOf(s, localPlayer(s)!, m as Material) : s.stash[m as Material];
        return (
          <span key={m} className={have >= need ? 'ok' : 'short'}>
            {MAT_ICON[m as Material]} {have}/{need} {MAT_NAME[m as Material]}
          </span>
        );
      })}
    </span>
  );
}

// --------------------------------------------------------------------------

/** Gear and grave goods in the bag that can be broken down. Each needs a second click, since there is no undo. */
function ScrapList() {
  const bag = useGame((s) => localPlayer(s)!.bag);
  const [arming, setArming] = useState<string | null>(null);
  /** A button that has to be pressed twice. */
  const twice = (key: string, does: string, act: () => void) => (
    <button
      className={arming === key ? 'armed' : ''}
      onBlur={() => setArming(null)}
      // Lifting a finger counts as leaving, which would undo every first tap.
      onPointerLeave={(e) => e.pointerType !== 'touch' && setArming(null)}
      onClick={() => {
        if (arming === key) act();
        setArming(arming === key ? null : key);
      }}
    >
      {arming === key ? 'Confirm' : does}
    </button>
  );
  const gear = bag.flatMap((s, bagIndex) => (s && (isGear(s.item) || isRelic(s.item)) && scrapOf(s.item, config) ? [{ item: s.item, count: s.count, bagIndex }] : []));
  if (!gear.length) return null;
  return (
    <div className="scrap-list">
      <div className="chest-bar">
        <span className="wo-title">Scrap from your bag</span>
        {gear.length > 1 && <span className="stash-actions">{twice(`all ${gear.map((g) => g.bagIndex)}`, 'Scrap all', () => gear.forEach(({ bagIndex, item }) => sendIntent({ type: 'scrap', bagIndex, item })))}</span>}
      </div>
      {gear.map(({ item, count, bagIndex }) => {
        const key = `${bagIndex}-${item}`;
        return (
          <div key={key} className="stash-row">
            <span className="stash-icon">{MAT_ICON[item]}</span>
            <span className="stash-name">
              {MAT_NAME[item]}
              {count > 1 && ` ×${count}`}
            </span>
            <span className="hint scrap-yield">
              {Object.entries(scrapOf(item, config) ?? {})
                .map(([m, n]) => `+${n * count} ${MAT_NAME[m as Material]}`)
                .join(', ')}
            </span>
            <span className="stash-actions">{twice(key, 'Scrap', () => sendIntent({ type: 'scrap', bagIndex, item }))}</span>
          </div>
        );
      })}
    </div>
  );
}

const AMOUNTS: { amount: Amount; label: string }[] = [
  { amount: 'stack', label: 'Stack' },
  { amount: 'half', label: 'Half' },
  { amount: 'one', label: 'One' },
];

/** What is stored over what is carried. A tap sends some of a stack across, and dragging puts it where you want it. */
function StashPanel() {
  const stash = useGame((s) => s.stash);
  const bag = useGame((s) => localPlayer(s)!.bag);
  const touch = useUi((u) => u.touch);
  const [amount, setAmount] = useState<Amount>('stack');
  const bringing = useGame((s) => config.supplies.filter((x) => holds(x.when, s)).map((x) => x.id).join());
  const supplies = config.supplies.filter((x) => bringing.split(',').includes(x.id));
  // Gear stays with you: only resources go into the stash.
  const carrying = bag.reduce((n, s) => n + (s && isMaterial(s.item) ? s.count : 0), 0);
  const across = (from: StackPlace, stack: BagSlot, some: Amount) => {
    const count = amountOf(stack, some);
    if (typeof from === 'string') sendIntent({ type: 'withdraw', material: from, count });
    else if (isMaterial(stack.item)) sendIntent({ type: 'moveStack', from, to: stack.item, count });
  };
  return (
    <Modal title="Outpost Stash" onClose={close}>
      <p className="flavor">Anything stored here is safe. It never drops when you fall.</p>
      <div className="chest">
        {MATERIALS.map((m) => {
          const stack = stash[m] ? { item: m, count: stash[m] } : null;
          return (
            <div key={m} className="chest-cell">
              <button
                className={`bag-slot ${stack ? 'gear' : 'empty'}`}
                aria-label={`${MAT_NAME[m]} in the stash`}
                {...slotProps(m, stack, { amount, onRightClick: () => stack && across(m, stack, 'half') })}
                onClick={() => stack && across(m, stack, amount)}
              >
                <span className={stack ? 'slot-icon' : 'slot-ghost'}>{MAT_ICON[m]}</span>
                {stack && <span className="slot-count">{stack.count}</span>}
              </button>
              <span className="equip-label">{MAT_NAME[m]}</span>
            </div>
          );
        })}
      </div>
      <div className="chest-bar">
        <span className="wo-title">Your bag</span>
        <span className="amounts" role="group" aria-label="How much to move">
          {AMOUNTS.map((a) => (
            <button key={a.amount} className={a.amount === amount ? 'on' : ''} aria-pressed={a.amount === amount} onClick={() => setAmount(a.amount)}>
              {a.label}
            </button>
          ))}
        </span>
      </div>
      <div className="chest">
        {bag.map((s, i) => (
          <button
            key={i}
            className={`bag-slot ${s ? 'gear' : 'empty'}`}
            aria-label={s ? `${MAT_NAME[s.item]} in the bag` : 'Empty'}
            {...slotProps(i, s, { amount, onRightClick: () => s && across(i, s, 'half') })}
            onClick={() => s && across(i, s, amount)}
          >
            {s && <span className="slot-icon">{MAT_ICON[s.item]}</span>}
            {s && s.count > 1 && <span className="slot-count">{s.count}</span>}
          </button>
        ))}
      </div>
      <button className="primary" disabled={!carrying} onClick={() => sendIntent({ type: 'deposit' })}>
        Deposit all resources ({carrying})
      </button>
      <p className="hint">{touch ? 'Tap a stack to send it across, or drag it to a slot.' : 'Click a stack to send it across, or drag it to a slot. The right button takes half.'}</p>
      <ScrapList />
      {supplies.map((s) => (
        <p key={s.id} className="hint">
          {s.note.replace('{upTo}', String(s.upTo))}
        </p>
      ))}
    </Modal>
  );
}

const { clues } = config.zone.cart;

/** What somebody left behind. */
function CluePanel({ id }: { id: string }) {
  const clue = clues.find((c) => c.id === id);
  if (!clue) return null;
  return (
    <Modal title={clue.name} onClose={close}>
      <p className="clue-text">{clue.text}</p>
    </Modal>
  );
}

/** The dead ranger, and what can be learned from the things beside him. */
function HunterPanel() {
  const { name, text } = config.zone.hunter;
  const learned = config.items.campfireRecipes.filter((r) => r.requires === 'hunterFound');
  return (
    <Modal title={name} onClose={close}>
      <p className="clue-text">{text}</p>
      <div className="wo-title">You take</div>
      <div className="craft-row">
        <span className="loot-icon">{MAT_ICON.huntersBow}</span>
        <div className="craft-info">
          <div className="loot-name">Weathered Bow</div>
          <div className="hint">The string is gone. Somebody who works wood might know what to do with it.</div>
        </div>
      </div>
      <div className="wo-title">You can now make at the campfire</div>
      {learned.map((r) => (
        <div key={r.output} className="craft-row">
          <span className="loot-icon">{MAT_ICON[r.output]}</span>
          <div className="craft-info">
            <div className="loot-name">
              {MAT_NAME[r.output]}
              {r.count > 1 && ` ×${r.count}`}
            </div>
            <div className="hint">
              <Cost cost={r.cost} carried />
            </div>
          </div>
        </div>
      ))}
    </Modal>
  );
}

/** What to press for what somebody does, and where it leads. While their workshop is in ruins, it is that which wants seeing to. */
function useTrade(id: string) {
  const who = config.people.find((p) => p.id === id)!;
  const ready = useGame((s) => canAskOf(who, s, config));
  if (!who.trade || !ready) return null;
  const { at, ask, greeting } = who.trade;
  return { greeting, ask, open: () => setUi({ panel: { kind: at === 'campfire' ? 'campfire' : 'plot', structureId: at } }) };
}

/** Somebody with a trade, asking what you came for. */
function TradePanel({ id }: { id: string }) {
  const who = config.people.find((p) => p.id === id)!;
  const trade = useTrade(id);
  const news = useGame((s) => !!nextTalk(who, s));
  const { escort } = config.zone.crypt;
  // Asked to be taken somewhere, and not back from it yet
  const setting = useGame((s) => id === escort.who && !s.flags.amuletFound && s.quests.some((q) => q.id === escort.quest && q.status === 'active'));
  const out = useGame((s) => (id === escort.who ? escortOf(s, config)?.escort : undefined));
  if (setting || out) {
    const ask = (come: boolean) => () => {
      sendIntent({ type: 'escort', who: id, come });
      close();
    };
    return (
      <Modal title={who.name} onClose={close} low>
        <p className="speech">{out ? escort.waiting : escort.ready}</p>
        <div className="row buttons">
          <button className="primary" onClick={ask(!out?.following)}>
            {out?.following ? 'Wait here' : out ? 'Come along' : 'Set out for the crypt'}
          </button>
          <button onClick={() => sendIntent({ type: 'chat', targetId: id })}>Talk</button>
          <button onClick={close}>Leave</button>
        </div>
      </Modal>
    );
  }
  if (!trade) return null;
  return (
    <Modal title={who.name} onClose={close} low>
      <p className="speech">{trade.greeting}</p>
      <div className="row buttons">
        <button className={news ? '' : 'primary'} onClick={trade.open}>
          {trade.ask}
        </button>
        <button className={news ? 'primary' : ''} onClick={() => sendIntent({ type: 'chat', targetId: id })}>
          {news ? 'Talk (something new)' : 'Talk'}
        </button>
        <button onClick={close}>Leave</button>
      </div>
    </Modal>
  );
}

/** Somebody at the outpost, saying one thing at a time. */
function PersonPanel({ id, talk }: { id: string; talk: string }) {
  const who = config.people.find((p) => p.id === id)!;
  const said = who.talks.find((t) => t.id === talk);
  // As it was on opening: somebody may arrive meanwhile, and the button must not change under a finger.
  // A quest is the end of a conversation, both when it is given and when it is handed in.
  const [more] = useState(() => {
    const s = gameStore.get()!;
    const next = said && nextTalk(who, s);
    return !!next && !said?.starts && !turnsIn(next, s);
  });
  const trade = useTrade(id);
  const [line, setLine] = useState(0);
  const text = said?.text ?? [who.smallTalk[Number(talk)].text];
  const last = line === text.length - 1;
  const goOn = !last ? () => setLine(line + 1) : more ? () => sendIntent({ type: 'chat', targetId: id }) : close;
  // E goes on as well, rather than starting to talk afresh.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'KeyE') return;
      e.stopImmediatePropagation();
      if (!e.repeat) goOn();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  return (
    <Modal title={who.name} onClose={close} low>
      <p className="speech">{text[line]}</p>
      <div className="row buttons">
        <button className={!last || more || said?.close ? 'primary' : ''} onClick={goOn}>
          {!last ? 'Go on' : more ? (said?.reply ?? 'Go on') : (said?.close ?? 'Leave')}
        </button>
        {last && !more && trade && <button onClick={trade.open}>{trade.ask}</button>}
      </div>
    </Modal>
  );
}

/** Clues already found, under the quest they belong to. */
export function FoundClues({ quest }: { quest: string }) {
  const all = useGame((s) => s.cluesFound);
  const found = clues.filter((c) => all.includes(c.id));
  if (quest !== 'charter' || !found.length) return null;
  return (
    <div className="found-clues">
      <div className="wo-title">
        The trail of the cart{' '}
        <span className="dim">
          {found.length} of {clues.length} clues
        </span>
      </div>
      {found.map((c) => (
        <p key={c.id} className="hint">
          <strong>{c.name}.</strong> {c.text}
        </p>
      ))}
    </div>
  );
}

function RumorBoardPanel() {
  const rumors = useGame((s) => s.rumors);
  const quests = useGame((s) => s.quests);
  return (
    <Modal title="Rumor Board" onClose={close} wide>
      <p className="flavor">Whoever passes through leaves word here, and not all of it is right.</p>
      {rumors.length === 0 && <p className="dim">Nobody has pinned anything up. Lose something out there, and somebody will have seen it.</p>}
      <div className="rumor-cards">
        {rumors.map((r) => {
          const quest = quests.find((q) => q.leadId === r.id);
          return (
            <div key={r.id} className="rumor-card death">
              <div className="rumor-text">“{r.text}”</div>
              <div className="rumor-meta">Overheard at the campfire</div>
              {quest && (
                <div className="rumor-quest">
                  <strong>{quest.name}</strong>
                  {quest.status === 'offered' ? (
                    <button className="primary" onClick={() => sendIntent({ type: 'acceptQuest', questId: quest.id })}>
                      Accept quest
                    </button>
                  ) : (
                    <span>In your quest log</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/** Lumber Yard: queue count, recipe, and buttons that only enable when the stash has wood. */
function LumberYardOrders({ queued, max, affordable }: { queued: number; max: number; affordable: number }) {
  const wo = config.buildings.buildings.lumberYard.workOrders[0];
  const stash = useGame((s) => s.stash);
  const perPlank = wo.input.wood ?? 1;
  const full = queued >= max;
  const reason = full ? 'The queue is full.' : affordable < 1 ? `Not enough wood in the stash (needs ${perPlank} per plank).` : null;
  return (
    <>
      <div className="wo-queue">
        Queued <strong>{queued}</strong> / {max}
      </div>
      <div className="row dim">
        {perPlank} wood → 1 plank · {wo.seconds / config.buildings.workOrderSpeed}s each
      </div>
      <div className="row">
        <span className={stash.wood >= perPlank ? '' : 'short'}>{MAT_ICON.wood} Wood in stash: {stash.wood}</span>
        <span>{MAT_ICON.plank} Planks in stash: {stash.plank}</span>
      </div>
      <div className="row buttons">
        <button disabled={affordable < 1} onClick={() => sendIntent({ type: 'workOrder', building: 'lumberYard', output: 'plank', count: 1 })}>
          Queue 1
        </button>
        <button disabled={affordable < 1} onClick={() => sendIntent({ type: 'workOrder', building: 'lumberYard', output: 'plank', count: max })}>
          Queue all ({Math.max(0, affordable)})
        </button>
      </div>
      {reason && <p className="hint">{reason}</p>}
    </>
  );
}

const canPay = (stash: Record<Material, number>, cost: Partial<Record<Material, number>>) =>
  Object.entries(cost).every(([m, n]) => stash[m as Material] >= (n ?? 0));

/** One row per piece of gear or upgrade a building can make: what it does, what it costs, and Make or Collect. */
function GearOrders({ building }: { building: BuildingId }) {
  const bc = config.buildings.buildings[building];
  const bs = useGame((s) => s.buildings[building]);
  const stash = useGame((s) => s.stash);
  const flags = useGame((s) => s.flags);
  const upgrades = useGame((s) => localPlayer(s)!.upgrades);
  // Planks have their own part of the panel.
  const orders = bc.workOrders.filter((w) => !w.autoCollect);
  const known = orders.filter((w) => !w.requires || flags[w.requires]);
  const full = bs.queue.length >= bc.maxQueued;
  const row = (wo: WorkOrderConfig) => {
    const g = wo.output;
    const ready = bs.ready.filter((o) => o === g).length;
    const queued = bs.queue.filter((q) => q.output === g).length;
    // Upgrades are one of a kind.
    const owned = isUpgrade(g) && upgrades.includes(g);
    return (
      <div key={g} className="craft-row">
        <span className="loot-icon">{MAT_ICON[g]}</span>
        <div className="craft-info">
          <div className="loot-name">
            {MAT_NAME[g]}
            {wo.count && ` ×${wo.count}`}
            {queued > 0 && <span className="dim"> · {queued > 1 ? `${queued} ` : ''}in the works</span>}
          </div>
          <div className="hint">{isUpgrade(g) ? upgradeStat(g) : isGear(g) ? gearStat(g) : g === 'arrow' && 'A better use of the wood than making them yourself'}</div>
          <div className="hint">
            <Cost cost={wo.input} /> · {wo.seconds / config.buildings.workOrderSpeed}s
          </div>
        </div>
        {ready > 0 ? (
          <button className="primary glow" onClick={() => sendIntent({ type: 'collect', building, output: g })}>
            Collect{ready > 1 ? ` (${ready})` : ''}
          </button>
        ) : (
          <button
            disabled={full || owned || (isUpgrade(g) && queued > 0) || !canPay(stash, wo.input)}
            onClick={() => sendIntent({ type: 'workOrder', building, output: g, count: 1 })}
          >
            {owned ? 'Owned' : building !== 'forge' ? 'Make' : wo.input.ore ? 'Forge' : 'Stitch'}
          </button>
        )}
      </div>
    );
  };
  return (
    <>
      <div className="wo-title">
        Work orders{' '}
        <span className="dim">
          {bs.queue.length} / {bc.maxQueued} queued
        </span>
      </div>
      {known.map(row)}
      {[...new Set(orders.flatMap((w) => (w.requires && !flags[w.requires] ? [w.requires] : [])))].map((f) => bc.lockedHints?.[f] && (
        <p key={f} className="hint">
          {bc.lockedHints[f]}
        </p>
      ))}
    </>
  );
}

/** What is on the map so far, and what is not. */
function Survey() {
  const map = useGame((s) => s.map);
  const known = PLACES.filter((p) => isExplored(map, p.x, p.z));
  return (
    <div className="survey">
      <div className="bar wo">
        <div className="bar-fill" style={{ width: `${charted(map) * 100}%` }} />
        <div className="bar-text">{Math.floor(charted(map) * 100)}% of the Thornwood drawn</div>
      </div>
      <div className="wo-title">
        Places{' '}
        <span className="dim">
          {known.length} of {PLACES.length}
        </span>
      </div>
      <p>{known.map((p) => p.name.replace(/^the /, '')).join(' · ')}</p>
      {known.length < PLACES.length && <p className="hint">“{PLACES.length - known.length} more that I've only read about. Go and find them.”</p>}
      <button className="primary" onClick={() => setUi({ panel: null, mapOpen: true })}>
        Open the map
      </button>
    </div>
  );
}

function BuildingPanel({ building }: { building: BuildingId }) {
  const bc = config.buildings.buildings[building];
  const bs = useGame((s) => s.buildings[building]);
  const stash = useGame((s) => s.stash);
  const now = useFrameNow(bs.queue.length > 0 || !!bs.construction);
  const wanting = useGame((s) => !hasWorker(bc, s));
  const builder = useGame((s) => livesHere(config.buildings.builder, s));
  const work = bs.construction && buildProgress(bs.construction, now);
  const queued = bs.queue.length;
  const next = bs.queue[0];
  const last = bs.queue[queued - 1];
  const nextOrder = next && bc.workOrders.find((w) => w.output === next.output);
  const dur = ((nextOrder?.seconds ?? 1) * 1000) / config.buildings.workOrderSpeed;
  return (
    <Modal title={bs.built || !bc.ruin ? bc.name : `${bc.name}, in ruins`} onClose={close}>
      {(bs.built || bc.ruin) && <p className="flavor">{bs.built ? bc.description : bc.ruin}</p>}
      {work && (
        <>
          <div className="bar wo">
            <div className="bar-fill" style={{ width: `${work.done * 100}%` }} />
            <div className="bar-text">Finished in {work.left}s</div>
          </div>
          <p className="hint">The work goes on while you are out in the zone.</p>
        </>
      )}
      {wanting && <p className="clue-text">{bc.wantedHint}</p>}
      {!bs.built && !work && !wanting && !builder && <p className="clue-text">{config.buildings.builderHint}</p>}
      {!bs.built && !work && !wanting && builder && (
        <>
          <p>{bc.description}</p>
          <div className="row">
            Cost: <Cost cost={bc.cost} />
          </div>
          <p className="hint">Materials come from the stash, not your bag. {bc.ruin ? 'Repairs take' : 'It takes'} {bc.buildSeconds} seconds.</p>
          <button className="primary" disabled={!canPay(stash, bc.cost)} onClick={() => sendIntent({ type: 'build', building })}>
            {bc.ruin ? 'Repair' : 'Build'} {bc.name}
          </button>
        </>
      )}
      {bs.built && building === 'study' && <Survey />}
      {bs.built && building !== 'study' && (
        <div className="work-order">
          {wanting ? null : building === 'lumberYard' ? (
            <>
              <div className="wo-title">Work order: Saw planks</div>
              <LumberYardOrders
                queued={queued}
                max={bc.maxQueued}
                affordable={Math.min(bc.maxQueued - queued, Math.floor(stash.wood / (bc.workOrders[0].input.wood ?? 1)))}
              />
            </>
          ) : null}
          {!wanting && <GearOrders building={building} />}
          {next && last && (
            <>
              <div className="bar wo">
                <div className="bar-fill" style={{ width: `${Math.max(0, Math.min(1, 1 - (next.endsAt - now) / dur)) * 100}%` }} />
                <div className="bar-text">
                  {MAT_NAME[next.output]} in {Math.max(0, Math.ceil((next.endsAt - now) / 1000))}s
                  {queued > 1 && ` · all done in ${Math.ceil((last.endsAt - now) / 1000)}s`}
                </div>
              </div>
              <p className="hint">Work orders keep running while you are out in the zone.</p>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}

type LootRow = { item: Material; count: number; sourceIds: string[] };

/**
 * Loot window: one corpse, or every nearby corpse after a shift-click / Shift+E.
 * Like items from several corpses merge into one row; taking it pulls from each.
 */
function LootPanel({ sourceIds }: { sourceIds: string[] }) {
  // Joined string so the selector result compares by value.
  const joined = useGame((s) => {
    const out: string[] = [];
    for (const id of sourceIds) {
      const e = s.entities[id];
      if (e?.type !== 'enemy' || e.state !== 'dead' || e.lootOwnerId !== s.playerId) continue;
      for (const l of e.loot) out.push(`${id}|${l.item}|${l.count}`);
    }
    return out.join(';');
  });
  const rows: LootRow[] = [];
  for (const r of joined ? joined.split(';') : []) {
    const [sourceId, item, count] = r.split('|');
    let row = rows.find((x) => x.item === item);
    if (!row) rows.push((row = { item: item as Material, count: 0, sourceIds: [] }));
    row.count += Number(count);
    row.sourceIds.push(sourceId);
  }
  const corpses = new Set(rows.flatMap((r) => r.sourceIds)).size;
  const name = useGame((s) => s.entities[sourceIds[0]]?.name ?? 'Corpse');
  const empty = rows.length === 0;
  useEffect(() => {
    if (empty) close();
  }, [empty]);
  if (empty) return null;
  const take = (r: LootRow) => r.sourceIds.forEach((sourceId) => sendIntent({ type: 'takeLoot', sourceId, item: r.item }));
  return (
    <Modal title={corpses > 1 ? `Loot: ${corpses} corpses` : `Loot: ${name}`} onClose={close}>
      <div className="loot-list">
        {rows.map((r) => (
          <button key={r.item} className="loot-row" onClick={() => take(r)}>
            <span className="loot-icon">{MAT_ICON[r.item]}</span>
            <span className="loot-name">{MAT_NAME[r.item]}</span>
            <span className="loot-count">×{r.count}</span>
          </button>
        ))}
      </div>
      <div className="loot-actions">
        <span className="hint">Click an item to take it. Shift-click a corpse to take everything.</span>
        <button onClick={() => rows.forEach(take)}>Take all</button>
      </div>
    </Modal>
  );
}

function CampfirePanel() {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const recipes = knownRecipes(s.flags, config);
  return (
    <Modal title="Campfire" onClose={close}>
      <p className="flavor">The campfire is warm. This is where you wake if you fall, with nothing in your hands.</p>
      {recipes.map((r) => {
        const short = (Object.entries(r.cost) as [Material, number][]).find(([m, n]) => stockOf(s, p, m) < n)?.[0];
        return (
          <div key={r.output} className="craft-row">
            <span className="loot-icon">{MAT_ICON[r.output]}</span>
            <div className="craft-info">
              <div className="loot-name">
                {MAT_NAME[r.output]}
                {r.count > 1 && ` ×${r.count}`}
              </div>
              <div className="hint">
                {isGear(r.output) && <>{gearStat(r.output)} · </>}
                {isFood(r.output) && <div>{foodStat(r.output)}</div>}
                <Cost cost={r.cost} carried />
              </div>
            </div>
            <span data-tip={short && `Not enough ${MAT_NAME[short].toLowerCase()}\nWhat is in your bag and in the stash both count.`}>
              <button className="primary" disabled={!!short} onClick={() => sendIntent({ type: 'craft', item: r.output })}>
                {r.verb}
              </button>
            </span>
          </div>
        );
      })}
      <p className="hint">Materials come from your bag first, then from the stash.</p>
    </Modal>
  );
}

export function StructurePanels() {
  const panel = useUi((u) => u.panel);
  const plot = useGame((s) => {
    const st = panel ? s.entities[panel.structureId] : undefined;
    return st?.type === 'structure' ? st.plot : undefined;
  });
  if (!panel) return null;
  if (panel.kind === 'loot') return <LootPanel sourceIds={panel.sourceIds ?? [panel.structureId]} />;
  if (panel.kind === 'stash') return <StashPanel />;
  if (panel.kind === 'campfire') return <CampfirePanel />;
  if (panel.kind === 'clue') return <CluePanel id={panel.structureId} />;
  if (panel.kind === 'hunter') return <HunterPanel />;
  if (panel.kind === 'person' && !panel.talk) return <TradePanel id={panel.structureId} />;
  if (panel.kind === 'person') return <PersonPanel key={panel.talk} id={panel.structureId} talk={panel.talk!} />;
  if (panel.kind === 'board') return <RumorBoardPanel />;
  if (panel.kind === 'plot' && plot) return <BuildingPanel building={plot} />;
  return null;
}

// --------------------------------------------------------------------------
// Hex map: three overworld hexes; the forest hex shows explored cells.

const HEX = 120;
const S3 = Math.sqrt(3);
const hexCenter = (q: number, r: number) => ({ x: HEX * 1.5 * q, y: HEX * S3 * (r + q / 2) });
const hexPoints = (cx: number, cy: number, size = HEX) =>
  Array.from({ length: 6 }, (_, i) => {
    const a = (Math.PI / 3) * i;
    return `${(cx + size * Math.cos(a)).toFixed(1)},${(cy + size * Math.sin(a)).toFixed(1)}`;
  }).join(' ');

/** Drawn about the middle. */
const FIND_MARK = {
  ore: <polygon points="0,-3.6 3.4,0.4 2,3 -2,3 -3.4,0.4" />,
  herb: <path d="M0 3.6 C-4 1 -3 -3 0 -3.8 C3 -3 4 1 0 3.6 Z" />,
  wolf: <polygon points="-3.8,-3.6 -1.4,-1.8 1.4,-1.8 3.8,-3.6 3,1 0,4 -3,1" />,
};

export function HexMap() {
  const open = useUi((u) => u.mapOpen);
  const map = useGame((s) => s.map);
  const p = useGame((s) => localPlayer(s)!);
  const found = useGame((s) => s.cluesFound);
  const station = useGame((s) => s.buildings.study.built);
  if (!open) return null;
  const zone = config.zone;
  const f = zone.forest;
  const side = HEX * 1.3;
  const fc = hexCenter(0, 0);
  const toForest = (x: number, z: number) => ({
    x: fc.x + side / 2 - ((x - f.minX) / (f.maxX - f.minX)) * side,
    y: fc.y + side / 2 - ((z - f.minZ) / (f.maxZ - f.minZ)) * side,
  });
  const oc = hexCenter(0, 1);
  const o = zone.outpost;
  const oScale = (HEX * 1.1) / (o.maxX - o.minX);
  const toOutpost = (x: number, z: number) => ({
    x: oc.x - ((x - (o.minX + o.maxX) / 2) * oScale),
    y: oc.y - ((z - (o.minZ + o.maxZ) / 2) * oScale),
  });
  // Under the ground, you are still where its door is.
  const below = world.below(p.pos);
  const at = below ? zone[below].door : p.pos;
  const me = at.z < 0 ? toOutpost(at.x, at.z) : toForest(at.x, at.z);
  const cell = side / map.cols;
  const ridge = map.hexes.find((h) => h.id === 'ridge')!;
  const rc = hexCenter(ridge.q, ridge.r);
  return (
    <Modal title={station ? 'The Reach, by A. Tiller (M)' : 'The Reach: a rough sketch (M)'} onClose={() => setUi({ mapOpen: false })} wide>
      <svg className="hexmap" viewBox="-150 -240 470 570">
        <defs>
          <clipPath id="forest-hex">
            <polygon points={hexPoints(fc.x, fc.y)} />
          </clipPath>
          <pattern id="haze" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="8" height="8" fill="#3a3f45" />
            <line x1="0" y1="0" x2="0" y2="8" stroke="#4a5058" strokeWidth="3" />
          </pattern>
        </defs>
        {/* Ridge hex */}
        <polygon
          points={hexPoints(rc.x, rc.y)}
          className={`hex ${ridge.status}`}
          fill={ridge.status === 'teaser' ? '#55584a' : 'url(#haze)'}
        />
        <text x={rc.x} y={rc.y - 6} className="hex-label">
          {ridge.status === 'teaser' ? 'The Ridge' : '?'}
        </text>
        <text x={rc.x} y={rc.y + 14} className="hex-sub">
          {ridge.status === 'teaser' ? 'Uncharted. A path leads on.' : 'Unknown'}
        </text>
        {/* Outpost hex */}
        <polygon points={hexPoints(oc.x, oc.y)} className="hex revealed" fill="#6d5c42" />
        <polyline
          points={o.corners.map(([x, z]) => toOutpost(x, z)).map((c) => `${c.x},${c.y}`).join(' ')}
          fill="none"
          stroke="#c9a36a"
          strokeWidth={2}
        />
        <text x={oc.x} y={oc.y + HEX * 0.72} className="hex-label small">
          {zone.outpost.name}
        </text>
        {/* Forest hex with fog of war */}
        <polygon points={hexPoints(fc.x, fc.y)} className="hex revealed" fill="#3f5a2e" />
        <g clipPath="url(#forest-hex)">
          {map.explored.map((v, i) => {
            if (v) return null;
            const c = i % map.cols;
            const r = Math.floor(i / map.cols);
            const tl = toForest(f.minX + (c + 1) * map.cellSize, f.minZ + (r + 1) * map.cellSize);
            return <rect key={i} x={tl.x} y={tl.y} width={cell + 0.5} height={cell + 0.5} fill="#8c939a" opacity={0.75} />;
          })}
        </g>
        {station &&
          FINDS.map(({ kind, color, at }) => (
            <g key={kind} fill={color} stroke="#1c1a14" strokeWidth={0.8}>
              {at
                .filter((n) => isExplored(map, n.x, n.z))
                .map((n, i) => {
                  const pt = toForest(n.x, n.z);
                  return <g key={i} transform={`translate(${pt.x} ${pt.y})`}>{FIND_MARK[kind]}</g>;
                })}
            </g>
          ))}
        {station && PLACES.filter((a) => isExplored(map, a.x, a.z))
          .map((a) => {
            const pt = toForest(a.x, a.z);
            return (
              <text key={a.name} x={pt.x} y={pt.y} className="area-label">
                {a.name.replace(/^the /, '')}
              </text>
            );
          })}
        {clues
          .filter((c) => found.includes(c.id))
          .map((c) => {
            const pt = toForest(c.x, c.z);
            return <path key={c.id} d={`M${pt.x - 3.5} ${pt.y + 2.5} l7 7 m0 -7 l-7 7`} stroke="#d8503a" strokeWidth={2} />;
          })}
        <text x={fc.x} y={fc.y - HEX * 0.74} className="hex-label small">
          {zone.name}
        </text>
        {ridge.status === 'teaser' && (
          <line
            x1={toForest(zone.ridge.x, zone.ridge.z).x}
            y1={toForest(zone.ridge.x, zone.ridge.z).y}
            x2={rc.x - 20}
            y2={rc.y + 30}
            stroke="#e8d29a"
            strokeDasharray="6 5"
            strokeWidth={2}
          />
        )}
        <g className="rose" transform="translate(-88 -172)">
          <circle r="34" fill="rgba(0,0,0,0.35)" stroke="#8a7347" />
          <polygon points="0,-27 5,0 -5,0" fill="#e0563f" />
          <polygon points="0,27 5,0 -5,0" fill="#d9cfb4" />
          <polygon points="27,0 0,3.5 0,-3.5" fill="#8d8264" />
          <polygon points="-27,0 0,3.5 0,-3.5" fill="#8d8264" />
          {(
            [
              ['N', 0, -39],
              ['E', 43, 5],
              ['S', 0, 49],
              ['W', -44, 5],
            ] as const
          ).map(([t, x, y]) => (
            <text key={t} x={x} y={y} className="hex-label small">
              {t}
            </text>
          ))}
        </g>
        {/* You */}
        <g transform={`translate(${me.x} ${me.y}) rotate(${(-p.yaw * 180) / Math.PI})`}>
          <polygon points="0,-9 6,7 0,3 -6,7" fill="#ffe27a" stroke="#000" strokeWidth={1} />
        </g>
      </svg>
      {station && (
        <div className="map-key">
          {FINDS.map(({ kind, label, color }) => (
            <span key={kind}>
              <svg viewBox="-5 -5 10 10" fill={color} stroke="#1c1a14" strokeWidth={0.8}>
                {FIND_MARK[kind]}
              </svg>
              {label}
            </span>
          ))}
        </div>
      )}
      <p className="hint">
        North is up. Hazy ground is unexplored. {station ? 'Anna adds what you find as you walk.' : 'You have no hand for drawing: somebody who knew how could put names on this.'}
      </p>
    </Modal>
  );
}

// --------------------------------------------------------------------------

const DEBUG_FIELDS: { key: DebugKey; label: string; step: number }[] = [
  { key: 'energyRegen', label: 'Energy regen / s', step: 1 },
  { key: 'autoAttackMultiplier', label: 'Auto-attack damage ×', step: 0.1 },
  { key: 'enemyDamageMultiplier', label: 'Enemy damage ×', step: 0.1 },
  { key: 'workOrderSpeed', label: 'Work order speed ×', step: 1 },
  { key: 'shieldBlockChance', label: 'Shield block chance', step: 0.05 },
  { key: 'wardBlockChance', label: 'Amulet block chance', step: 0.1 },
  { key: 'wardSeconds', label: 'Amulet seconds', step: 1 },
  { key: 'wardCooldown', label: 'Amulet cooldown (s)', step: 60 },
];

/** Live mouse button state, to diagnose camera and movement input on real hardware. */
function MouseReadout() {
  useFrameNow(true);
  const c = controller;
  const on = (v: boolean, label: string) => <span className={v ? 'ok' : 'dim'}>{label}</span>;
  return (
    <div>
      Mouse: {on(c.lmb, 'L')} {on(c.rmb, 'R')} · {c.lmb && c.rmb ? <span className="ok">running</span> : <span className="dim">idle</span>}
      {c.chord && <span className="dim"> · chord</span>}
    </div>
  );
}

export function DebugPanel() {
  const open = useUi((u) => u.debugOpen);
  const tuning = useGame((s) => s.tuning);
  const stats = useGame((s) => s.stats);
  const startedAt = useGame((s) => s.startedAt);
  const now = useGame((s) => s.now);
  const deaths = useGame((s) => localPlayer(s)!.deaths);
  const ogre = useGame((s) => s.flags.ogreDefeated);
  const total = stats.autoAttackDamage + stats.abilityDamage;
  const share = total ? Math.round((stats.autoAttackDamage / total) * 100) : 0;
  const mins = Math.floor((now - startedAt) / 60000);
  const secs = Math.floor(((now - startedAt) % 60000) / 1000);
  return (
    <div className={`debug-panel ${open ? '' : 'collapsed'}`} onPointerDown={(e) => e.stopPropagation()}>
      <button className="debug-head" onClick={() => setUi({ debugOpen: !open })} aria-expanded={open}>
        <span className="debug-caret">{open ? '▾' : '▸'}</span> Debug <span className="dim">(`)</span>
      </button>
      {open && (
        <>
          {DEBUG_FIELDS.map((f) => (
            <label key={f.key} className="debug-row">
              <span>{f.label}</span>
              <input
                type="number"
                step={f.step}
                min={0}
                value={tuning[f.key]}
                onChange={(e) => sendDebug({ kind: 'set', key: f.key, value: Number(e.target.value) })}
              />
            </label>
          ))}
          <div className="debug-buttons">
            <button onClick={() => sendDebug({ kind: 'giveMaterials' })}>Give materials</button>
            <button onClick={() => sendDebug({ kind: 'killTarget' })}>Kill target</button>
            <button onClick={() => sendDebug({ kind: 'fullHeal' })}>Full heal, reset cooldowns</button>
            <button onClick={() => sendDebug({ kind: 'settle' })}>Bring Joss to the outpost</button>
            <button onClick={() => sendDebug({ kind: 'giveBow' })}>Give bow and arrows</button>
            <button onClick={() => sendDebug({ kind: 'giveAmulet' })}>Give amulet, ready to use</button>
            <button onClick={() => sendDebug({ kind: 'equipSet', set: 'wolfhide' })}>Equip wolfhide + Iron Blade</button>
            <button onClick={() => sendDebug({ kind: 'equipSet', set: 'iron' })}>Equip full iron</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'ogre' })}>Teleport to ogre</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'crypt' })}>Teleport to crypt</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'insideCrypt' })}>Teleport into crypt</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'cart' })}>Teleport to the stolen cart</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'hunter' })}>Teleport to old hunter</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'insideMine' })}>Teleport into mine</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'base' })}>Teleport to base</button>
          </div>
          <div className="debug-stats">
            <MouseReadout />
            <div>
              Session {mins}:{String(secs).padStart(2, '0')} · Ogre {ogre ? 'cleared' : 'alive'}
            </div>
            <div>
              Auto-attack share of damage: {share}% <span className="dim">(target ~40%)</span>
            </div>
            <div>
              Kills {stats.enemiesKilled} · Deaths {deaths} · Bags recovered {stats.bagsRecovered}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

const TOUCH_CONTROLS = [
  ['Drag left', 'Move'],
  ['Drag right', 'Look around'],
  ['Pinch right', 'Zoom'],
  ['Tap ground', 'Go there'],
  ['Tap a thing', 'Go and use it, or loot it'],
  ['Tap an enemy', 'Select it; tap again to close in'],
  ['Abilities', 'Turn you to face the enemy'],
  ['Sprint', 'On or off (drains energy)'],
  ['Hold a finger', 'On gear or an ability, to read about it'],
  ['Tap gear', 'Equip or unequip'],
];

export function HelpPanel() {
  const touch = useUi((u) => u.touch);
  const open = useUi((u) => u.helpOpen);
  if (!open)
    return (
      <button className="help-toggle" onClick={() => setUi({ helpOpen: true })}>
        Controls (H)
      </button>
    );
  return (
    <div className="help-panel" onPointerDown={(e) => e.stopPropagation()}>
      <div className="panel-title">
        Controls
        <button className="help-close" title="Hide (H)" aria-label="Hide controls" onMouseDown={(e) => e.preventDefault()} onClick={() => setUi({ helpOpen: false })}>
          ×
        </button>
      </div>
      <table>
        <tbody>
          {(touch ? TOUCH_CONTROLS : [
            ['W A S D', 'Move and strafe'],
            ['Double-tap W', 'Sprint (drains energy)'],
            ['Z', 'Draw or sheathe your weapon (out of combat)'],
            ['X', 'Walk or run'],
            ['Right-drag', 'Orbit camera and turn'],
            ['Left-drag', 'Orbit camera'],
            ['Wheel', 'Zoom'],
            ['Tab', 'Target enemies in front'],
            ['Click', 'Select target, loot, or interact'],
            ['Shift-click', 'Take all loot from nearby corpses'],
            ['Click gear', 'Equip or unequip (bag / equipment), arrows too'],
            ['1 – 5', 'Abilities (5 kicks: stops gold casts)'],
            ['6', 'Amulet power, once you wear one'],
            ['7', 'Shoot, once you have a bow'],
            ['E / Shift+E', 'Interact with nearest / take all loot'],
            ['Esc', 'Clear target, cancel cast'],
            ['J / M / B', 'Quest log / map / bag and equipment'],
          ]).map(([k, v]) => (
            <tr key={k}>
              <td className="key">{k}</td>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">The outpost is safe ground. The people who come to it will have work for you.</p>
    </div>
  );
}
