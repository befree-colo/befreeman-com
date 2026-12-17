// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- consumers load generated ambient typings this way
/// <reference path="../../../types/dom.d.ts" />
import { CUSTOM_ELEMENTS_SCHEMA, Component, ElementRef, viewChild } from '@angular/core';
import type {
  ChipPickerChangeDetail,
  ChipPickerOption,
  ChipToggleDetail,
  ThemeChangeDetail,
} from '../../../src/types';

/**
 * Angular uses CUSTOM_ELEMENTS_SCHEMA for bf-* tags; the generated DOM typings make
 * `$event` and element refs typed under strictTemplates.
 */
@Component({
  selector: 'bf-fixture',
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
  template: `
    <bf-button variant="secondary" (click)="saved = true">Save</bf-button>
    <bf-chip interactive value="aws" (bf-toggle)="onToggle($event)">AWS</bf-chip>
    <bf-chip-picker label="Technology" count-noun="achievements" [options]="options" [inline]="['vue']" [selected]="picked" (bf-change)="onPick($event)"></bf-chip-picker>
    <bf-theme-toggle (bf-theme-change)="onTheme($event)"></bf-theme-toggle>
    <bf-dialog #dialog><span slot="heading">Hi</span></bf-dialog>
  `,
})
export class FixtureComponent {
  saved = false;
  selected = false;
  theme: 'light' | 'dark' = 'light';
  options: ChipPickerOption[] = [{ value: 'vue', label: 'Vue', count: 6, group: 'lang' }];
  picked: string[] = [];
  readonly dialog = viewChild.required<ElementRef<HTMLElementTagNameMap['bf-dialog']>>('dialog');

  onToggle(e: CustomEvent<ChipToggleDetail>): void {
    this.selected = e.detail.selected;
  }

  onPick(e: CustomEvent<ChipPickerChangeDetail>): void {
    this.picked = e.detail.selected;
  }

  onTheme(e: CustomEvent<ThemeChangeDetail>): void {
    this.theme = e.detail.theme;
  }

  openDialog(): void {
    this.dialog().nativeElement.open = true;
  }
}
