import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import WordingHelp, { countWords } from './WordingHelp.jsx';

describe('WordingHelp', () => {
  it('counts letters and says when it is too long', () => {
    expect(countWords('Pickup at the gym', 200)).toEqual({ text: '17 / 200', over: false });
    expect(countWords('x'.repeat(201), 200)).toEqual({ text: '201 / 200', over: true });
  });

  it('asks for a shorter way when over, shows the suggestions, and a tap uses one', async () => {
    const ask = vi.fn(async () => ({ ok: true, body: { suggestions: ['Pickup is at the gym doors tonight.', 'Tonight: pick up at the gym.'] }, message: '' }));
    const onPick = vi.fn();
    render(<WordingHelp kind="notice" value={'x'.repeat(210)} max={200} onPick={onPick} ask={ask} />);
    expect(screen.getByText(/Too long: 210 \/ 200/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Suggest a shorter way' })); });
    expect(ask).toHaveBeenCalledWith({ kind: 'notice', text: 'x'.repeat(210), max: 200, context: {} });
    fireEvent.click(screen.getByText('Tonight: pick up at the gym.'));
    expect(onPick).toHaveBeenCalledWith('Tonight: pick up at the gym.');
  });

  it('says why when the service refuses', async () => {
    const ask = async () => ({ ok: false, body: null, message: 'That is all the suggestions for today. Try again tomorrow.' });
    render(<WordingHelp kind="notice" value="Hello" max={200} onPick={() => {}} ask={ask} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Suggest wording' })); });
    expect(screen.getByText(/all the suggestions for today/)).toBeTruthy();
  });
});
