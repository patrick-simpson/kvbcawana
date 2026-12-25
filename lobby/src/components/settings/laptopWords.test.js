import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// written-help-4: "queue" is a technical word. The button that throws away
// every waiting label is called what it does, and its question says when NOT to
// press it (a printer that is only off should be turned on first
// and waited for). The help and the setup guide use the same name.
const laptop = readFileSync(join(process.cwd(), 'src/components/settings/laptop.jsx'), 'utf8');

describe('the button that clears waiting labels', () => {
  it('is called Clear waiting labels, not Clear print queue', () => {
    expect(laptop).toContain('>Clear waiting labels</button>');
    expect(laptop).not.toMatch(/Clear print queue/);
  });

  it('asks the question in plain words and says a printer that is only off should not be cleared', () => {
    expect(laptop).toContain('Clear every waiting label on this printer?');
    expect(laptop).toMatch(/If the printer is only off, turn it on and wait before you clear/);
    expect(laptop).not.toMatch(/in the queue/);
  });

  it('the setup guide uses the same name', () => {
    const setup = readFileSync(join(process.cwd(), '..', 'printer/docs/SETUP.md'), 'utf8').replace(/\s+/g, ' ');
    expect(setup).toContain('*Clear waiting labels*');
    expect(setup).not.toContain('Clear print queue');
  });
});

// safety-1: with Smart App Control on, an unsigned installer has no Run anyway
// button. The two places that explain the blue screen say what to do next.
describe('the install words cover a missing Run anyway button', () => {
  const places = {
    'the settings page': join(process.cwd(), 'src/components/settings/sections/SetupSection.jsx'),
    'TROUBLESHOOTING': join(process.cwd(), '..', 'printer/TROUBLESHOOTING.md'),
    'the install guide': join(process.cwd(), '..', 'printer/components/InstallGuide.tsx'),
  };
  for (const [name, file] of Object.entries(places)) {
    it(name, () => {
      const text = readFileSync(file, 'utf8').replace(/<[^>]+>/g, '').replace(/\*\*/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
      expect(text).toMatch(/Smart App Control/);
      expect(text).toMatch(/Smart App Control settings, choose Off/);
      expect(text).toMatch(/Ask a director first/);
      // words-4: the cause is not proven, so the volunteer words say probably, and carry no note to the owner
      expect(text).toMatch(/Smart App Control is probably blocking/);
      expect(text).not.toMatch(/Unproven|Try it before a club night/);
    });
  }
});
