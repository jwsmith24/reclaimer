import { useEffect, useState, type ReactNode } from 'react';
import type { WareConfig } from '../../core/config';
import type { BagSlot, DebugKey, ItemId, Material, Quest, ShopId, StackPlace, Wares } from '../../core/types';
import { isFood, isGear, isMaterial, isUpgrade, MATERIALS } from '../../core/types';
import { canAskOf, dueFrom, escortOf, nextTalk, noticesUp, sentFor, stockOf, turnsIn, valueOf } from '../../core/interact';
import { dist } from '../../core/world';
import { charted, FINDS, isExplored, isMapped, PLACES } from '../chart';
import { config, gameStore, localPlayer, sendDebug, sendIntent, setUi, uiStore, useGame, useUi, world } from '../store';
import { controller } from '../controller';
import { CoinIcon } from './icons';
import { amountOf, slotProps, type Amount } from './Slots';
import { foodStat, gearStat, MAT_ICON, MAT_NAME, upgradeStat, useFrameNow } from './Frames';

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

/** What it takes, counting what is in the bag as well as in the chest, and what is charged for it. */
function Cost({ cost, gold }: { cost: Partial<Record<Material, number>>; gold?: number }) {
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  return (
    <span className="cost">
      {Object.entries(cost).map(([m, need]) => {
        const have = stockOf(s, p, m as Material);
        return (
          <span key={m} className={have >= need ? 'ok' : 'short'}>
            {MAT_ICON[m as Material]} {have}/{need} {MAT_NAME[m as Material]}
          </span>
        );
      })}
      {gold !== undefined && (
        <span className={p.gold >= gold ? 'ok' : 'short'}>
          <CoinIcon /> {gold} gold
        </span>
      )}
    </span>
  );
}

// --------------------------------------------------------------------------

