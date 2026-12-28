# Reclaimer: first playable slice

Working title. You are a reclaimer: somebody hired to go out into the wilds and deal with whatever has moved in. A browser prototype that tests one loop: take a contract, go out, fight and gather under danger, come back, get paid, and spend it on better gear for a harder one. One quiet town, one forest full of wolves and goblins, a crypt, a mine, and the ogre in front of it.

## Run it

```bash
npm install && npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173). It plays with a mouse and keyboard or on a phone.

## How to play

You arrive in Harrow's Watch on the timber wagon, with a worn blade, five gold, and a contract from the mining company: clear out the old mine, so that miners can work it. J. Pell at the company's office won't send you there in a shirt: get five pelts from the wolves in the meadow north of town, and have Joss at the forge make them into a jerkin. With that on, Pell gives you the contract. The ogre in front of the mine is still more than you can manage, so take smaller work from the notice board, put the money into gear, and go back for it. The town is safe. North of it is Thornwood, which isn't. The road and the hills beyond the forest are lost in mist, and that is as far as you can go.

A short scene-setting card greets you once the world loads; sign the contract with your name (or leave it blank to stay the Reclaimer) and press Enter to begin. If you have played before in this browser, it offers to continue instead. The ride can be skipped with a button.

| Input | Action |
| --- | --- |
| W A S D | Move and strafe (arrow keys also turn) |
| Double-tap W | Sprint while held, even when set to walk; drains energy |
| Z | Draw or sheathe your weapon, out of combat |
| X | Switch between walking and running |
| Right mouse drag | Orbit the camera and turn your character |
| Left mouse drag | Orbit the camera only |
| Mouse wheel | Zoom |
| Tab | Cycle enemies in front of you |
| Left click | Select a target, loot nearby corpses, or interact with a node, bag, or building |
| Drag in the bag | Move a stack, swap two, or put one on more of the same. The right button takes half. Onto the equipment puts gear on |
| Shift-click / Shift+E | Take everything from your corpses within 10 m, no window |
| 1–5 | Strike, Hamstring, Heavy Swing, Bandage, Kick (interrupt) |
| 6 | Isaude's Mercy: block every blow for 6 seconds, once every 30 minutes (while wearing the Morvane Amulet) |
| 7 | Shoot an arrow, up to 22 m (once you have a bow and arrows) |
| E | Interact with the nearest thing |
| Esc | Clear target, cancel cast, close panels |
| M | Hex map |
| B | Bag and equipment |
| Click gear | Equip a weapon from your bag, or unequip into the bag |
| H | Controls card |
| ` (backtick) | Expand or collapse the debug panel (under your character frame), with `?debug` in the address |

On a phone or tablet the controls switch to touch, upright or sideways:

| Touch | Action |
| --- | --- |
| Drag on the left half | Move, with a thumbstick wherever your thumb lands |
| Drag on the right half | Orbit the camera; pinch there to zoom |
| Tap the ground | Go there, around whatever is in the way |
| Tap a node, body or building | Go to it and use it |
| Tap an enemy | Select it; tap it again to close in |
| Ability buttons | Turn to face the enemy and use the ability |
| Hold a finger on gear or an ability | Read about it |

A compass along the top of the screen shows which way you are looking. North is straight out of town, and the map (M) is drawn north up.

### Work

The notice board has all the work there is. Each notice says what is wanted, who to see about it, and what it pays. Take one, do it, and go to that person to be paid.

- **The mine** is what you came for. Kill the ogre, burn the three spider nests in the near galleries, and tell Pell.
- **Anna's escort** goes to the Morvane crypt, in the north-western woods. Talk to her to set out. She keeps up with you, stays out of fights as well as she can, and says what she makes of the place as you go. The dead and the goblins will go for her too. She can be knocked down but not killed: help her up once it is quiet. The button on her frame, under yours, has her wait where she is. Leave her far behind and she walks home, where you can ask her again. Four goblins hold the ground in front of the crypt, one of them a brute: kick its Skullsplitter, or step out of the gold. The tomb at the far end is sealed with lead. Have her cut through it, which takes 24 seconds and wakes more of the dead: keep them off her, then push the lid yourself. When she is safely back she writes names on your map, and marks ore, herbs and wolves wherever you have been.
- **Bounties** are Corporal Wick's: wolves, goblins, and the goblin camp in the clearing by the pond. Burn its totem and no more of them come. Wolves and goblins are wanted again after a while.
- **Notices for materials** (timber, ore, pelts, silverleaf, silk) are the only way to sell those. Each is for a set amount, comes down when it has been met, and goes up again after 10 to 15 minutes.
- **The weathered bow** is not on the board. A dead ranger has it across their knees, in the woods north-east of town. Take it to Edda. It wants silk for a string, and the spiders live in the mine, past the ogre.

