# Reclaimer: first playable slice

Working title. You are somebody who goes out there and comes back. A browser prototype that tests one loop: decide what you want to make, go out and get what it takes under danger, come back to your fire, make it with your own hands, and use it to go further. Nobody sends you anywhere: there is no town full of people with errands. One cold camp, one forest full of wolves and goblins, a crypt, a mine, and the ogre in front of it.

## Run it

```bash
npm install && npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173). It plays with a mouse and keyboard or on a phone.

## How to play

You walk into what is left of Harrow's Watch with a worn blade and five gold. There is a forge, a workbench, a tent and a chest, and nobody. Chop three lengths of wood from the young pines on the way out, and light the campfire. The forge can be used once it burns, and so can the pot over it. Then go for a walk: the smoke brings Bess and her wagon while you are away. After that it is up to you. The camp is safe. North of it is Thornwood, which isn't. The hills beyond the forest are lost in mist, and that is as far as you can go.

A short scene-setting card greets you once the world loads; give a name (or leave it blank to stay the Reclaimer) and press Enter to begin. If you have played before in this browser, it offers to continue instead.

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

A compass along the top of the screen shows which way you are looking. North is straight out of camp, and the map (M) is drawn north up.

### Out there

What you want to make decides where you go.

- **Wolves** in the meadow north of camp leave pelts and meat. Five pelts are a jerkin.
- **Ore** sits in clusters: the eastern rocks, the stony rise, and the creek ford, with two rich veins by the mine in the old ore camp, and far more down the mine.
- **Goblins** hold a clearing by the pond, a camp in the north-west, and the ground in front of the crypt. Burn the totem in the clearing and no more of them come there.
- **The old hunter** lies in the woods north-east of camp with a weathered bow across their knees. Look it over, and you know how to make one like it at the workbench. It wants silk for the string, and the spiders live in the mine.
- **The mine** is shut until the ogre in front of it is dead. Burn a nest, and the spiders from there stop coming back.
- **The Morvane crypt** is in the north-western woods. Four goblins stand outside, one of them a brute: kick its Skullsplitter, or step out of the gold. The tomb at the far end is sealed with lead. Cutting through takes 24 seconds, and wakes more of the dead while you are at it. A blow or a step stops the work, but what has been cut stays cut until you leave. Then push the lid.

### Camp

- **The campfire** roasts wolf meat, and is where you wake if you fall.
- **The forge** makes blades, an axe, a shield and armor out of iron.
- **The workbench** makes everything out of hide, and arrows and bows.
- **The chest** holds as many materials as you bring. What is in it counts wherever you make something.
- **The map table** shows how much of the Thornwood you have walked. Your own map (M) names places, and marks ore, herbs and wolves, once you have been there.
- **The notice board** has word of your pack if you die. Take that up, and it is in your quest log (J).
- **Bess** sells food, herbs, arrows and worn blades from her wagon. She buys old gear, what the crypt's dead were buried with, and most materials, for less than they are worth to you. Sell finds leaves the materials out. She may have something new to say, and then there is a speech bubble over her head.

Making something takes only the materials, and is done at once. Recipes and prices are in `src/config/shops.json`.

Tips:

- Abilities need your target within melee range and roughly in front of you (a 120° cone). With nothing selected, an ability picks the nearest enemy in range. Auto-attack runs whenever you are in range and facing your target.
- Moving cancels Shoot, Bandage, and gathering, but not Heavy Swing. Taking damage breaks gathering and Bandage.
- Bandage costs one herb from your bag. At the chest, click a stack to send it across, whole, by half or one at a time, or drag it to where you want it. Depositing never takes your gear. What you are wearing can't be sold: take it off first.
- Wolves and goblins can drop herbs, wolf pelts, and wolf meat. Goblin archers can also drop their bow and some arrows, which is the cheap way into archery. The crypt's dead drop grave goods, which are only good for selling. A gold sparkle marks a corpse with loot: click it (or press E) to open one loot window over every corpse of yours nearby, then take single items or Take all. Shift-click (or Shift+E) skips the window and takes everything. Unlooted items vanish when the creature respawns.
- When something is in reach, a badge beside your character names what E does: Chop, Mine, Harvest, Loot, and so on.
- Young pines (tier 1) can be chopped from the start. The big old pines of the forest are tier 2: they need an Iron Axe, in your hand or your bag, and give more wood.
- Armor from every slot adds up: a Wolfhide Jerkin (15% less damage taken) and Helmet (5%), or Iron Armor (25%), Helmet (10%) and Shield (10%). The Wolfhide Satchel gives 3 more bag slots, kept for good even if you die.
- The Iron Axe fells old pines and hits for 12. The Iron Blade hits for 14.
- You start with a Worn Blade (10 damage). Bare hands hit for 4. New gear lands in your bag: click it to equip, and what it replaces goes back in the bag.
- If you die, your bag and your equipped gear drop where you fell, and you wake by the fire empty-handed. Your gold stays with you. The pack never expires, and picking it up puts your weapon back in your hand.
- If you can't get back to your pack, two lumps of ore and a length of wood make a Worn Blade at the forge, or Bess has one for 5 gold.
- The campfire roasts wolf meat into a meal: click it in your bag, outside a fight, for more health and faster energy for 15 minutes. Between fights you recover slowly, and half as fast again on a full stomach (`restingEnergyRegenPerSecond` and `healthRegenPercentPerSecond` in `player.json`, `restMultiplier` in `items.json`). Eating again starts the time over, except within a minute of the last meal, when it would be wasted. Dying ends it. It uses what is in your bag first, then what is in the chest.
- Shoot takes 1.2 seconds, and moving spoils it. New arrows go in your quiver, which holds 30, then in your bag. They are used up, though each one that hits has a 20% chance to be found whole on the body. With a bow on your back, your blade hangs at your hip. The bow has a slot of its own, so your blade stays ready: the first blow in reach puts the bow away.
- Goblin archers keep their distance and shoot at where you are standing. Move while the arrow is in the air and it misses. Up close, Kick stops them drawing.
- Mine spiders hang from the roof until you walk under them. Each usually leaves one or two silk.
- An enemy that gives up the chase can't be hurt until it is back at its post. Then it can be fought again, at full health.
- The Mine Ogre winds up Crushing Blow every 12 seconds. Watch its cast bar and the red area in front of it, then step out or around. Kick can't stop it.
- Earthshatter is the ogre's bigger attack. It hits everything within 9 meters, on every side. When the ogre glows gold and a gold circle fills the ground around it, Kick (5) it, which also leaves it reeling, or run out of the circle before it is full. Kick has an 8 second cooldown and ignores the global one.

## Saving

Progress is kept in the browser by itself: a moment after anything worth keeping, every five seconds, and when you leave the page. There is one save per browser, and only the last tab opened writes to it.

You come back where you left off, or at the way in if you were underground. Cooldowns run on while you are away, but a meal waits for you. Enemies are back at their posts, though anything dead or gathered stays that way until its usual time.

To play on somewhere else, copy a save code from the menu in the corner and load it on the opening screen there. It is a copy, not a link: each device goes its own way from then on.

- `src/core/save.ts` says what a save holds and checks one before it is used. It keeps what the player did, never stats or prices, so tuning reaches old saves. When its shape changes, raise `SAVE_VERSION` and add a step to `UPGRADE`. Saves from before version 6, when Harrow's Watch was a town, can't be carried over: the game says so and starts afresh.
- `src/core/saveCode.ts` turns a save into text and back: JSON, compressed, with a checksum. Anyone can read or edit one.
- `src/client/save.ts` decides when to save, and where.

## Sound

The menu in the top right corner has volumes for music and effects, kept for your next visit. Nothing plays until you begin, because browsers don't allow it before a click or a key press.

- `src/client/audio/music.ts` picks the music: a piece for each of the camp, the forest, the crypt and the mine, one each for fights in the open, in the crypt and in the mine that last more than a few seconds, and one for the ogre. Rain falls outdoors, and the campfire crackles once it is lit.
- `src/client/audio/effects.ts` says which sound goes with what.
- `art/hand_drum.py` makes the few taps on a hand drum for taking on a quest, from recordings. `art/fanfares.py` holds the other short pieces of our own: a horn call for lighting the fire, trumpets for a piece of iron gear, war drums when goblins come at you out of their camp, and full brass when the ogre falls.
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
| `shops.json` | What the forge and the workbench make and out of what, and what Bess sells and buys. `when` keeps a recipe back until it has been learned |
| `zone-forest.json` | Intro text; the camp and its fire, nodes, packs, goblin camps, and area positions; decor and fog settings |
| `crypt.json` | The Morvane crypt: goblins, rooms, zombies, the tomb and its seal, and where it all stands |
| `mine.json` | The old mine: rooms, fungus, cocoons, ore, and spiders |
| `jobs.json` | Things to burn: the nests in the mine and the goblins' totem |
| `people.json` | Who comes to the camp, once what has happened, where they stand, and everything they say and in what order. `trade` is what they do for you |
| `rumors.json` | What the board says of a pack you dropped |

The debug panel is hidden unless the address ends in `?debug`, on the live site and when you run it yourself. Backtick opens it. It edits energy regen, auto-attack damage, and enemy damage live. It can also give materials and gold, kill your target, fully heal you, equip a full gear set (wolfhide with the Iron Blade, or full iron), give you the bow with arrows, and teleport you to the ogre, the crypt, the goblin camps, the old hunter, the mine, or back to camp. It shows the session timer and auto-attack's share of your damage (the spec targets about 40%). Equipping a set replaces what you're wearing and leaves your bag alone. Teleporting sends anything chasing you home, and puts you just outside the ogre's notice.

## Architecture

```
src/
  core/      Game core. Plain TypeScript, no Three.js or DOM.
    game.ts      State, intent validation, 10 Hz tick, combat, AI, gathering, making, trade
    world.ts     Terrain height, colliders, decor layout (shared with the client)
    channel.ts   The single message boundary: intents in, state and events out
    types.ts     Entities, intents, events, and channel messages
  config/    Tuning JSON
  client/    React app: react-three-fiber scene and HTML HUD in one tree
    controller.ts  Input, local movement prediction, orbit camera
    touch.ts       Fingers: thumbstick, camera, pinch and taps
    store.ts       Latest snapshot, event bus, UI state
    scene/         Terrain, forest, camp, entities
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

