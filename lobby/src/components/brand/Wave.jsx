import { useId } from 'react';
import { M } from '../../lib/motion.jsx';
import { SHAPES } from '../../lib/brand.js';

/** The wave's top edge alone: its outline up to where it turns down the side. */
const CREST = SHAPES.wave.d.slice(0, SHAPES.wave.d.indexOf('L'));

/**
 * The catalog's club wave: the S-curved color field that rises from the
 * bottom of every club opener page (p.63) and carries the club's name. It
 * stretches to whatever box it is given (preserveAspectRatio="none"), so
 * size and position it with CSS; `flip` mirrors it so two layers can cross.
 *
 * It is an M.div, so callers animate it with ordinary framer-motion props
 * (initial / animate / exit / transition) and it still freezes under
 * ?lowPower=1. Keep the LAST keyframe the resting position: that is the
 * frame the Pi Zero embed shows.
 *
 * `crest` draws a line of that color along the wave's top edge, for a wave
 * whose own color is close to what is behind it. With `crestFrom` (0 to 1
 * across the wave) the line fades in there instead of starting at the left.
 *
 * @param {{ color: string, crest?: string | null, crestFrom?: number, flip?: boolean, className?: string } & Record<string, any>} props
 */
export default function Wave({ color, crest = null, crestFrom = 0, flip = false, className = '', ...motionProps }) {
  const fade = useId();
  return (
    <M.div className={`brand-wave ${className}`.trim()} aria-hidden="true" {...motionProps}>
      <svg
        viewBox={SHAPES.wave.viewBox}
        preserveAspectRatio="none"
        style={flip ? { transform: 'scaleX(-1)' } : undefined}
        focusable="false"
      >
        <path d={SHAPES.wave.d} fill={color} />
        {crest && crestFrom > 0 && (
          <linearGradient id={fade}>
            <stop offset={crestFrom} style={{ stopColor: crest, stopOpacity: 0 }} />
            <stop offset={crestFrom + 0.015} style={{ stopColor: crest }} />
          </linearGradient>
        )}
        {crest && <path className="brand-wave__crest" d={CREST} fill="none" stroke={crestFrom > 0 ? `url(#${fade})` : crest} />}
      </svg>
    </M.div>
  );
}
