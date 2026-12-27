// How the Patch page is shown. The choices are kept for the next visit.

import { initialView, type PanelView } from './view';

export { type PanelView, VIEWS } from './view';

const KEY = 'kiwi106.layout';
const AGED_KEY = 'kiwi106.aged';
const JUPITER_KEY = 'kiwi106.jupiter';
const PLAYING_KEY = 'kiwi106.keys';

class Layout {
  view = $state<PanelView>(initialView(new URLSearchParams(location.search).get('layout'), localStorage.getItem(KEY)));

  /** Shows the panel worn: burns, stains, dents and yellowed keys. */
  aged = $state(new URLSearchParams(location.search).has('aged') || localStorage.getItem(AGED_KEY) === '1');

  /** Shows the panel with the Jupiter overlay: black, with orange section strips. */
  jupiter = $state(new URLSearchParams(location.search).has('jupiter') || localStorage.getItem(JUPITER_KEY) === '1');

  /** Opens the on-screen keyboard in the modern view. */
  keys = $state(new URLSearchParams(location.search).has('keys') || localStorage.getItem(PLAYING_KEY) === '1');

  toggleKeys(): void {
    this.keys = !this.keys;
    localStorage.setItem(PLAYING_KEY, this.keys ? '1' : '0');
  }

  toggleJupiter(): void {
    this.jupiter = !this.jupiter;
    localStorage.setItem(JUPITER_KEY, this.jupiter ? '1' : '0');
  }

  toggleAged(): void {
    this.aged = !this.aged;
    localStorage.setItem(AGED_KEY, this.aged ? '1' : '0');
  }

  choose(v: PanelView): void {
    this.view = v;
    localStorage.setItem(KEY, v);
  }
}
export const layout = new Layout();
