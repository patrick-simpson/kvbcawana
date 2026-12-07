import React from 'react';
import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { BackwardsContext } from '../../hooks/useBackwards.js';
import { backwardsText } from '../../../../shared/backwards.js';
import { ScoreFinale } from './ScoreFinale.jsx';

// Backwards Night (owner 2026-11-23): the flat winner screen spells its headline
// backwards, the same way the winner film does (FinaleFilm).
const SCORES = { blue: 3, red: 7, yellow: 2, green: 5, boys: 0, girls: 0, leaders: 0, kids: 0 };

describe('ScoreFinale on Backwards Night', () => {
  it('spells the winner headline backwards', () => {
    const { container } = render(
      <BackwardsContext.Provider value>
        <ScoreFinale club="sparks" scores={SCORES} still />
      </BackwardsContext.Provider>,
    );
    expect(container.textContent).toContain(backwardsText('RED WINS!'));
    expect(container.textContent).not.toContain('RED WINS!');
  });

  it('keeps the headline the right way round on an ordinary night', () => {
    const { container } = render(<ScoreFinale club="sparks" scores={SCORES} still />);
    expect(container.textContent).toContain('RED WINS!');
  });
});