If you die, word of your pack goes up on the board as well.

### Town

- **Edda Rusk** at the sawmill makes arrows and the Hunter's Bow.
- **Joss Hadley** at the forge works hide, which is cheap, and iron, which isn't. He also sells worn blades.
- **Bess** at the general store sells food, herbs and arrows. She buys old gear, and what the crypt's dead were buried with.
- **Anna Tiller** has a map on her table that fills in as you explore.

To have something made, bring the materials and pay the fee. What is in your chest by the fire counts as well as what is in your bag, and it is ready at once. Prices are in `src/config/shops.json`.

An exclamation mark over somebody's head means they have work for you, a speech bubble that they have something new to say, and a check mark that you have something to hand in to them: the button then says Turn in, and that comes before anything else. Pell has one when you arrive, and until you have seen him there is no other work. After that, only Anna needs talking to before you start, if you take her contract.

The current step of each tracked quest shows under your health, and the quest log (J) has every step so far. There is room for four at a time, or two on a phone: the ones you took on last, unless you pick others in the log. Untick Track there to keep a quest off the screen. Quests live in `src/config/quests.json`.

Tips:

- Abilities need your target within melee range and roughly in front of you (a 120° cone). With nothing selected, an ability picks the nearest enemy in range. Auto-attack runs whenever you are in range and facing your target.
- Moving cancels Shoot, Bandage, and gathering, but not Heavy Swing. Taking damage breaks gathering and Bandage.
- Bandage costs one herb from your bag. At your chest, click a stack to send it across, whole, by half or one at a time, or drag it to where you want it. Depositing never takes your gear. What you are wearing can't be sold: take it off first.
- Wolves and goblins can drop herbs, wolf pelts, and wolf meat. Goblin archers can also drop their bow and some arrows, which is the cheap way into archery. The crypt's dead drop grave goods, which are only good for selling. A gold sparkle marks a corpse with loot: click it (or press E) to open one loot window over every corpse of yours nearby, then take single items or Take all. Shift-click (or Shift+E) skips the window and takes everything. Unlooted items vanish when the creature respawns.
- When something is in reach, a badge beside your character names what E does: Chop, Mine, Harvest, Loot, and so on.
- Ore sits in clusters: the eastern rocks, the stony rise, and the creek ford, with two rich veins by the mine in the old ore camp.
- Young pines (tier 1) can be chopped from the start. The big old pines of the forest are tier 2: they need an Iron Axe, in your hand or your bag, and give more wood.
- Armor from every slot adds up: a Wolfhide Jerkin (15% less damage taken) and Helmet (5%), or Iron Armor (25%), Helmet (10%) and Shield (10%). The Wolfhide Satchel gives 3 more bag slots, kept for good even if you die.
- The Iron Axe fells old pines and hits for 12. The Iron Blade hits for 14.
- You start with a Worn Blade (10 damage). Bare hands hit for 4. New gear lands in your bag: click it to equip, and what it replaces goes back in the bag.
- If you die, your bag and your equipped gear drop where you fell, and you wake by the fire empty-handed. Your gold stays with you. The pack never expires, and picking it up puts your weapon back in your hand.
- If you can't get back to your pack, Joss sells a Worn Blade for 5 gold.
- The campfire roasts wolf meat into a meal: click it in your bag, outside a fight, for more health and faster energy for 15 minutes. Between fights you recover slowly, and half as fast again on a full stomach (`restingEnergyRegenPerSecond` and `healthRegenPercentPerSecond` in `player.json`, `restMultiplier` in `items.json`). Eating again starts the time over, except within a minute of the last meal, when it would be wasted. Dying ends it. It uses what is in your bag first, then what is in your chest.
- Shoot takes 1.2 seconds, and moving spoils it. New arrows go in your quiver, which holds 30, then in your bag. They are used up, though each one that hits has a 20% chance to be found whole on the body. With a bow on your back, your blade hangs at your hip. The bow has a slot of its own, so your blade stays ready: the first blow in reach puts the bow away.
- Goblin archers keep their distance and shoot at where you are standing. Move while the arrow is in the air and it misses. Up close, Kick stops them drawing.
- Mine spiders hang from the roof until you walk under them. Each usually leaves one or two silk.
- An enemy that gives up the chase can't be hurt until it is back at its post. Then it can be fought again, at full health.
- The Mine Ogre winds up Crushing Blow every 12 seconds. Watch its cast bar and the red area in front of it, then step out or around. Kick can't stop it.
- Earthshatter is the ogre's bigger attack. It hits everything within 9 meters, on every side. When the ogre glows gold and a gold circle fills the ground around it, Kick (5) it, which also leaves it reeling, or run out of the circle before it is full. Kick has an 8 second cooldown and ignores the global one.

