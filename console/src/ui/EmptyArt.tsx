// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The empty-state picture: a soft blue glow with halftone dots, dotted orbits, a glowing hub with the subject's icon and five
// outlined badges round it, the first filled blue with a halo. No panel of its own: it sits on the card and takes the theme's
// text colour, so it reads in light and dark; still under reduced motion.
import { type ReactNode, useId, useMemo } from 'react';
import type { IconType } from 'react-icons';
import {
  PiAppWindow, PiBuildings, PiChartBar, PiCheck, PiClipboardText, PiClock, PiCreditCard, PiDatabase, PiEnvelopeSimple, PiFileText,
  PiFolderSimple, PiHardDrives, PiKey, PiLightning, PiLink, PiMagnifyingGlass, PiPlugsConnected, PiPulse, PiReceipt, PiRobot,
  PiShieldCheck, PiSlidersHorizontal, PiTag, PiTray, PiTreeStructure, PiUsers,
} from 'react-icons/pi';

// What is empty: the hub's icon and the five badges round it
const SCENES: Record<string, [IconType, IconType[]]> = {
  tenants: [PiBuildings, [PiUsers, PiTreeStructure, PiCreditCard, PiKey, PiCheck]],
  orgs: [PiTreeStructure, [PiBuildings, PiUsers, PiTag, PiDatabase, PiCheck]],
  users: [PiUsers, [PiKey, PiEnvelopeSimple, PiBuildings, PiShieldCheck, PiClock]],
  agents: [PiRobot, [PiKey, PiClock, PiDatabase, PiMagnifyingGlass, PiLightning]],
  gateways: [PiHardDrives, [PiPlugsConnected, PiKey, PiPulse, PiShieldCheck, PiLink]],
  audit: [PiClipboardText, [PiUsers, PiClock, PiShieldCheck, PiFileText, PiCheck]],
  usage: [PiChartBar, [PiPulse, PiMagnifyingGlass, PiDatabase, PiFileText, PiClock]],
  billing: [PiCreditCard, [PiReceipt, PiTag, PiCheck, PiClock, PiBuildings]],
  invoices: [PiReceipt, [PiCreditCard, PiFileText, PiCheck, PiClock, PiEnvelopeSimple]],
  plans: [PiTag, [PiCreditCard, PiCheck, PiLightning, PiDatabase, PiUsers]],
  modules: [PiPlugsConnected, [PiAppWindow, PiCheck, PiDatabase, PiLink, PiLightning]],
  overrides: [PiSlidersHorizontal, [PiTreeStructure, PiCheck, PiLightning, PiTag, PiShieldCheck]],
  mail: [PiEnvelopeSimple, [PiUsers, PiCheck, PiClock, PiLink, PiFileText]],
  noMatches: [PiMagnifyingGlass, [PiFileText, PiFolderSimple, PiDatabase, PiClipboardText, PiLightning]],
  generic: [PiTray, [PiMagnifyingGlass, PiFileText, PiDatabase, PiClipboardText, PiFolderSimple]],
};

const W = 360, H = 300, CX = 180, CY = 150;
// angle, orbit radius, diameter: uneven on purpose, like a composed scene
const SPOTS: [number, number, number][] = [[-90, 108, 44], [-162, 106, 36], [-22, 114, 38], [58, 106, 31], [124, 110, 42]];

// A seeded random, so a scene draws the same dots on every render
const seeded = (seed: number) => {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};
const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483646, 7) + 1;

