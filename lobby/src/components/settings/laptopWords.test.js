import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// written-help-4: "queue" is a technical word. The button that throws away
// every waiting label is called what it does, and its question says when NOT to
// press it (a printer that is only off keeps the labels and prints them itself
// once it is on). The help and the setup guide use the same name.
const laptop = readFileSync(join(process.cwd(), 'src/components/settings/laptop.jsx'), 'utf8');

describe('the button that clears waiting labels', () => {
  it('is called Clear waiting labels, not Clear print queue', () => {
    expect(laptop).toContain('>Clear waiting labels</button>');
    expect(laptop).not.toMatch(/Clear print queue/);
  });

  it('asks the question in plain words and says a printer that is only off should not be cleared', () => {
    expect(laptop).toContain('Clear every waiting label on this printer?');
    expect(laptop).toMatch(/If the printer is only off, do not clear/);
    expect(laptop).not.toMatch(/in the queue/);
  });

  it('the setup guide uses the same name', () => {
    const setup = readFileSync(join(process.cwd(), '..', 'printer/docs/SETUP.md'), 'utf8').replace(/\s+/g, ' ');
    expect(setup).toContain('*Clear waiting labels*');
    expect(setup).not.toContain('Clear print queue');
  });
});