## Saving

Progress is kept in the browser by itself: a moment after anything worth keeping, every five seconds, and when you leave the page. There is one save per browser, and only the last tab opened writes to it.

You come back where you left off, or at the way in if you were underground. Cooldowns, and the time until a notice goes up again, run on while you are away, but a meal waits for you. Enemies are back at their posts, though anything dead or gathered stays that way until its usual time.

To play on somewhere else, copy a save code from the menu in the corner and load it on the opening screen there. It is a copy, not a link: each device goes its own way from then on.

- `src/core/save.ts` says what a save holds and checks one before it is used. It keeps what the player did, never stats or prices, so tuning reaches old saves. When its shape changes, raise `SAVE_VERSION` and add a step to `UPGRADE`. Saves from before version 3, when the player ran an outpost, can't be carried over: the game says so and starts afresh.
- `src/core/saveCode.ts` turns a save into text and back: JSON, compressed, with a checksum. Anyone can read or edit one.
- `src/client/save.ts` decides when to save, and where.

## Sound

The menu in the top right corner has volumes for music and effects, kept for your next visit. Nothing plays until you sign the contract, because browsers don't allow it before a click or a key press.

- `src/client/audio/music.ts` picks the music: a piece for each of the town, the forest, the crypt and the mine, one each for fights in the open, in the crypt and in the mine that last more than a few seconds, and one for the ogre. Rain falls outdoors, and the campfire crackles.
- `src/client/audio/effects.ts` says which sound goes with what.
- `art/hand_drum.py` makes the few taps on a hand drum for taking on a quest, from recordings. `art/fanfares.py` holds the other short pieces of our own: a horn call for turning one in, trumpets for a piece of iron gear, war drums when goblins come at you out of their camp, and full brass when the ogre falls.
- `art/sounds.py` cuts, levels and packs the recordings. All the short effects are in one file, `effects.mp3`.

## Tuning

Every number lives in JSON under `src/config/`, so tuning never needs a code change:

| File | Holds |
| --- | --- |
| `abilities.json` | Costs, cast times, damage multipliers, GCD, the amulet (`mercy`: `wardSeconds`, `wardBlockChance`, `cooldown`) |
| `player.json` | Health, energy, regen, speed, sprint, bag size, weapon and auto-attack damage |
| `items.json` | Gear (weapon damage or armor, and what it sells for), unarmed damage, campfire recipes, meals (health, energy, how long) |
| `enemies.json` | Health, damage, speed, aggro, leash, flee chance, loot, ogre special attacks |
| `nodes.json` | Gather times, yields, respawn times, action prompt verbs |
| `shops.json` | What each shop makes and sells, the materials, and the fees and prices |
| `zone-forest.json` | Intro text; the town, nodes, packs, goblin camps, and area positions; decor and fog settings |
| `crypt.json` | The Morvane crypt: taking Anna there, goblins, rooms, zombies, tomb, and where it all stands |
| `road.json` | The road through town, and the ride in on it |
| `mine.json` | The old mine: rooms, fungus, cocoons, ore, and spiders |
| `jobs.json` | Things to burn: the nests in the mine and the goblins' totem |
| `people.json` | The people of Harrow's Watch: where they stand and work, everything they say and in what order. `trade` is what they do for you, and what they say when you come up to them |
| `rumors.json` | What the board says of a pack you dropped |
| `quests.json` | Every quest: its notice, who it is from, its steps, what it pays, and how soon it is wanted again |