function Field({ seed }: { seed: number }) {
  return useMemo(() => {
    const rnd = seeded(seed);
    const dots: ReactNode[] = [];
    for (let gx = 0; gx < W; gx += 7) {
      for (let gy = 0; gy < H; gy += 7) {
        const d = Math.hypot((gx - CX) / 150, (gy - CY) / 125);
        if (d > 1 || d < 0.38) continue;
        const k = (1 - d) ** 1.4;
        if (rnd() > 0.35 + k * 0.7) continue;
        dots.push(<circle key={`${gx}-${gy}`} className="ea-dot" cx={gx} cy={gy} r={(0.5 + k * 1.15 * (0.6 + rnd() * 0.6)).toFixed(2)} opacity={(0.25 + k * 0.75).toFixed(2)} />);
      }
    }
    const specks = Array.from({ length: 34 }, (_, i) => {
      const a = rnd() * 6.283, r = 70 + rnd() * 120, white = rnd() > 0.55;
      return <circle key={i} className={`${white ? 'ea-white' : 'ea-dot'} ea-twinkle`} style={{ animationDelay: `${(rnd() * 4.5).toFixed(2)}s` }}
        cx={(CX + Math.cos(a) * r * 1.2).toFixed(1)} cy={(CY + Math.sin(a) * r * 0.9).toFixed(1)} r={(0.5 + rnd() * 1.1).toFixed(1)} />;
    });
    return <><g className="ea-field">{dots}</g>{specks}</>;
  }, [seed]);
}

/** The picture of an empty list; `art` names what is empty (tenants, users, audit and so on), anything else is generic. */
export function EmptyArt({ art = 'generic' }: { art?: string }) {
  const u = useId().replace(/:/g, '');
  const [Hub, sats] = SCENES[art] ?? SCENES.generic;
  return (
    <svg className="empty-art" viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={`${u}-glow`}><stop offset="0" stopColor="#4f86f7" stopOpacity=".22" /><stop offset=".55" stopColor="#4f86f7" stopOpacity=".06" /><stop offset="1" stopColor="#4f86f7" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${u}-hub`} x1=".15" y1="0" x2=".85" y2="1"><stop offset="0" stopColor="#7aa6ff" /><stop offset="1" stopColor="#3f6fe0" /></linearGradient>
        <radialGradient id={`${u}-shine`} cx=".35" cy=".25" r=".7"><stop offset="0" stopColor="#fff" stopOpacity=".30" /><stop offset=".7" stopColor="#fff" stopOpacity="0" /></radialGradient>
      </defs>
      <ellipse cx={CX} cy={CY} rx="170" ry="140" fill={`url(#${u}-glow)`} />
      <Field seed={hash(art)} />
      <g className="ea-ring-a"><circle className="ea-ring ea-r1" cx={CX} cy={CY} r="108" /></g>
      <g className="ea-ring-b"><circle className="ea-ring ea-r2" cx={CX} cy={CY} r="78" /><circle className="ea-ring ea-r2" cx={CX} cy={CY} r="148" /></g>
      <g className="ea-orbit">
        {sats.map((Icon, k) => {
          const [deg, rad, d] = SPOTS[k];
          const a = (deg * Math.PI) / 180, r = d / 2, box = d * 0.46, main = k === 0;
          return (
            <g key={k} transform={`translate(${(CX + Math.cos(a) * rad).toFixed(1)} ${(CY + Math.sin(a) * rad).toFixed(1)})`}>
              <g className="ea-counter">
                {main && <circle className="ea-halo" r={r + 6} />}
                <circle className={main ? 'ea-sat-main' : 'ea-sat'} r={r} />
                <Icon x={-box / 2} y={-box / 2} size={box} className={main ? 'ea-icon-main' : 'ea-icon'} />
              </g>
            </g>
          );
        })}
      </g>
      <g className="ea-hub">
        <circle cx={CX} cy={CY} r="50" fill={`url(#${u}-hub)`} style={{ filter: 'drop-shadow(0 6px 22px rgba(79,134,247,.55))' }} />
        <circle cx={CX} cy={CY} r="50" fill={`url(#${u}-shine)`} />
        <circle cx={CX} cy={CY} r="41" fill="none" stroke="#fff" strokeOpacity=".32" strokeWidth="1" />
        <Hub x={CX - 17} y={CY - 17} size={34} className="ea-icon-main" />
      </g>
    </svg>
  );
}
