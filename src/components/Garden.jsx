import React from 'react';

const BUDS = ['#FADE3C', '#CA5EB6', '#F68D11', '#41A3CB', '#EC2224'] // from the logo;

// Drawn standing on the point 0,0
export function Sprout({ i = 0, grow = false }) {
  return (
    <g className={grow ? 'sprout-grow' : undefined}>
      <path d="M0 2C1 -16 -1 -34 0 -58" fill="none" stroke="var(--leaf)" strokeWidth="5" strokeLinecap="round" />
      <path d="M0 -22C-19 -20 -31 -31 -33 -48C-14 -49 -1 -40 0 -22Z" fill="var(--leaf-2)" />
      <path d="M0 -32C2 -48 14 -58 33 -57C32 -39 20 -29 0 -32Z" fill="var(--leaf)" />
      <circle cx="0" cy="-64" r="9" fill={BUDS[i % BUDS.length]} />
    </g>
  );
}

const hillY = (x) => { const t = x / 1200; return 175 * (1 - t) ** 2 + 2 * 95 * t * (1 - t) + 175 * t ** 2; };

export default function Garden({ count }) {
  const n = Math.min(count, 24);
  const gap = n > 1 ? Math.min(74, 370 / (n - 1)) : 0;
  const size = n > 12 ? 0.6 : n > 6 ? 0.8 : 1;
  return (
    <div aria-hidden="true" style={{ alignSelf: 'stretch', margin: 'auto -24px 0', pointerEvents: 'none' }}>
      <svg className="garden" viewBox="0 0 1200 260" preserveAspectRatio="xMidYMax slice">
        <circle cx="770" cy="96" r="44" fill="var(--sun)" />
        <path d="M0 150Q330 40 690 130T1200 100V260H0Z" fill="var(--hill-back)" />
        <path d="M0 175Q600 95 1200 175V260H0Z" fill="var(--hill-front)" />
        {Array.from({ length: n }, (_, i) => {
          const x = 600 + (i - (n - 1) / 2) * gap;
          return <g key={i} transform={`translate(${x} ${hillY(x) + 14 + (i % 2) * 20}) scale(${size})`}><Sprout i={i} grow /></g>;
        })}
      </svg>
    </div>
  );
}