Everything is our own, built in Blender by eight scripts: `art/forest.py` (trees, rocks, undergrowth, silverleaf, soil), `art/outpost.py` (everything at camp, the goblins' camps, and the old ore camp), `art/creatures.py` (the wolves, the ogre, the spiders and the mules), `art/undead.py` (the goblins and the crypt's dead), `art/crypt.py` (the crypt inside and out, and what its visitors left), `art/mine.py` (the mine, the old hunter and his arrows), `art/hero.py` (the hero, with every outfit and weapon) and `art/folk.py` (people, on the hero's bones). They share `art/kit.py` and `art/body.py`. A color can say what it is the color of, as in `of("leather", ...)`: skin, cloth, leather, metal, hair or gloss. `src/client/scene/surfaces.ts` gives each of those its shine and grain. So far only the hero says so throughout, and everything else is drawn plain. To change something, edit the script and rerun it from the repo root. You don't need Blender installed, only [uv](https://docs.astral.sh/uv/):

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

The scripts, and `public/models`, also hold what stood here when this was a town and nothing uses now: houses, a store, a sawmill, a bridge and nine more people. The game doesn't download them.

They write to `public/models/forest`, `outpost`, `crypt`, `mine` and `creatures`. The seeds are fixed, so only what you change in the script changes. Old pines have a lighter `_far` version for the distance, and so do the pieces of everything with a skeleton. The hero and creatures have skeletons, mostly posed in code by `src/client/scene/hero.ts` and `creatures.ts`. `src/client/scene/Town.tsx` places Harrow's Watch and the other camps; `Forest.tsx` places the rest and holds the wind, mist distance and drizzle; the light is in `Scene.tsx`. `Wagon.tsx` places Bess's wagon, `Crypt.tsx` places the crypt, and `Mine.tsx` the mine and the hunter.

The hero's idles, walk, runs, sprint, armed strafe, attacks, block, door-opening and everything with the bow, getting up from a knee, the ogre's blows and roar, how the ogre, goblins and dead fall, and how the crypt's dead rise, stand, walk and attack, are [Mixamo](https://www.mixamo.com) clips, baked onto our skeleton as JSON in `src/client/scene/clips`. To add or replace one, download it as FBX and run the command below. Goblins and the ogre borrow the hero's clips. Mixamo has nothing on four legs, so the wolf's walk, trot and gallop are worked out in `src/client/scene/wolf.ts`, which plants each paw and bends the leg to reach it. The spider's eight legs are worked out the same way in `spider.ts`.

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

All the models are our own (see World art). The music and sounds are by others, who gave them to the public domain (CC0), except for the fanfares, which are ours: see [public/audio/CREDITS.md](public/audio/CREDITS.md).
