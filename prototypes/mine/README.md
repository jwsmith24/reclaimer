# Three volcanic mines to walk around in

Options for a second zone. Nothing here is part of the game: it borrows the hero, the camp and the gate from it, and saves nothing.

```bash
npm run mines           # try them
npm run mines -- build  # one folder that runs from anywhere, in prototypes/mine/dist
```

| Land | What it tests |
| --- | --- |
| Lava field | Wide and open. The lava rises and falls, and the best ore is where only low lava lets you go |
| Crater | One path down around the inside. The deeper, the better the ore and the worse the heat |
| Foundry | Halls and bridges the dwarves left. A crucible pours over the way to the best ore |

`main.ts` has the hero, the camera, mining and the camp; `lands.ts` the three lands; `rock.ts` how stone and lava look.
