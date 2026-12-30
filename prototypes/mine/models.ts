/** What the prototypes borrow from public/models. */
export const MODELS = [
  'hero.glb',
  ...['gate', 'campfire', 'chest', 'forge', 'workbench', 'map_table', 'tent', 'crate', 'mine', 'barrel', 'lump_anvil'].map((m) => `outpost/${m}.glb`),
  'shop/bottle.glb',
  'forest/stone.webp',
];
