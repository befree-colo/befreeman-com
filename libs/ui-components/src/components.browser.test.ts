import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { axeViolations, fixture, installPage, settle } from '../test/setup';
import { deepActiveElement } from './base';
import { TAGS, defineOnce, whenAllDefined } from './index';
import type { BfChip, BfChipPicker, BfDialog, BfThemeToggle } from './index';
import type { ChipPickerChangeDetail } from './types';

const shadow = (el: Element, sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;

afterEach(() => {
  document.body.replaceChildren();
});

describe('registration', () => {
  it('defines every tag', async () => {
    await whenAllDefined();
    for (const tag of TAGS) expect(customElements.get(tag), tag).toBeDefined();
    expect(TAGS).toContain('bf-chip-picker');
  });

  it('defineOnce is a no-op for an already-defined tag (second library copy)', () => {
    const original = customElements.get('bf-button');
    expect(() => defineOnce('bf-button', class extends HTMLElement {})).not.toThrow();
    expect(customElements.get('bf-button')).toBe(original);
  });
});

describe('bf-button', () => {
  it('is keyboard operable: Tab focuses, Enter and Space activate', async () => {
    installPage();
    const el = fixture('<bf-button>Save</bf-button>');
    await settle(el);
    const onClick = vi.fn();
    el.addEventListener('click', onClick);
    await userEvent.tab();
    expect(el.shadowRoot!.activeElement?.tagName).toBe('BUTTON');
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onClick).toHaveBeenCalledTimes(2);
  });

  it('renders a link with href and is skipped when disabled', async () => {
    installPage();
    const el = fixture('<bf-button href="/achievements" disabled>Go</bf-button>');
    await settle(el);
    const a = shadow(el, 'a');
    expect(a.getAttribute('aria-disabled')).toBe('true');
    expect(a.hasAttribute('href')).toBe(false);
  });

  it('applies the shared theme (accent background)', async () => {
    installPage();
    const el = fixture('<bf-button>Go</bf-button>');
    await settle(el);
    expect(getComputedStyle(shadow(el, 'button')).backgroundColor).toBe('rgb(91, 61, 245)');
  });
});

describe('bf-chip', () => {
  it('interactive chips toggle with aria-pressed and emit bf-toggle', async () => {
    installPage();
    const el = fixture<BfChip>('<bf-chip interactive value="aws">AWS</bf-chip>');
    await settle(el);
    const events: unknown[] = [];
    el.addEventListener('bf-toggle', (e) => events.push((e as CustomEvent).detail));
    const button = shadow(el, 'button');
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.focus();
    await userEvent.keyboard(' ');
    await settle(el);
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(events).toEqual([{ selected: true, value: 'aws' }]);
  });

  it('static chips are not focusable', async () => {
    installPage();
    const el = fixture('<bf-chip>Tag</bf-chip>');
    await settle(el);
    expect(el.shadowRoot!.querySelector('button')).toBeNull();
  });
});

