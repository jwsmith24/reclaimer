/** How long a tree takes to come down, in milliseconds. An old pine goes slower. */
export const fallMs = (old: boolean) => (old ? 2100 : 1300);
