import React, { useEffect, useState } from 'react';
import { Footer, Header } from './components/home/Chrome';
import { IconSprite } from './components/home/Icons';
import { Night, NightClock, useNightOver, useNightTime } from './components/home/Night';
import { Reel } from './components/home/Reel';

/*
 * The home page of awana.kvbchurch.org (owner, 2026-10-16): a showcase that
 * plays ONE club night on the real screens (CLAUDE.md, "Public website").
 *
 *   #reel    the film, first (owner, 2026-10-16: "get the video to the top")
 *   #top     the opening: the time, and what this is
 *   #night   the night (components/home/Night.tsx): #welcome, #doors (#phone,
 *            #labels, #lobby), #opening, #projector, #journey
 *            (#remote), #pickup (#app)
 *   #end     8:00: that's a club night, and the Lights out switch
 *   footer   the practical links, quietly
 *
 * /help keeps the install guide and the FAQ; index.html sends old /#install,
 * /#how-it-works and /#faq links there.
 */

/** The time of night, always in sight: big at the opening, a chip after, gone once the big 8:00 is up. */
const Clock: React.FC = () => {
  const { hm, ampm } = useNightTime();
  const [night, setNight] = useState(false);
  const [ended, setEnded] = useState(false);
  useEffect(() => {
    // Only while the night itself is on screen, and until the last scene, which has its
    // own big 8:00, comes up to where the chip would sit on its words.
    const nightEl = document.getElementById('night');
    const end = document.getElementById('end');
    if (!nightEl || !end || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([e]) => setNight(e.isIntersecting));
    const last = new IntersectionObserver(([e]) => setEnded(e.isIntersecting || e.boundingClientRect.top < 0), { rootMargin: '0px 0px -40% 0px' });
    io.observe(nightEl);
    last.observe(end);
    return () => { io.disconnect(); last.disconnect(); };
  }, []);
  const shown = night && !ended;
  return (
    <p className={`kv-clock${shown ? ' is-shown' : ''}`} aria-hidden="true">
      <span className="kv-clock__day">Wed</span>
      <span className="kv-clock__hm">{hm}</span>
      <span className="kv-clock__ampm">{ampm}</span>
    </p>
  );
};

/** The evening's program, as the printed sheet on the welcome table has it. */
const PROGRAM: [string, string, string][] = [
  ['5:45', 'Welcome in', '#welcome'],
  ['5:50', 'Doors open', '#doors'],
  ['6:00', 'The opening', '#opening'],
  ['6:05', 'Game time', '#projector'],
  ['6:30', 'Journey', '#journey'],
  ['7:30', 'Pickup', '#pickup'],
  ['8:00', 'Lights out', '#end'],
];

const Opening: React.FC = () => {
  const { hm } = useNightTime();
  return (
    <section id="top" className="kv-open" aria-labelledby="open-title">
      <div className="kv-wrap kv-open__inner">
        <p className="kv-open__kicker">Wednesday night · Kennebec Valley Baptist Church</p>
        <p className="kv-open__clock" aria-hidden="true"><span>{hm}</span><small>PM</small></p>
        <h1 className="kv-open__title" id="open-title">One club night, on the real screens.</h1>
        <p className="kv-open__line">
          Every screen below is the software our Awana<sup>®</sup> club runs on, playing a made-up night. Scroll to
          start it; tap a name when the doors open.
        </p>
        <a className="kv-open__go" href="#welcome">Start the night</a>
        <nav className="kv-program" aria-label="Tonight">
          <p className="kv-program__head">Tonight</p>
          <ol className="kv-program__list">
            {PROGRAM.map(([t, what, href]) => (
              <li key={href}><a href={href}><span className="kv-program__t">{t}</span><span className="kv-program__what">{what}</span></a></li>
            ))}
          </ol>
        </nav>
      </div>
    </section>
  );
};

/**
 * Past 8:00 a switch appears (the owner's easter egg): Lights out puts the whole
 * page in the dark except the Journey room's screen, and a mop crosses the floor.
 */
const LightsOut: React.FC = () => {
  const [off, setOff] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle('is-lights-out', off);
    return () => document.documentElement.classList.remove('is-lights-out');
  }, [off]);
  return (
    <div className="kv-lights">
      <button type="button" className={`kv-switch${off ? ' is-off' : ''}`} aria-pressed={off} onClick={() => setOff((v) => !v)}>
        <span className="kv-switch__plate" aria-hidden="true"><span className="kv-switch__toggle" /></span>
        <span className="kv-switch__word">{off ? 'Lights on' : 'Lights out'}</span>
      </button>
      <p className="kv-lights__note" aria-live="polite">{off ? 'Somebody left the Journey PC on again.' : ''}</p>
    </div>
  );
};

/** The film, first: ninety seconds, every screen at once. */
const Film: React.FC = () => (
  <section id="reel" className="kv-film" aria-label="The film: one club night in ninety seconds">
    <div className="kv-wrap"><Reel /></div>
  </section>
);

const Finale: React.FC = () => {
  const ref = useNightOver();
  return (
    <section ref={ref} id="end" className="kv-finale" aria-labelledby="finale-title">
      <div className="kv-wrap">
        <p className="kv-scene__time" aria-hidden="true"><span>8:00</span><small>PM</small></p>
        <h2 className="kv-finale__title" id="finale-title">That's a club night.</h2>
        <p className="kv-finale__line">The last car pulls out. Somebody should get the lights.</p>
        <LightsOut />
      </div>
    </section>
  );
};

const App: React.FC = () => (
  <NightClock>
    <a className="kv-skip" href="#main">Skip to the content</a>
    <IconSprite />
    <Header page="home" />
    <Clock />
    <main id="main">
      <Film />
      <Opening />
      <Night />
      <Finale />
    </main>
    <Footer />
  </NightClock>
);

export default App;