describe('bf-chip-picker', () => {
  const OPTIONS = [
    { value: 'ts', label: 'TypeScript', count: 9, group: 'lang' },
    { value: 'vue', label: 'Vue', count: 6, group: 'lang' },
    { value: 'a11y', label: 'Accessibility', count: 4, group: 'concepts' },
    { value: 'aws', label: 'AWS', count: 3, group: 'tools' },
    { value: 'gcp', label: 'Google Cloud', count: 2, group: 'tools' },
  ];
  const GROUPS = [
    { id: 'tools', label: 'Tools' },
    { id: 'lang', label: 'Languages' },
    { id: 'empty', label: 'Nothing here' },
    { id: 'concepts', label: 'Concepts' },
  ];

  async function picker(props: Partial<BfChipPicker> = {}) {
    installPage();
    const el = fixture<BfChipPicker>(
      '<bf-chip-picker label="Technology" more-label="More technologies" count-noun="achievements"></bf-chip-picker>',
    );
    Object.assign(el, { options: OPTIONS, inline: ['ts', 'vue'], groups: GROUPS, ...props });
    await settle(el);
    const events: string[][] = [];
    el.addEventListener('bf-change', (e) =>
      events.push((e as CustomEvent<ChipPickerChangeDetail>).detail.selected),
    );
    return { el, events };
  }
  const chips = (root: ParentNode) => [...root.querySelectorAll<BfChip>('bf-chip')];
  const chipButton = (chip: BfChip) => chip.shadowRoot!.querySelector('button')!;
  const inlineRow = (el: BfChipPicker) => el.shadowRoot!.querySelector('[part="picker"] > div')!;
  const panel = (el: BfChipPicker) => el.shadowRoot!.querySelector<HTMLElement>('#panel');
  const more = (el: BfChipPicker) => shadow(el, '#more') as HTMLButtonElement;
  async function settleAll(el: BfChipPicker) {
    await settle(el);
    for (const c of chips(el.shadowRoot!)) await settle(c);
  }

  it('shows the inline options in the given order with their counts', async () => {
    const { el } = await picker({ inline: ['vue', 'ts'] });
    expect(chips(inlineRow(el)).map((c) => c.value)).toEqual(['vue', 'ts']);
    expect(inlineRow(el).textContent).toContain('6');
    expect(more(el).textContent!.trim()).toBe('More technologies');
  });

  it('shows every option inline and no More button when inline is unset', async () => {
    const { el } = await picker({ inline: undefined });
    expect(chips(inlineRow(el))).toHaveLength(OPTIONS.length);
    expect(el.shadowRoot!.querySelector('#more')).toBeNull();
  });

  it('toggling two options selects both, in order, with one bf-change each', async () => {
    const { el, events } = await picker();
    const [ts, vue] = chips(inlineRow(el));
    chipButton(vue!).click();
    await settleAll(el);
    chipButton(ts!).click();
    await settleAll(el);
    expect(events).toEqual([['vue'], ['vue', 'ts']]);
    expect(el.selected).toEqual(['vue', 'ts']);
    expect(chipButton(ts!).getAttribute('aria-pressed')).toBe('true');
    chipButton(vue!).click();
    await settleAll(el);
    expect(events.at(-1)).toEqual(['ts']);
  });

  it('keeps the inner chips’ bf-toggle events inside', async () => {
    const { el } = await picker();
    const outer = vi.fn();
    document.body.addEventListener('bf-toggle', outer);
    chipButton(chips(inlineRow(el))[0]!).click();
    await settleAll(el);
    document.body.removeEventListener('bf-toggle', outer);
    expect(outer).not.toHaveBeenCalled();
  });

  it('names options with their count and noun, and remove buttons by label', async () => {
    await picker({ selected: ['aws'] });
    await expect
      .element(page.getByRole('button', { name: 'Vue, 6 achievements', exact: true }))
      .toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Remove AWS', exact: true })).toBeInTheDocument();
  });

  it('a selection set by the host shows without firing bf-change, including options not inline', async () => {
    const { el, events } = await picker();
    el.selected = ['aws', 'ts'];
    await settleAll(el);
    expect(events).toEqual([]);
    const pills = [...el.shadowRoot!.querySelectorAll<HTMLElement>('[data-value]')];
    expect(pills.map((p) => p.dataset['value'])).toEqual(['aws', 'ts']);
    expect(pills[0]!.textContent).toContain('AWS');
    expect(chipButton(chips(inlineRow(el))[0]!).getAttribute('aria-pressed')).toBe('true');
    // The host can take a selection back after a click.
    chipButton(chips(inlineRow(el))[1]!).click();
    await settleAll(el);
    el.selected = ['aws', 'ts'];
    await settleAll(el);
    expect(chipButton(chips(inlineRow(el))[1]!).getAttribute('aria-pressed')).toBe('false');
  });

  it('reads a count of one with the singular noun', async () => {
    await picker({
      options: [...OPTIONS, { value: 'akka', label: 'Akka', count: 1, group: 'tools' }],
      inline: ['akka', 'vue'],
    });
    const el = document.querySelector<BfChipPicker>('bf-chip-picker')!;
    el.setAttribute('count-noun-one', 'achievement');
    await settleAll(el);
    await expect
      .element(page.getByRole('button', { name: 'Akka, 1 achievement', exact: true }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole('button', { name: 'Vue, 6 achievements', exact: true }))
      .toBeInTheDocument();
  });

  it('keeps focus in the picker after Remove and Clear', async () => {
    const { el } = await picker({ selected: ['aws', 'ts', 'vue'] });
    const removeButton = (label: string) => shadow(el, `button[aria-label="Remove ${label}"]`);
    removeButton('TypeScript').focus();
    await userEvent.keyboard('{Enter}');
    await settleAll(el);
    expect(deepActiveElement()).toBe(removeButton('Vue'));
    await userEvent.keyboard('{Enter}');
    await settleAll(el);
    // The last remove button went: focus moves on to Clear.
    expect(deepActiveElement()).toBe(shadow(el, '#clear'));
    await userEvent.keyboard('{Enter}');
    await settleAll(el);
    // Nothing selected, so the Selected line is gone: focus goes to the first inline chip.
    expect(deepActiveElement()).toBe(chipButton(chips(inlineRow(el))[0]!));
  });

  it('Remove deselects one option and Clear deselects every option', async () => {
    const { el, events } = await picker({ selected: ['aws', 'ts', 'vue'] });
    shadow(el, 'button[aria-label="Remove TypeScript"]').click();
    await settleAll(el);
    expect(events).toEqual([['aws', 'vue']]);
    shadow(el, '#clear').click();
    await settleAll(el);
    expect(events.at(-1)).toEqual([]);
    expect(el.shadowRoot!.querySelector('[part="selected"]')).toBeNull();
  });

  it('the More panel lists every option under its group, in group order, hiding empty groups', async () => {
    const { el } = await picker();
    more(el).click();
    await settleAll(el);
    const sections = [...panel(el)!.querySelectorAll<HTMLElement>('section')];
    expect(sections.map((s) => s.querySelector('h3')!.textContent)).toEqual([
      'Tools',
      'Languages',
      'Concepts',
    ]);
    expect(sections.map((s) => chips(s).map((c) => c.value))).toEqual([
      ['aws', 'gcp'],
      ['ts', 'vue'],
      ['a11y'],
    ]);
    expect(sections[0]!.getAttribute('aria-labelledby')).toBe('group-tools');
  });

  it('search narrows the panel by label, ignoring case, and says when nothing matches', async () => {
    const { el } = await picker();
    more(el).click();
    await settleAll(el);
    const input = shadow(el, '#search') as HTMLInputElement;
    expect(shadow(el, 'label[for="search"]').textContent).toBe('Search');
    await userEvent.type(input, 'CLOU');
    await settleAll(el);
    expect(chips(panel(el)!).map((c) => c.value)).toEqual(['gcp']);
    await userEvent.clear(input);
    await userEvent.type(input, 'zzz');
    await settleAll(el);
    expect(chips(panel(el)!)).toHaveLength(0);
    expect(shadow(el, '#empty').textContent).toBe('No matches');
  });

  it('a selection in the panel keeps it open and stays in the Selected line after closing', async () => {
    const { el, events } = await picker();
    more(el).click();
    await settleAll(el);
    const gcp = chips(panel(el)!).find((c) => c.value === 'gcp')!;
    chipButton(gcp).click();
    await settleAll(el);
    expect(events).toEqual([['gcp']]);
    expect(panel(el)).not.toBeNull();
    more(el).click();
    await settleAll(el);
    expect(panel(el)).toBeNull();
    expect(shadow(el, '[data-value="gcp"]').textContent).toContain('Google Cloud');
  });

  it('opening moves focus to the search box; Escape closes and returns focus to the button', async () => {
    const { el } = await picker();
    const button = more(el);
    expect(button.hasAttribute('aria-controls')).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    button.focus();
    await userEvent.keyboard('{Enter}');
    await settleAll(el);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(button.getAttribute('aria-controls')).toBe('panel');
    expect(deepActiveElement()).toBe(shadow(el, '#search'));
    await userEvent.keyboard('{Escape}');
    await settleAll(el);
    expect(panel(el)).toBeNull();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(deepActiveElement()).toBe(button);
  });

  it('the button closes the panel too, clearing the search and keeping focus on the button', async () => {
    const { el } = await picker();
    more(el).click();
    await settleAll(el);
    await userEvent.type(shadow(el, '#search'), 'vue');
    more(el).focus();
    await userEvent.keyboard('{Enter}');
    await settleAll(el);
    expect(panel(el)).toBeNull();
    expect(deepActiveElement()).toBe(more(el));
    more(el).click();
    await settleAll(el);
    expect((shadow(el, '#search') as HTMLInputElement).value).toBe('');
  });
});

describe('bf-card', () => {
  it('cards in a grid row share a height, with footers on the bottom edge', async () => {
    const card = (body: string) =>
      `<bf-card class="block h-full" href="/x"><span slot="heading">Title</span>${body}<span slot="footer">Footer</span></bf-card>`;
    const grid = fixture(`<div style="display: grid; grid-template-columns: 200px 200px; gap: 16px">
      ${card('Short.')}
      ${card('A much longer body that wraps over several lines in a narrow column, so this card is taller.')}
    </div>`);
    const cards = [...grid.querySelectorAll('bf-card')];
    for (const el of cards) await settle(el);
    const boxes = cards.map((el) => shadow(el, '[part="card"]').getBoundingClientRect());
    const footers = cards.map((el) => el.querySelector('[slot="footer"]')!.getBoundingClientRect());
    expect(boxes[0]!.height).toBeGreaterThan(0);
    expect(boxes[0]!.height).toBe(boxes[1]!.height);
    expect(footers[0]!.bottom).toBe(footers[1]!.bottom);
  });

  it('keeps its content height when its host has no height', async () => {
    const el = fixture('<div><bf-card><span slot="heading">Title</span>Body</bf-card></div>');
    await settle(el.querySelector('bf-card')!);
    const host = el.querySelector('bf-card')!;
    const box = shadow(host, '[part="card"]').getBoundingClientRect();
    expect(box.height).toBeLessThan(200);
  });
});

describe('bf-theme-toggle', () => {
  it('is a labelled switch that reports the new mode', async () => {
    installPage();
    const el = fixture<BfThemeToggle>('<bf-theme-toggle theme="light"></bf-theme-toggle>');
    await settle(el);
    const onChange = vi.fn();
    el.addEventListener('bf-theme-change', (e) => onChange((e as CustomEvent).detail));
    const control = shadow(el, 'button');
    expect(control.getAttribute('role')).toBe('switch');
    expect(control.getAttribute('aria-label')).toBe('Dark mode');
    expect(control.getAttribute('aria-checked')).toBe('false');
    control.focus();
    await userEvent.keyboard('{Enter}');
    await settle(el);
    expect(onChange).toHaveBeenCalledWith({ theme: 'dark' });
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(el.theme).toBe('dark');
  });
});

describe('bf-dialog', () => {
  async function openDialog() {
    installPage();
    const wrap = fixture<HTMLDivElement>(`<div>
      <button id="opener">Open</button>
      <bf-dialog><span slot="heading">Contact</span><p>Body</p>
        <bf-button slot="footer" id="ok">OK</bf-button></bf-dialog>
    </div>`);
    const dialog = wrap.querySelector<BfDialog>('bf-dialog')!;
    const opener = wrap.querySelector<HTMLButtonElement>('#opener')!;
    await settle(dialog);
    opener.focus();
    dialog.show();
    await settle(dialog);
    return { dialog, opener, native: dialog.shadowRoot!.querySelector('dialog')! };
  }

  it('moves focus into the dialog when opened and names it by its heading', async () => {
    const { dialog, native } = await openDialog();
    expect(native.open).toBe(true);
    expect(native.getAttribute('aria-labelledby')).toBe('heading');
    expect(document.activeElement).toBe(dialog);
  });

  it('traps focus: the page behind is inert while open', async () => {
    const { opener, dialog } = await openDialog();
    for (let i = 0; i < 6; i++) {
      await userEvent.tab();
      const active = document.activeElement;
      // Focus stays in the dialog, or leaves to browser UI (body), but never reaches page content.
      expect(active === document.body || active === dialog || !!dialog.contains(active)).toBe(true);
      expect(active).not.toBe(opener);
    }
    opener.focus();
    expect(document.activeElement).not.toBe(opener);
  });

  it('closes on Escape and returns focus to the opener', async () => {
    const { dialog, opener, native } = await openDialog();
    const onClose = vi.fn();
    dialog.addEventListener('bf-close', onClose);
    await userEvent.keyboard('{Escape}');
    await settle(dialog);
    expect(native.open).toBe(false);
    expect(dialog.open).toBe(false);
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).toBe(opener);
  });

  it('the close button closes it', async () => {
    const { dialog, native } = await openDialog();
    shadow(dialog, 'button[aria-label="Close"]').click();
    await settle(dialog);
    expect(native.open).toBe(false);
  });
});

