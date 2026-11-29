// The reference box's suggestions (owner 2026-11-29: "use auto complete when someone starts
// typing"; picked: books, then chapter and verse): while a book is being typed, a list of
// book names under the box (click, or arrows and Enter, puts "John " in the box); once a
// book and a chapter are typed, a hint of that chapter's verses. The words come from
// reference.js `suggest`; this is only the DOM (an ARIA combobox), shared by the Cast pages
// and the Sparks remote. No network: the index is the one the lookup already loaded.
import { suggest } from './reference.js';

/**
 * @param {{ input: HTMLInputElement, list: HTMLElement, hint: HTMLElement,
 *   index: () => any[] | null, onPick?: () => void }} o
 */
export function attachAutocomplete({ input, list, hint, index, onPick }) {
  let items = [];
  let active = -1;
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');
  input.setAttribute('aria-controls', list.id);
  list.setAttribute('role', 'listbox');
  list.hidden = true;

  function close() {
    list.hidden = true;
    list.textContent = '';
    items = [];
    active = -1;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
  }

  function mark() {
    [...list.children].forEach((li, i) => li.setAttribute('aria-selected', String(i === active)));
    if (active >= 0) input.setAttribute('aria-activedescendant', `${list.id}-${active}`);
    else input.removeAttribute('aria-activedescendant');
  }

  function pick(i) {
    const s = items[i];
    if (!s) return;
    input.value = s.fill;
    close();
    input.focus();
    if (onPick) onPick();
  }

  function update() {
    const idx = index();
    if (!idx) { close(); hint.textContent = ''; return; }
    const s = suggest(input.value, idx);
    hint.textContent = s.hint;
    hint.hidden = !s.hint;
    // A single suggestion that is already what is typed is no help.
    items = s.books.filter((b) => b.fill.trim().toLowerCase() !== input.value.trim().toLowerCase());
    list.textContent = '';
    active = -1;
    if (!items.length || document.activeElement !== input) { close(); return; }
    items.forEach((b, i) => {
      const li = document.createElement('li');
      li.id = `${list.id}-${i}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.textContent = b.name;
      // mousedown, so the box keeps the focus.
      li.addEventListener('mousedown', (e) => { e.preventDefault(); pick(i); });
      list.append(li);
    });
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  input.addEventListener('input', update);
  input.addEventListener('focus', update);
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', (e) => {
    if (list.hidden || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); active = (active + 1) % items.length; mark(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = (active + items.length - 1) % items.length; mark(); }
    else if ((e.key === 'Enter' || e.key === 'Tab') && active >= 0) { e.preventDefault(); pick(active); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
  return { update, close };
}