/** Gear and grave goods in the bag that somebody would pay for. Each needs a second click, since there is no undo. */
function SellList({ shop }: { shop: ShopId }) {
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
  const goods = bag.flatMap((s, bagIndex) => {
    const value = s && valueOf(s.item, config);
    return value ? [{ item: s.item, count: s.count, bagIndex, value: value * s.count }] : [];
  });
  return (
    <div className="sell-list">
      <div className="chest-bar">
        <span className="wo-title">Sell from your bag</span>
        {goods.length > 1 && <span className="stash-actions">{twice(`all ${goods.map((g) => g.bagIndex)}`, 'Sell all', () => goods.forEach(({ bagIndex, item }) => sendIntent({ type: 'sell', shop, bagIndex, item })))}</span>}
      </div>
      {!goods.length && <p className="hint">Nothing in your bag she would pay for. She takes old gear and whatever the dead were buried in.</p>}
      {goods.map(({ item, count, bagIndex, value }) => {
        const key = `${bagIndex}-${item}`;
        return (
          <div key={key} className="stash-row">
            <span className="stash-icon">{MAT_ICON[item]}</span>
            <span className="stash-name">
              {MAT_NAME[item]}
              {count > 1 && ` ×${count}`}
            </span>
            <span className="hint sell-price">{value} gold</span>
            <span className="stash-actions">{twice(key, 'Sell', () => sendIntent({ type: 'sell', shop, bagIndex, item }))}</span>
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
  // Gear stays with you: only resources go into the chest.
  const carrying = bag.reduce((n, s) => n + (s && isMaterial(s.item) ? s.count : 0), 0);
  const across = (from: StackPlace, stack: BagSlot, some: Amount) => {
    const count = amountOf(stack, some);
    if (typeof from === 'string') sendIntent({ type: 'withdraw', material: from, count });
    else if (isMaterial(stack.item)) sendIntent({ type: 'moveStack', from, to: stack.item, count });
  };
  return (
    <Modal title="Your Chest" onClose={close}>
      <p className="flavor">What is in here stays here if you fall, and counts when you order something in town.</p>
      <div className="chest">
        {MATERIALS.map((m) => {
          const stack = stash[m] ? { item: m, count: stash[m] } : null;
          return (
            <div key={m} className="chest-cell">
              <button
                className={`bag-slot ${stack ? 'gear' : 'empty'}`}
                aria-label={`${MAT_NAME[m]} in the chest`}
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
    </Modal>
  );
}

/** The dead ranger, and what can be taken from them. */
function HunterPanel() {
  const { name, text } = config.zone.hunter;
  return (
    <Modal title={name} onClose={close}>
      <p className="clue-text">{text}</p>
      <div className="wo-title">You take</div>
      <div className="craft-row">
        <span className="loot-icon">{MAT_ICON.huntersBow}</span>
        <div className="craft-info">
          <div className="loot-name">Weathered Bow</div>
          <div className="hint">It can't be used without a string.</div>
        </div>
      </div>
    </Modal>
  );
}

/** What to press for what somebody does, and where it leads. */
function useTrade(id: string) {
  const who = config.people.find((p) => p.id === id)!;
  const ready = useGame((s) => canAskOf(who, s, config));
  if (!who.trade || !ready) return null;
  const { at, ask, greeting } = who.trade;
  return { greeting, ask, open: () => setUi({ panel: { kind: at === 'study' ? 'study' : 'shop', structureId: at } }) };
}

/** Somebody with a trade, asking what you came for. */
function TradePanel({ id }: { id: string }) {
  const who = config.people.find((p) => p.id === id)!;
  const trade = useTrade(id);
  const news = useGame((s) => !!nextTalk(who, s));
  const { escort } = config.zone.crypt;
  // Asked to be taken somewhere, and not back from it yet
  const setting = useGame((s) => id === escort.who && !s.flags.amuletFound && s.told.includes(escort.asked) && s.quests.some((q) => q.id === escort.quest && q.status === 'active'));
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

/** Somebody in town, saying one thing at a time, or paying what they owe. */
function PersonPanel({ id, talk }: { id: string; talk: string }) {
  const who = config.people.find((p) => p.id === id)!;
  const said = who.talks.find((t) => t.id === talk);
  const paid = config.quests.find((q) => talk === `paid-${q.id}`)?.paid;
  // As it was on opening: somebody may arrive meanwhile, and the button must not change under a finger.
  // A quest is the end of a conversation, both when it is given and when it is handed in.
  const [more] = useState(() => {
    const s = gameStore.get()!;
    const next = said && nextTalk(who, s);
    return !!next && !said?.starts && !dueFrom(id, s) && !turnsIn(next, s);
  });
  const trade = useTrade(id);
  const [line, setLine] = useState(0);
  const text = said?.text ?? paid ?? [who.smallTalk[Number(talk)].text];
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

const KIND: Partial<Record<Quest['kind'], string>> = { contract: 'Contract', bounty: 'Bounty', gather: 'Wanted' };

/** Work there is, with who wants it done and what it pays, and word of whatever you have lost. */
function BoardPanel() {
  const rumors = useGame((s) => s.rumors);
  const quests = useGame((s) => s.quests);
  // As one string, so that it only changes when a notice goes up or comes down
  const up = useGame((s) => noticesUp(s, config).map((q) => q.id).join());
  const notices = quests.filter((q) => up.split(',').includes(q.id));
  const waiting = useGame((s) => sentFor(s, config)?.name);
  const accept = (questId: string) => (
    <button className="primary" onClick={() => sendIntent({ type: 'acceptQuest', questId })}>
      Take it
    </button>
  );
  return (
    <Modal title="Notice Board" onClose={close} wide>
      {!notices.length && !rumors.length && <p className="dim">{waiting ? `See ${waiting} first, about the work you came for. The rest will keep.` : 'Nothing but old nails. There will be more work in a while.'}</p>}
      <div className="notice-cards">
        {rumors.map((r) => {
          const quest = quests.find((q) => q.leadId === r.id);
          return (
            <div key={r.id} className="notice-card lost">
              <div className="notice-kind">Found</div>
              <div className="notice-text">{r.text}</div>
              {quest && <div className="notice-foot">{quest.status === 'offered' ? accept(quest.id) : <span>In your quest log</span>}</div>}
            </div>
          );
        })}
        {notices.map((q) => (
          <div key={q.id} className="notice-card">
            <div className="notice-kind">{KIND[q.kind]}</div>
            <div className="notice-name">{q.name}</div>
            <div className="notice-text">{q.lead}</div>
            <dl className="notice-terms">
              <dt>See</dt>
              <dd>{config.people.find((w) => w.id === q.from)!.name}</dd>
              <dt>Pays</dt>
              <dd>
                <CoinIcon /> {q.reward?.gold} gold
              </dd>
            </dl>
            <div className="notice-foot">{accept(q.id)}</div>
          </div>
        ))}
      </div>
    </Modal>
  );
}

const statOf = (g: Wares) => (isUpgrade(g) ? upgradeStat(g) : isGear(g) ? gearStat(g) : isFood(g) ? foodStat(g) : null);

/** What somebody makes out of what you bring, what they sell, and what they buy. */
function ShopPanel({ id }: { id: ShopId }) {
  const { name, makes, sells, buys } = config.shops[id];
  const s = useGame((x) => x);
  const p = localPlayer(s)!;
  const row = (item: Wares, count: number, cost: ReactNode, does: string, short: boolean, act: () => void) => {
    // Upgrades are one of a kind.
    const owned = isUpgrade(item) && p.upgrades.includes(item);
    return (
      <div key={item} className="craft-row">
        <span className="loot-icon">{MAT_ICON[item]}</span>
        <div className="craft-info">
          <div className="loot-name">
            {MAT_NAME[item]}
            {count > 1 && ` ×${count}`}
          </div>
          {statOf(item) && <div className="hint">{statOf(item)}</div>}
          <div className="hint">{cost}</div>
        </div>
        <button disabled={short || owned} aria-label={`${does} ${MAT_NAME[item]}`} onClick={act}>
          {owned ? 'Owned' : does}
        </button>
      </div>
    );
  };
  const canMake = (w: WareConfig) => p.gold >= w.fee && Object.entries(w.input).every(([m, n]) => stockOf(s, p, m as Material) >= n);
  return (
    <Modal title={name} onClose={close}>
      <p className="purse">
        <CoinIcon /> You have {p.gold} gold
      </p>
      {sells.length > 0 && <div className="wo-title">For sale</div>}
      {sells.map((w) => row(w.item as Wares, w.count, <Cost cost={{}} gold={w.price} />, 'Buy', p.gold < w.price, () => sendIntent({ type: 'buy', shop: id, item: w.item as ItemId })))}
      {makes.length > 0 && <div className="wo-title">Made to order</div>}
      {makes.map((w) => row(w.output, w.count ?? 1, <Cost cost={w.input} gold={w.fee} />, 'Order', !canMake(w), () => sendIntent({ type: 'order', shop: id, output: w.output })))}
      {makes.length > 0 && <p className="hint">You bring the materials. What is in your chest counts too.</p>}
      {buys && <SellList shop={id} />}
    </Modal>
  );
}

/** What is on the map on Anna's table so far, and what is not. */
function StudyPanel() {
  const map = useGame((s) => s.map);
  const shares = useGame(isMapped);
  const known = PLACES.filter((p) => isExplored(map, p.x, p.z));
  return (
    <Modal title="Anna's Table" onClose={close}>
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
        {!shares && <p className="hint">It is her map. Yours has no names on it yet.</p>}
        <button className="primary" onClick={() => setUi({ panel: null, mapOpen: true })}>
          Open your map
        </button>
      </div>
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
  return (
    <Modal title="Campfire" onClose={close}>
      <p className="flavor">This is where you wake if you fall, with nothing in your hands but your money.</p>
      {config.items.campfireRecipes.map((r) => {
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
                <Cost cost={r.cost} />
              </div>
            </div>
            <span data-tip={short && `Not enough ${MAT_NAME[short].toLowerCase()}\nWhat is in your bag and in your chest both count.`}>
              <button className="primary" disabled={!!short} onClick={() => sendIntent({ type: 'craft', item: r.output })}>
                {r.verb}
              </button>
            </span>
          </div>
        );
      })}
      <p className="hint">Materials come from your bag first, then from your chest.</p>
    </Modal>
  );
}

export function StructurePanels() {
  const panel = useUi((u) => u.panel);
  if (!panel) return null;
  if (panel.kind === 'loot') return <LootPanel sourceIds={panel.sourceIds ?? [panel.structureId]} />;
  if (panel.kind === 'stash') return <StashPanel />;
  if (panel.kind === 'campfire') return <CampfirePanel />;
  if (panel.kind === 'hunter') return <HunterPanel />;
  if (panel.kind === 'person' && !panel.talk) return <TradePanel id={panel.structureId} />;
  if (panel.kind === 'person') return <PersonPanel key={panel.talk} id={panel.structureId} talk={panel.talk!} />;
  if (panel.kind === 'board') return <BoardPanel />;
  if (panel.kind === 'study') return <StudyPanel />;
  if (panel.kind === 'shop') return <ShopPanel key={panel.structureId} id={panel.structureId as ShopId} />;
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
  const mapped = useGame(isMapped);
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
  const o = zone.town;
  const oScale = (HEX * 1.3) / (o.maxX - o.minX);
  const toTown = (x: number, z: number) => ({
    x: oc.x - ((x - (o.minX + o.maxX) / 2) * oScale),
    y: oc.y - ((z - (o.minZ + o.maxZ) / 2) * oScale),
  });
  // Under the ground, you are still where its door is.
  const below = world.below(p.pos);
  const at = below ? zone[below].door : p.pos;
  const me = at.z < 0 ? toTown(at.x, at.z) : toForest(at.x, at.z);
  const cell = side / map.cols;
  const ridge = map.hexes.find((h) => h.id === 'ridge')!;
  const rc = hexCenter(ridge.q, ridge.r);
  return (
    <Modal title={mapped ? 'The Reach, by A. Tiller (M)' : 'The Reach: a rough sketch (M)'} onClose={() => setUi({ mapOpen: false })} wide>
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
        {/* The town: its road, the stream, and the roofs */}
        <polygon points={hexPoints(oc.x, oc.y)} className="hex revealed" fill="#6d5c42" />
        <clipPath id="town-hex">
          <polygon points={hexPoints(oc.x, oc.y)} />
        </clipPath>
        <g clipPath="url(#town-hex)" fill="none">
          <polyline points={world.streams[1].points.map((c) => toTown(c.x, c.z)).map((c) => `${c.x},${c.y}`).join(' ')} stroke="#5d7580" strokeWidth={5} />
          <path d={`M${toTown(90, 0).x} ${toTown(0, zone.road.z).y} H${toTown(-90, 0).x} M${toTown(0, 0).x} ${toTown(0, zone.road.z).y} V${toTown(0, 0).y - 40}`} stroke="#a58c62" strokeWidth={4} />
          {[...o.houses, ...zone.structures.filter((x) => x.structure === 'shop')].map((b) => {
            const at = toTown(b.x, b.z);
            return <rect key={`${b.x} ${b.z}`} x={at.x - 5} y={at.y - 5} width={10} height={10} fill={'id' in b ? '#c9a36a' : '#3d3123'} stroke="#1c1a14" />;
          })}
        </g>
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
        {mapped &&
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
        {mapped && PLACES.filter((a) => isExplored(map, a.x, a.z))
          .map((a) => {
            const pt = toForest(a.x, a.z);
            return (
              <text key={a.name} x={pt.x} y={pt.y} className="area-label">
                {a.name.replace(/^the /, '')}
              </text>
            );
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
      {mapped && (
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
        North is up. Hazy ground is unexplored. {mapped ? 'Anna adds what you find as you walk.' : 'You have no hand for drawing: somebody who knew how could put names on this.'}
      </p>
    </Modal>
  );
}

// --------------------------------------------------------------------------

const DEBUG_FIELDS: { key: DebugKey; label: string; step: number }[] = [
  { key: 'energyRegen', label: 'Energy regen / s', step: 1 },
  { key: 'autoAttackMultiplier', label: 'Auto-attack damage ×', step: 0.1 },
  { key: 'enemyDamageMultiplier', label: 'Enemy damage ×', step: 0.1 },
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
            <button onClick={() => sendDebug({ kind: 'giveGold' })}>Give 100 gold</button>
            <button onClick={() => sendDebug({ kind: 'giveBow' })}>Give bow and arrows</button>
            <button onClick={() => sendDebug({ kind: 'giveAmulet' })}>Give amulet, ready to use</button>
            <button onClick={() => sendDebug({ kind: 'equipSet', set: 'wolfhide' })}>Equip wolfhide + Iron Blade</button>
            <button onClick={() => sendDebug({ kind: 'equipSet', set: 'iron' })}>Equip full iron</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'ogre' })}>Teleport to ogre</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'crypt' })}>Teleport to crypt</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'insideCrypt' })}>Teleport into crypt</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'clearing' })}>Teleport to goblin clearing</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'raiders' })}>Teleport to raiders</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'hunter' })}>Teleport to old hunter</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'insideMine' })}>Teleport into mine</button>
            <button onClick={() => sendDebug({ kind: 'teleport', to: 'base' })}>Teleport to town</button>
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
      <p className="hint">Harrow's Watch is safe ground. There is work on the notice board.</p>
    </div>
  );
}