The debug panel is hidden unless the address ends in `?debug`, on the live site and when you run it yourself. Backtick opens it. It edits energy regen, auto-attack damage, and enemy damage live. It can also give materials and gold, kill your target, fully heal you, equip a full gear set (wolfhide with the Iron Blade, or full iron), give you the bow with arrows, and teleport you to the ogre, the crypt, the goblin camps, the old hunter, the mine, or back to town. It shows the session timer and auto-attack's share of your damage (the spec targets about 40%). Equipping a set replaces what you're wearing and leaves your bag alone. Teleporting sends anything chasing you home, and puts you just outside the ogre's notice.

## Architecture

```
src/
  core/      Game core. Plain TypeScript, no Three.js or DOM.
    game.ts      State, intent validation, 10 Hz tick, combat, AI, gathering, shops, quests
    world.ts     Terrain height, colliders, decor layout (shared with the client)
    channel.ts   The single message boundary: intents in, state and events out
    types.ts     Entities, intents, events, and channel messages
  config/    Tuning JSON
  client/    React app: react-three-fiber scene and HTML HUD in one tree
    controller.ts  Input, local movement prediction, orbit camera
    touch.ts       Fingers: thumbstick, camera, pinch and taps
    store.ts       Latest snapshot, event bus, UI state
    scene/         Terrain, forest, town, entities
    hud/           Frames, action bar, bag, nameplates, panels, map, debug
```

- The core owns all state. The renderer and HUD only read snapshots and send intents.
- Everything, the player included, is an entity with an id, so a second player is another entity.
- The client predicts its own movement and streams positions. The core validates speed and collision and sends a correction when it disagrees.
- `channel.ts` is shaped like the WebSocket protocol a server would speak. Porting the core to Go means replacing `createLocalChannel` with a socket; the renderer, HUD, and message shapes stay the same.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm test` | Run the core tests (Vitest) |
| `npm run test:e2e` | Play the game in a browser (Playwright), as described below |
| `npm run look` | Take pictures of places in the game |
| `npm run moves -- run` | Lay a movement out frame by frame |
| `npm run typecheck` | Type-check everything |
| `npm run build` | Type-check and build to `dist/` |

## Browser tests

The tests in `e2e/` run twice: on a desktop with mouse and keys, and on a phone-sized screen with touch. Anything a player can see or press should be checked both ways. Write each test once with the helpers in `e2e/play.ts`, where `play.press()` is a click or a tap. The phone is Chromium at an iPhone's size, so what only Safari does still needs a real one. They take a few minutes without a graphics card, since only `scene.e2e.ts` draws the 3D view: it checks that something is there, not that it looks right.

Once per machine, run `npx playwright install chromium`.

## Checking art by eye

Two tools play the real game and save pictures in `shots/`, which Git ignores:

- `npm run look` pictures every place in its list, or only those named: `npm run look -- crypt hero --gear iron`. Use `--at x,z,facing` for anywhere else, `--phone` for a phone's screen, and `--hud` to keep the HUD.
- `npm run moves -- heavySwing` puts one movement on a sheet, with the time of each frame. It steps the game's clock, so the timing is exact however slow the computer is. Choose the side with `--from side|front|back`, and the detail with `--every` (ms) and `--frames`.

When you add a place or an animation, add it to the list at the top of `tools/look.ts` or `tools/moves.ts`.

## World art

Everything is our own, built in Blender by eight scripts: `art/forest.py` (trees, rocks, undergrowth, silverleaf), `art/outpost.py` (the town, the goblins' camps, and the old ore camp), `art/creatures.py` (the wolves, the ogre, the spiders and the mules), `art/undead.py` (the goblins and the crypt's dead), `art/crypt.py` (the crypt inside and out, and what its visitors left), `art/mine.py` (the mine, the old hunter and his arrows), `art/hero.py` (the hero, with every outfit and weapon) and `art/folk.py` (the people of the town, on the hero's bones). They share `art/kit.py` and `art/body.py`. A color can say what it is the color of, as in `of("leather", ...)`: skin, cloth, leather, metal, hair, gloss, wood, bark, stone, bone or lit (a lamp behind a pane). `src/client/scene/surfaces.ts` gives each of those its shine and grain, one way for bodies and a cheaper way for what stays put. Wood runs the long way of whatever plank or trunk it is part of. A color that doesn't say is drawn plain. To change something, edit the script and rerun it from the repo root. You don't need Blender installed, only [uv](https://docs.astral.sh/uv/):

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/forest.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/outpost.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/creatures.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/crypt.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mine.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/hero.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/folk.py
```