describe.each(['light', 'dark'] as const)('accessibility in %s mode', (mode) => {
  it('the component catalog has no axe violations (including contrast)', async () => {
    installPage(mode);
    fixture(`<div>
      <h1>Catalog</h1>
      <bf-button>Primary</bf-button>
      <bf-button variant="secondary">Secondary</bf-button>
      <bf-button variant="ghost">Ghost</bf-button>
      <bf-button href="/x">Link button</bf-button>
      <bf-card><span slot="heading">Card</span>Body text <span slot="footer">Footer</span></bf-card>
      <bf-card variant="outline" href="/y"><span slot="heading">Link card</span>Body</bf-card>
      <bf-chip>Static</bf-chip>
      <bf-chip interactive>Toggle</bf-chip>
      <bf-chip interactive selected>Selected</bf-chip>
      <bf-theme-toggle></bf-theme-toggle>
      <bf-chip-picker label="Technology" more-label="More technologies" count-noun="achievements"></bf-chip-picker>
    </div>`);
    const picker = document.querySelector<BfChipPicker>('bf-chip-picker')!;
    Object.assign(picker, {
      options: [
        { value: 'ts', label: 'TypeScript', count: 9, group: 'lang' },
        { value: 'vue', label: 'Vue', count: 6, group: 'lang' },
        { value: 'aws', label: 'AWS', count: 3, group: 'tools' },
      ],
      inline: ['ts'],
      groups: [
        { id: 'lang', label: 'Languages' },
        { id: 'tools', label: 'Tools' },
      ],
      selected: ['ts', 'aws'],
    });
    await settle(picker);
    picker.shadowRoot!.querySelector<HTMLButtonElement>('#more')!.click();
    await settle(picker);
    for (const el of document.querySelectorAll('bf-button, bf-card, bf-chip, bf-theme-toggle'))
      await settle(el);
    for (const el of picker.shadowRoot!.querySelectorAll('bf-chip')) await settle(el);
    expect(await axeViolations()).toEqual([]);
  });

  it('an open dialog has no axe violations', async () => {
    installPage(mode);
    const dialog = fixture<BfDialog>('<bf-dialog><span slot="heading">Hello</span><p>Body</p></bf-dialog>');
    await settle(dialog);
    dialog.show();
    await settle(dialog);
    expect(await axeViolations()).toEqual([]);
  });
});
