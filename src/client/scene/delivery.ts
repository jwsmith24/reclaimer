// When each part of a delivery from the mage happens, in milliseconds. What is seen and what is heard both go by this.

/** From the last of an order going through the gate: the crate that comes back. */
export const PARCEL = { leaves: 1500, lands: 2500 };
/** From the crate being opened: what is in it comes up, hangs there, and goes where it belongs. */
export const GIFT = { up: 700, goes: 2100, lands: 3100 };
/** The empty crate is cleared away after this long. */
export const CLEARED = 5000;
