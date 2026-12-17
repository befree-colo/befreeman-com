import type { CareerContentBundle } from '@befreeman/content';

/** Reactive holder the shell's `update()` writes into; the component reads from it. */
export class PatentsView {
  content: CareerContentBundle = $state() as CareerContentBundle;
  /** The patent another participant focused through `entity:focus`, highlighted until something else is focused. */
  focused: string | null = $state(null);

  constructor(content: CareerContentBundle) {
    this.content = content;
  }
}
