import { create } from 'zustand';

/**
 * THE PAD UNDER A FINGER STILL CHOOSING, or null. A store of its own so that
 * crossing a pad renders the two lines that name it and nothing else: held in
 * the screen, every crossing rendered the pads, the deck and its native
 * controls, and a quick slide fell behind (Juan, on his iPhone 15, 2026-12-15).
 */
export const useDjHoverStore = create<{ id: number | null }>()(() => ({
  id: null,
}));
