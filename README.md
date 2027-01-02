# Reclaimer: the Heartwood playtest

Working title. An artificer keeps a shop of wondrous things, and a gate that goes nearly anywhere. Somewhere there is an ancient foundry that made such things better than he can, and he wants somebody to find it and learn how it was done. He gives you an axe, a pickaxe and a camp in a jar, and no errands: everything you gather is for getting yourself further. A browser prototype that tests one trip: start with next to nothing, live and work in a camp on the far side of his gate, and get good enough at cutting and digging and making to go down into the dark. There is no town, no money and nobody with a list. There is one shop, one gate, one camp, and one forest full of wolves and goblins.

## Run it

```bash
npm install && npm run dev
```

Then open the URL Vite prints (usually http://localhost:5173). It plays with a mouse and keyboard or on a phone.

## How to play

You are an adventurer who heard that the artificer was hiring. That much goes by in a few lines on black (press anything to go on), and then you are in his shop. He takes your name (leave it blank to stay the Adventurer), tells you about the foundry, gives you a camp in a jar, and opens his gate. An axe and a pickaxe hang on the rack by his fire, and the gate waits until you have taken them.

The first day shows you around: see off the two wolves in the clearing and fell the three pines that are in the way, open the jar, hunt wolves, use each machine, and bring iron back from the spiders to wake the two that went cold. Each step is in the list at the left, with how it is done. Once the Auto-forge is awake the rest is up to you.

1. **A camp in a jar.** Opened in the clearing on the far side of the gate, it is a Cookpot, a Smelter, an Auto-forge, a Stitcher, an Auto-lathe, a Thirsty Flask, a chest, a map table and a tent, and there it stays. The wolves and the pines that were there first never come back (`jar` in `zone-forest.json`), and until the camp is up dying costs nothing but the walk. The Smelter and the Auto-forge went cold on the way, and wake up once they are fed iron from the spider rocks.
2. **A light for the mine.** Make a Lantern Frame at the Auto-forge, and get the artificer's lens back from the goblins. The scouts by the stream, one of whom would rather be fishing, have a scrap of paper that shows where it went. The Auto-forge puts the two together, and that is the Everburning Lantern.
3. **The old mine.** Get past the ogre, and go down. What lies at the far end isn't built yet.

Nothing hands the story out. How far you are goes by what you have (`src/core/story.ts`), so it can be done in any order. Talk to the artificer and he has something to say about wherever you have got to (`mage.says` in `zone-forest.json`). In the code he is still called the mage.

Heartwood is in the pines that bleed amber, far to the north. Handles made of it go on everything of dark iron that has one.

The shop is safe, and so is the clearing your camp is in, on the far side of the gate. North of that is the Thornwood, which isn't. The hills beyond the forest are lost in mist, and that is as far as you can go.

All of the opening can be skipped. If you have played before in this browser, you are offered to continue instead.

| Input | Action |
| --- | --- |
| W A S D | Move and strafe (arrow keys also turn) |
| Double-tap W | Sprint while held, even when set to walk; drains energy |
| Z | Draw or sheathe your weapon, out of combat |
| X | Switch between walking and running |
| Right mouse drag | Orbit the camera and turn your character |
| Left mouse drag | Orbit the camera only |
| Mouse wheel | Zoom |
| Tab | Target the nearest enemy, then the next nearest with each press. Whatever is attacking you from close by counts, wherever you face |
| Left click | Select a target, loot nearby corpses, or interact with a node, bag, or building |
| Drag in the bag | Move a stack, swap two, or put one on more of the same. The right button takes half. Onto the equipment puts gear on |
| Shift-click / Shift+E | Take everything from your corpses within 10 m, no window |
| Q | Swap between your blade and your bow, and the abilities on 1–3 with them |
| 1–3 with the blade | Strike, Hamstring, Heavy Swing (from Blade level 3) |
| 1–3 with the bow | Shoot, Pinning Shot (slows), Focused Shot (from Archery level 3), all up to 22 m |
| 4, 5 | Kick (interrupt), Bandage |
| 6, 7 | Health Potion, Energy Potion, while you have some |
| T | Waystone: go to your camp from anywhere, and use it again there to go back (while wearing it) |
| E | Interact with the nearest thing |
| Esc | Clear target, cancel cast, close panels |
| M | Hex map |
| K | Skills |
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
| Tap the counts under your health | Show or hide what there is to do |

A compass along the top of the screen shows which way you are looking. In the Thornwood north is straight away from the gate, and the map (M) is drawn north up. A blue house on the compass is your camp. A gold ◆ on both marks where the story goes next, and the list at the left says which way and how far that is.

### Out there

What you want to make decides where you go.

- **Wolves** in the meadow north of the clearing leave pelts and meat. Four pelts are a jerkin.
- **Ore** sits in clusters: the eastern rocks, the stony rise, and the creek ford, all in the east, and the spider rocks in the west. There are two rich veins by the mine in the old ore camp, and far more down the mine.
- **Goblins** have three camps. Clear one out and the ground is yours for ten minutes. The scouts, in the clearing by the pond, have a note about where the shiny glass went. The raiders, in the north-west, have a brute and the miners' blasting powder: kick his Skullsplitter, or step out of the gold. The biggest camp is outside the mine.
- **Blasting powder** comes in three sacks, once. The Auto-lathe turns a case for it out of 2 wood, which makes a Powder Charge. Press R to set one down and light it, then get clear: you have 3 seconds. It staggers whatever it catches and hurts you too. It opens the rockfall in the mine, and takes a good piece out of the ogre. The raiders never worked out the case, and throw a lit sack.
- **The spider rocks**, past the western grove, are an old open digging: a rock face with its way in fallen shut, and iron all round. Five spiders roam it. They leave silk, though less often than the tougher ones in the mine.
- **A bow** wants silk for the string, so it is the spiders you are after. Any goblin archer might drop a worse one before then.
- **Skarn** leads the camp at the mine, and has the key to the miners' strongbox. In it are the artificer's lens, a drawing, and a Bottomless Pack, which has room for three more stacks and is not actually bottomless.
- **The mine** is open to anybody, and pitch dark. Without the lantern you can hardly see your own feet, and the spiders can. Burn a nest, and the spiders from there stop coming back. A rockfall shuts a side tunnel with rich ore in it. A chasm cuts the last cavern in two, and a Grappling Hook gets you over it, and back.
- **The goblins' lair** is through a hole at the end of the side gallery. Their shaman keeps his distance and throws hexes. You can walk out of a hex, and kick any of his spells. Behind his altar is a seam of dark iron, which grows back. Two ingots of it and a Silk Rope from the Stitcher make the hook.
- **The ogre** is alone on the far side of the chasm, with the rest of the dark iron. He marches round and round it, and his steps can be heard all through the mine. Behind him are the doors of the foundry, which open once he is dead. The goblins are terrified of him: they scribble out that part of their maps, leave him gifts at the edge, and keep their own door barricaded.
- **The Everburning Lantern** is the lens in a Lantern Frame, put together at the Auto-forge. You never lose it. It floats along beside you: dim outdoors, and bright in the dark. It gives light and nothing else, but the spiders in the mine count on the dark: to anybody without it they hit harder, move faster, notice you from further off and hardly feel a blow (`inTheDark` in `enemies.json`).
- **The foundry** is under the mine, and some of it still runs. Each machine has a round of its own, shows when it is about to hurt, and does as much to whatever follows you.
  - **The line**: a belt that carries you into a press. Walk against it until the press has come down.
  - **The furnaces** blast across the gallery, one after another. The mouth glows first. A skeleton that lies dead in the blast gets up again, once, unless you have looted it.
  - **The casting floor**: metal fills the channels across the gallery by turns, and runs over the edge into the pit.
  - **The Foreman** has the whole floor at the bottom running while he fights: belts that go opposite ways into fires, presses that stamp whatever has lit up, and metal over the way in. Later there are hot plates on the belts, and then the belts turn round. A press that comes down on him leaves him reeling. Trading blows with him and ignoring all of it is not enough, whatever you wear.
- **The waystone** is on the shaman. Wear it, and 3 seconds of standing still takes you to your camp, even from underground. Use it again there and you are back where you were. It rests for 3 minutes after each trip home, and only works in the Thornwood.

### The shop and the camp

The artificer and his gate are in the shop. Everything you live and work with is in the camp, in the clearing. Each machine has a tag from the artificer that says what it takes and what it makes. A gold mark hangs over one that has gone cold: walk up to it to see what to feed it. What is in your bag and your chest both count. You heal quickly in the camp and in the shop, and the camp is where you wake if you fall.

- **The artificer** is behind his counter. He wants nothing but news. Talk to him to hear what he makes of how far you have got.
- **The gate** is a rift in the air, and goes to your camp in the Thornwood. Once the ogre is dead it goes to the foundry too, and asks you which. The same rift at the other end takes you back.
- **The Cookpot** cooks wolf meat and fish.
- **The chest** holds as many materials as you bring, and keeps them if you fall. What is in it counts wherever you make something in the camp.
- **The map table** shows how much of the Thornwood you have walked. Your own map (M) names places, and marks ore, herbs, mushrooms and wolves, once you have been there.
- **The Stitcher** works hide, herbs and silk: a jerkin, a satchel, bandages and rope.
- **The Auto-lathe** works wood: handles for tools and weapons, arrows, bows and a fishing rod.
- **The Smelter** turns ore into ingots, one every few seconds, and goes on while you are out or the game is closed. They wait in it until you collect them. Two iron ore make an ingot, and one dark iron does.
- **The Auto-forge** makes blades, axes, a pickaxe, a shield and armor out of ingots and handles. What it can make goes by its tier (`tiers` in `shops.json`): the second takes iron and heartwood, and the third takes dark iron. The Foreman in the foundry has a heart in him that won’t go out, and with that in the middle of it this is the Great Forge, which works ember. A restless hammer floats over it, and does all of the forging.
- **The Thirsty Flask** drinks mushrooms and herbs, and makes potions.
- **The stream and the pond** in the north-east of the Thornwood have trout in them, and now and then a moonfin. The pond is right by the goblins' clearing.

The machines do the making. You stand by while one works, and moving away breaks it off at no cost. Old gear can be broken down for some of what is in them: metal at the Smelter, wood at the Auto-lathe, and hide at the Stitcher. What comes of it goes in the chest. Recipes are in `src/config/shops.json`, and what things break down into is in `items.json`.

### Skills

There are six, and you get better at each by doing it, up to level 10: woodcutting, mining, foraging, fishing, blade and archery. Making things is the machines' work, and takes no skill.

- **Tools say what you can cut, and skill says how well.** Every tree and rock takes a number of swings, fewer with a better tool. Skill never makes it fewer, or the best tools would end in a single swing. It brings luck and bigger hauls instead. What has been cut stays cut if you are called away.
- **Blade and Archery come from kills.** Whatever lands the killing blow gets all the experience (`xp` in `enemies.json`): Blade for what is in your main hand, and Archery for a bow. Bare hands teach nothing. Level 3 brings Heavy Swing and Focused Shot (`unlock` in `abilities.json`). Other levels bring damage with that weapon, energy back for a kill with a blade, and a better chance to find arrows whole.
- **Foraging** is herbs and mushrooms: quicker picking, and more from each.
- Harder work teaches more.
- Every level unlocks something: more from every tree and rock, a chance for a swing to count twice, a chance for a tree or rock to give double, and so on. They are listed in `src/config/skills.json`.
- When you gain experience, a small box shows how much, and how far off the next level is. The skills panel (K) shows everything each skill unlocks, with what you have and what comes next.

Tips:

- Abilities need your target within melee range and roughly in front of you (a 120° cone). With nothing selected, an ability picks the nearest enemy in range. Auto-attack runs whenever your blade is out and you are in range and facing your target.
- Moving cancels Shoot, Focused Shot, Bandage, and work of any kind, but not Heavy Swing. Taking damage breaks work and Bandage.
- Bandages are made at the Stitcher, three at a time, out of two herbs and a pelt, and Bandage uses one from your bag. Potions are made in the Thirsty Flask, two at a time, out of a herb and two mushrooms: redcaps, which grow at the foot of old pines deep in the Thornwood, make Health Potions, and glowcaps, from the old mine, make Energy Potions. One gives back 30% of your health or energy at once, even in a fight, and then neither can be drunk for 30 seconds. A Dark Iron Stopper for the flask, from the forge, makes that 45%. The chest takes materials, cooked food, bandages and potions. At the chest, click a stack to send it across, whole, by half or one at a time, or drag it to where you want it. Depositing never takes your gear. What you are wearing can't be broken down: take it off first.
- Wolves and goblins can drop herbs, wolf pelts, and wolf meat. Goblin archers can also drop their bow and some arrows, which is the cheap way into archery. A gold sparkle marks a corpse with loot: click it (or press E) to open one loot window over every corpse of yours nearby, then take single items or Take all. Shift-click (or Shift+E) skips the window and takes everything. Unlooted items vanish when the creature respawns.
- When something is in reach, a badge beside your character names what E does: Chop, Mine, Harvest, Loot, and so on.
- Young pines (tier 1) can be chopped from the start. The big old pines of the forest are tier 2: they need an Iron Axe, and give more wood. The ones with heartwood glow amber.
- Armor from every slot adds up: a Wolfhide Jerkin (20% less damage taken), or Iron Armor (25%), Helmet (10%) and Shield (10%), or the same of ember (32%, 14% and 13%). The Emberward Cloak, from the Stitcher, goes over any of them and takes 15% off whatever fire does to you. The Wolfhide Satchel gives 3 more bag slots, kept for good even if you die.
- The Iron Axe chops old pines, and the Dark Iron Axe does it in fewer swings. The Iron Blade hits for 14, and the Dark Iron Blade, which wants dark iron and the third tier of the forge, for 18. The Ember Blade hits for 23. Axes and pickaxes are tools, not weapons: they hang from your belt, take up no room in the bag, and are yours for good.
- You start with a Worn Blade (10 damage). Bare hands hit for 4. New gear lands in your bag: click it to equip, and what it replaces goes back in the bag.
- If you die, your bag and your equipped gear drop where you fell, and you wake in your camp, empty-handed. What you have learned stays with you. The place is marked with a red cross on your map (M) and on the map table, until you have the pack back. It never expires, and picking it up puts your weapon back in your hand.
- If you can't get back to your pack, an iron ingot and a wooden handle make a Worn Blade at the Auto-forge.
- To fish, make a rod at the Auto-lathe, stand at the water and press E (or the button, or tap the water). When the float goes under, press again within two seconds. Nothing ever gets away: too soon or too late only means waiting for another bite, with the line still out. Half of what would be trout are mudwhiskers (`poor`), ugly bottom-feeders that taste of pond. Skill brings quicker bites, two fish at once, more moonfins, from level 5 a small `chest` now and then, and at level 10 the molten metal (`lava`) in the foundry can be fished, for cinderbacks. Fish bite sooner where the water ripples, and there are more moonfins there. The ripples move every few minutes. Now and then what comes up is wood, or something somebody lost. It is all in `src/config/fishing.json`.
- Two mudwhiskers make a stew, which is a light meal. Trout grills into a meal that is best for energy, and a moonfin with a herb makes the best meal there is.
- The Cookpot roasts wolf meat into a meal: click it in your bag, outside a fight, for more health and faster energy for 15 minutes. Between fights you recover slowly, and half as fast again on a full stomach (`restingEnergyRegenPerSecond` and `healthRegenPercentPerSecond` in `player.json`, `restMultiplier` in `items.json`). Eating again starts the time over, except within a minute of the last meal, when it would be wasted. Dying ends it. It uses what is in your bag first, then what is in the chest.
- Shoot takes 1.2 seconds, and moving spoils it. New arrows go in your quiver, which holds 30, then in your bag. They are used up, though each one that hits has a 20% chance to be found whole on the body, and more with Archery. With a bow on your back, your blade hangs at your hip. The bow has a slot of its own, but which one is out is up to you: nothing swings by itself while it is the bow, and the swap button pulses when an enemy gets close.
- Goblin archers keep their distance and shoot at where you are standing. Move while the arrow is in the air and it misses. Up close, Kick stops them drawing.
- Mine spiders hang from the roof until you walk under them. Each usually leaves one or two silk.
- An enemy that gives up the chase can't be hurt until it is back at its post. Then it can be fought again, at full health.
- The Ogre winds up Crushing Blow every 12 seconds. Watch its cast bar and the red area in front of it, then step out or around. Kick can't stop it.
- Earthshatter is the ogre's bigger attack. It hits everything within 9 meters, on every side. When the ogre glows gold and a gold circle fills the ground around it, Kick (5) it, which also leaves it reeling, or run out of the circle before it is full. Kick has an 8 second cooldown and ignores the global one.

## Saving

Progress is kept in the browser by itself: a moment after anything worth keeping, every five seconds, and when you leave the page. There is one save per browser, and only the last tab opened writes to it.

You come back where you left off, or at the way in if you were underground. Cooldowns run on while you are away, but a meal waits for you. Enemies are back at their posts, though anything dead or gathered stays that way until its usual time.

To play on somewhere else, copy a save code from the menu in the corner and load it on the opening screen there. It is a copy, not a link: each device goes its own way from then on.

- `src/core/save.ts` says what a save holds and checks one before it is used. It keeps what the player did, never stats or prices, so tuning reaches old saves. When its shape changes, raise `SAVE_VERSION` and add a step to `UPGRADE`. Saves from before version 7, when the camp was already standing and there was nothing to learn, can't be carried over: the game says so and starts afresh.
- `src/core/saveCode.ts` turns a save into text and back: JSON, compressed, with a checksum. Anyone can read or edit one.
- `src/client/save.ts` decides when to save, and where.

## Sound

The menu in the top right corner has volumes for music and effects, kept for your next visit. Nothing plays until you begin, because browsers don't allow it before a click or a key press.

- `src/client/audio/music.ts` picks the music: a piece for each of the shop, the forest, the goblins' lair and the mine, one each for fights in the open, in the lair and in the mine that last more than a few seconds, and one for the ogre. Rain falls outdoors, and the fire crackles in the camp. Browsers only allow sound after a press, so the game starts with one, and the music plays behind the title.
- `src/client/audio/effects.ts` says which sound goes with what.
- `art/hand_drum.py` makes the few taps on a hand drum for getting better at something, from recordings. `art/fanfares.py` holds the other short pieces of our own: a horn call for what the mage gives you and for what you build, trumpets for a piece of iron gear, war drums when goblins come at you out of their camp, and full brass when the ogre falls.
- `art/sounds.py` cuts, levels and packs the recordings. All the short effects are in one file, `effects.mp3`.

## Tuning

Every number lives in JSON under `src/config/`, so tuning never needs a code change:

| File | Holds |
| --- | --- |
| `abilities.json` | Costs, cast times, damage multipliers, GCD, how long the waystone rests (`waystone`: `cooldown`) |
| `player.json` | Health, energy, regen, speed, sprint, bag size, weapon and auto-attack damage |
| `items.json` | Gear (weapon damage or armor, and what it breaks down into), unarmed damage, campfire recipes, meals (health, energy, how long) |
| `enemies.json` | Health, damage, speed, aggro, leash, flee chance, loot, ogre special attacks |
| `fishing.json` | How long fish take to bite, what there is to catch, and where the water ripples |
| `skills.json` | Experience for each level, and which levels bring what |
| `nodes.json` | Swings by grade of tool, experience, yields, respawn times, action prompt verbs |
| `shops.json` | What the Smelter, the Auto-forge, the Stitcher, the Auto-lathe and the flask make, and out of what. `takes` names things it uses up that only the story has |
| `zone-forest.json` | What the artificer says; the gate; the camp, and what each piece of it takes; nodes, packs, goblin camps, and area positions; decor and fog settings |
| `lair.json` | The goblins' lair: rooms, goblins, the shaman and the altar, and where it all stands |
| `mine.json` | The old mine: rooms, fungus, cocoons, ore, and spiders |
| `foundry.json` | The second zone: how far it lies from the first, its rooms and how they step down, the basin, the ore, where the flaming skeletons stand, and the machines: where they are, their rounds and what they do |
| `jobs.json` | Things to burn: the nests in the mine |

`?fps` on the end of the address shows a frame counter in the bottom left corner; the debug panel has a checkbox for it too. It reads 90 frames at a time: the average rate, how many of the 90 came late (over 25 ms), and the slowest one.

The debug panel is hidden unless the address ends in `?debug`, on the live site and when you run it yourself. Backtick opens it. It edits energy regen, auto-attack damage, and enemy damage live. It can also put up the whole camp, give practice at every skill, give materials, open the mine, open the gate to the foundry, kill your target, fully heal you, equip a full gear set (wolfhide with the Iron Blade, or full iron), give you iron or dark iron tools, the bow with arrows, or the waystone, and teleport you to a glowing pine, the ogre, the mine and its dark iron, the floor of the foundry, the goblin camps, or back to camp. It shows the session timer and auto-attack's share of your damage (the spec targets about 40%). Equipping a set replaces what you're wearing and leaves your bag alone. Teleporting sends anything chasing you home, and puts you just outside the ogre's notice.

## Architecture

```
src/
  core/      Game core. Plain TypeScript, no Three.js or DOM.
    game.ts      State, intent validation, 10 Hz tick, combat, AI, gathering, making things
    skills.ts    What levels are worth: swings, yields, recipes
    world.ts     Terrain height, colliders, decor layout (shared with the client)
    foundry.ts   How high the foundry's rooms are, and the way from one to the next
    machines.ts  Its belts, presses, furnaces and channels, and where each is in its round
    channel.ts   The single message boundary: intents in, state and events out
    types.ts     Entities, intents, events, and channel messages
  config/    Tuning JSON
  client/    React app: react-three-fiber scene and HTML HUD in one tree
    controller.ts  Input, local movement prediction, orbit camera
    touch.ts       Fingers: thumbstick, camera, pinch and taps
    store.ts       Latest snapshot, event bus, UI state
    scene/         Terrain, forest, shop, entities
    hud/           Frames, action bar, bag, nameplates, panels, map, debug
```

- The core owns all state. The renderer and HUD only read snapshots and send intents.
- Everything, the player included, is an entity with an id, so a second player is another entity.
- The client predicts its own movement and streams positions. The core validates speed and collision and sends a correction when it disagrees.
- `channel.ts` is shaped like the WebSocket protocol a server would speak. Porting the core to Go means replacing `createLocalChannel` with a socket; the renderer, HUD, and message shapes stay the same.

### Zones

There are two sides to the artificer's gate: the Thornwood and the foundry. Both are in the one world, a long way apart, and `World.zoneAt` tells which is which. The gate goes on to the foundry once the ogre is dead, or when the debug panel says so.

The shop is a third place, 600 m north of everything, with a roof over it like the mine and the lair (`World.inside`). Home is there and nowhere else (`World.isHome`), and everything in `structures` stands in it. The clearing with the other end of the gate is the same shape on both sides: it is placed in the config as it is in the Thornwood, and shifted by `World.shiftOf(zone)` or `World.shiftAt(pos)`.

Seen from behind your back the shop would hide itself. `scene/Cutaway.tsx` leaves out whichever wall the camera is behind, and the ceiling once it is above it, so whatever is built into the room has to be drawn with that.

The foundry is a hall behind iron doors, and galleries stepping down round a square pit, with a basin of molten metal (`lava` in the code) at the bottom. You can see the Foreman down there the whole way. Each gallery has one machine in it, which teaches you something, and his own floor has all of it at once. Only a machine or something that fights can hurt you: there is no heat to put up with, and the metal stays in its basin. The rooms are rectangles in `foundry.json`, in the order you walk them, each level or a flight of steps; `core/foundry.ts` says how high the floor is, and `halls()` in `art/foundry.py` builds the stone and iron from the same numbers, so run that again after moving anything. Iron stands about in ore carts, which are only there to be emptied, and ember is in the rock behind the walls, wherever the stonework has come away. That takes a Dark Iron Pickaxe. Five flaming skeletons stand in the galleries. They catch some blows on their shields (`blockChance` in `enemies.json`) and wind up a Molten Cleave that Kick stops, and they drop ember and dark iron.

The Foreman's floor is `machines.floor` in `foundry.json`, and `core/machines.ts` works out from the time alone where everything on it is. It lies still until he fights. Then metal comes up over the way in, so the only place to be is on four belts that run opposite ways into fires, with a press over every part of them. What is about to be stamped lights up first, and there is always somewhere beside it that isn't. Each time he weakens (`phases`) there is a rush of presses, and then something more: hot plates that ride the belts, and belts that change direction. A press hurts him too, and leaves him reeling. He gives up and mends if you leave his floor. `npm run look -- foreman foremanRush` takes pictures of it.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm test` | Run the core tests (Vitest) |
| `npm run test:e2e` | Play the game in a browser (Playwright), as described below |
| `npm run look` | Take pictures of places in the game |
| `npm run moves -- run` | Lay a movement out frame by frame |
| `npm run work -- chop` | The same for chopping, mining, a falling pine, and each machine at work |
| `npm run opening` | Take pictures of the opening, from the door to the camp |
| `npm run typecheck` | Type-check everything |
| `npm run build` | Type-check and build to `dist/` |

## Browser tests

The tests in `e2e/` run twice: on a desktop with mouse and keys, and on a phone-sized screen with touch. Anything a player can see or press should be checked both ways. Write each test once with the helpers in `e2e/play.ts`, where `play.press()` is a click or a tap. The phone is Chromium at an iPhone's size, so what only Safari does still needs a real one. They take a few minutes without a graphics card, since only `scene.e2e.ts` draws the 3D view: it checks that something is there, not that it looks right.

Once per machine, run `npx playwright install chromium`.

While working, run only the tests a change could break, and all of them once before it is merged:

| Command | Runs |
| --- | --- |
| `npm run test:e2e -- save` | One file, here `e2e/save.e2e.ts` |
| `npm run test:e2e -- -g "ember"` | Tests with this in their name |
| `npm run test:e2e -- --project=desktop` | One of the two screens |
| `npm run test:e2e` | Everything |

## Checking art by eye

These tools save pictures in `shots/`, which Git ignores. All but the last play the real game:

- `npm run look` pictures every place in its list, or only those named: `npm run look -- forge hero --gear iron`. Use `--at x,z,facing` for anywhere else, `--phone` for a phone's screen, `--hud` to keep the HUD, `--bare` for the camp before anything is built, `--lantern` to have the lantern, and `--great` for the forge with the heart in it.
- `npm run moves -- heavySwing` puts one movement on a sheet, with the time of each frame. It steps the game's clock, so the timing is exact however slow the computer is. Choose the side with `--from side|front|back`, and the detail with `--every` (ms) and `--frames`.
- `npm run work -- chop fell` does the same for work: `chop`, `mine`, `fell`, `smelter`, `forge`, `stitcher`, `lathe`, `flask` and `campfire`.
- `npm run opening` goes through the opening and pictures each step. `--brief` skips the talk, `--other` picks the last of the answers, and `--phone` plays it on one.
- `npm run cost` says what each place costs to draw: separate drawings, triangles and time. It plays as a phone unless given `--desktop`.
- `npm run model -- hero --show face,clothes,plate` pictures a model by itself from four sides and lists the triangles in each of its pieces. `--near head` gets close to a piece or a bone, and `--clip run` has it play an animation.

When you add a place or an animation, add it to the list at the top of `tools/look.ts` or `tools/moves.ts`.

## World art

**Making a model, or changing one? Start with [docs/models.md](docs/models.md)**: how it should look, what it may cost, how to keep things from poking through each other, how it should move, and a checklist.

Everything is our own. The flaming skeleton, the Foreman, the camp's machines, the ogre, the goblins, the lantern and the ore were sculpted from paintings, as `docs/models.md` tells. The rest is built in Blender by eleven scripts: `art/forest.py` (trees, rocks, undergrowth, silverleaf, redcaps), `art/outpost.py` (everything at camp, the goblins' camps, and the old ore camp), `art/creatures.py` (the wolves, the spiders and the mules), `art/undead.py` (the walking dead, which nothing uses now), `art/crypt.py` (old stonework), `art/foundry.py` (the foundry's doors), `art/lair.py` (the goblins' cave), `art/mine.py` (the mine and the arrows), `art/hero.py` (the hero, with every outfit and weapon), `art/folk.py` (the mage and other people, on the hero's bones) and `art/shop.py` (the back room of his shop). They share `art/kit.py` and `art/body.py`. What bodies wear, carry and grow (thick cloth, rope, ears, clubs, locks of fur, mail, and anything forged or whittled) comes from `art/gear.py`. The skin of the walking dead, the wolves and the spiders, the mage's coat and hands, and the hero's clothes, vest and breastplate also go through `art/sculpt.py`: creases, muscles and knuckles are carved into a dense copy, and baked into a small picture that the light one wears (its relief). The rest of the bodies have none. A color can say what it is the color of, as in `of("leather", ...)`: skin, cloth, leather, metal, hair, gloss, wood, bark, stone or bone. `src/client/scene/surfaces.ts` gives each of those its shine and grain, one way for bodies and a cheaper way for what stays put. Wood runs the long way of whatever plank or trunk it is part of. A color that doesn't say is drawn plain. To change something, edit the script and rerun it from the repo root. You don't need Blender installed, only [uv](https://docs.astral.sh/uv/):

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/forest.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/outpost.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/creatures.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/undead.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/crypt.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/lair.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/foundry.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mine.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/hero.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/folk.py
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/shop.py
```

Then compress what they wrote, which roughly halves the download, and give every body a version with about a quarter of the triangles or fewer for when it is some way off (`art/lighten.mjs`):

```bash
npm run pack-models
```

The scripts, and `public/models`, also hold what stood here when this was a town and nothing uses now: houses, a store, a sawmill, a bridge, a wagon with its mules, and ten people. The game doesn't download them.

What the ground is made of comes from CC0 textures, softened and evened out to go with the rest. This fetches them into a folder of your choice and writes `turf`, `mud` and `stone.webp`:

```bash
uv run --python 3.13 --with numpy --with pillow art/ground.py <folder>
```

The flaming skeleton has no script: it was generated and then finished in Blender, which is how new models are made from now on (`docs/models.md`).

The others write to `public/models/forest`, `outpost`, `crypt`, `foundry`, `lair`, `mine`, `shop`, `folk` and `creatures`. The seeds are fixed, so only what you change in the script changes. Old pines have a lighter `_far` version for the distance, and so do the pieces of everything with a skeleton. The hero and creatures have skeletons, mostly posed in code by `src/client/scene/hero.ts` and `creatures.ts`. `src/client/scene/Town.tsx` places Harrow's Watch and the other camps; `Gate.tsx` both ends of the gate; `Furniture.tsx` what stands in the shop, and what the mage hands you; `Work.tsx` the chips, the falling trees and the amber; `Terrain.tsx` colors the ground and says where it is turf, mud or stone; `Forest.tsx` places the rest and holds the wind, mist distance and drizzle; the light is in `Scene.tsx`. `contacts.ts` darkens the ground wherever one of our models or a tree touches it, worked out when the game loads, so a new thing in the world gets its own by being there. `Foundry.tsx` has the foundry and `Machines.tsx` what runs in it, and `Mine.tsx` the mine. `Shop.tsx` has the mage, his shop and the way through the gate; `src/client/opening.ts` has the order and timing of it.

The hero's idles, walk, runs, sprint, armed strafe, attacks, block, door-opening and everything with the bow, getting up from a knee, the ogre's blows and roar, how the ogre, goblins and dead fall, and how the crypt's dead rise, stand, walk and attack, are [Mixamo](https://www.mixamo.com) clips, baked onto our skeleton as JSON in `src/client/scene/clips`. To add or replace one, download it as FBX and run the command below. Goblins and the ogre borrow the hero's clips. What the mage does while he talks (`calmIdle`, `talk`, `talkMore`, `shakeHead`, `raiseHand`, `beckon`, `castUp` and `castOut`) is from Quaternius' [Universal Animation Library](https://opengameart.org/content/universal-animation-library), which is CC0, baked by the same script; `Shop.tsx` puts his hands on the counter, the quill and the bottle on top of that. Mixamo has nothing on four legs, so the wolf's walk, trot and gallop are worked out in `src/client/scene/wolf.ts`, which plants each paw and bends the leg to reach it. The spider's eight legs are worked out the same way in `spider.ts`.

```bash
uv run --python 3.13 --with bpy==5.3.1 --with numpy art/mixamo.py path/to/clip.fbx run
```

Keep the FBX files out of the repo: Mixamo lets a game ship its animations, but not redistribute the originals.

## Not in this slice

A second world to cross to, specializing in one skill, creatures drawn by the noise of work, classes, followers, threat tables, party play, accounts, and multiplayer.

## Deploying

`.github/workflows/pages.yml` runs the tests, builds, and publishes to GitHub Pages on every push to `main` (or by hand from the Actions tab). The site is served at `https://<owner>.github.io/<repo>/`; the workflow passes that sub-path to Vite as `BASE_PATH`. Pages must be set to deploy from GitHub Actions (Settings → Pages → Source).

To try the production build locally under the same sub-path:

```bash
BASE_PATH=/reclaimer/ npm run build && BASE_PATH=/reclaimer/ npx vite preview
```

Then open http://localhost:4173/reclaimer/.

## Credits

All the models are our own (see World art). The ground's textures are by others, who gave them to the public domain (CC0): see [public/models/CREDITS.md](public/models/CREDITS.md). The music and sounds are too, except for the fanfares, which are ours: see [public/audio/CREDITS.md](public/audio/CREDITS.md).