Then compress what they wrote, which roughly halves the download, and give every body a version with about a quarter of the triangles for when it is some way off (`art/lighten.mjs`):

```bash
npm run pack-models
```

What the ground is made of comes from CC0 textures, softened and evened out to go with the rest. This fetches them into a folder of your choice and writes `turf`, `mud` and `stone.webp`:

```bash
uv run --python 3.13 --with numpy --with pillow art/ground.py <folder>
```

The others write to `public/models/forest`, `outpost`, `crypt`, `mine` and `creatures`. The seeds are fixed, so only what you change in the script changes. Old pines have a lighter `_far` version for the distance, and so do the pieces of everything with a skeleton. The hero and creatures have skeletons, mostly posed in code by `src/client/scene/hero.ts` and `creatures.ts`. `src/client/scene/Town.tsx` places the town and the camps; `Terrain.tsx` colors the ground and says where it is turf, mud or stone; `Forest.tsx` places the rest and holds the wind, mist distance and drizzle; the light is in `Scene.tsx`, and the soft glow around fires, lit windows and glowcaps in `Halo.tsx`. `contacts.ts` darkens the ground wherever one of our models or a tree touches it, worked out when the game loads, so a new thing in the world gets its own by being there. `Road.tsx` drives the wagon, `Crypt.tsx` places the crypt, and `Mine.tsx` the mine and the hunter.

The hero's idles, walk, runs, sprint, armed strafe, attacks, block, door-opening and everything with the bow, getting up from a knee, the ogre's blows and roar, how the ogre, goblins and dead fall, and how the crypt's dead rise, stand, walk and attack, are [Mixamo](https://www.mixamo.com) clips, baked onto our skeleton as JSON in `src/client/scene/clips`. To add or replace one, download it as FBX and run the command below. Goblins and the ogre borrow the hero's clips. Mixamo has nothing on four legs, so the wolf's walk, trot and gallop are worked out in `src/client/scene/wolf.ts`, which plants each paw and bends the leg to reach it. The spider's eight legs are worked out the same way in `spider.ts`, and the mules' walk in `Road.tsx`.

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mixamo.py path/to/clip.fbx run
```

Keep the FBX files out of the repo: Mixamo lets a game ship its animations, but not redistribute the originals.

## Not in this slice

Classes, levels, skills, followers, more zones, threat tables, party play, accounts, and multiplayer.

## Deploying

`.github/workflows/pages.yml` runs the tests, builds, and publishes to GitHub Pages on every push to `main` (or by hand from the Actions tab). The site is served at `https://<owner>.github.io/<repo>/`; the workflow passes that sub-path to Vite as `BASE_PATH`. Pages must be set to deploy from GitHub Actions (Settings → Pages → Source).

To try the production build locally under the same sub-path:

```bash
BASE_PATH=/reclaimer/ npm run build && BASE_PATH=/reclaimer/ npx vite preview
```

Then open http://localhost:4173/reclaimer/.

## Credits

All the models are our own (see World art). The ground's textures are by others, who gave them to the public domain (CC0): see [public/models/CREDITS.md](public/models/CREDITS.md). The music and sounds are too, except for the fanfares, which are ours: see [public/audio/CREDITS.md](public/audio/CREDITS.md).
