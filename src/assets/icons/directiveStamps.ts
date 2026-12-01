/**
 * 100% original geometric rubber-stamp SVG emblems for State Directives (Meridian 1936).
 * Strictly neutral historical linework — zero prohibited symbols, zero third-party artwork.
 */

const wrapStamp = (inner: string, accent = '#2B2520'): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 28" width="28" height="28" fill="none" stroke="${accent}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">` +
  `<circle cx="14" cy="14" r="12.2" stroke-opacity="0.34" stroke-dasharray="2.4 1.6"/>` +
  `${inner}</svg>`;

const STAMP_INNER: Record<string, string> = {
  gear: `<circle cx="14" cy="14" r="4"/><path d="M14 6.5v2.2M14 19.3v2.2M6.5 14h2.2M19.3 14h2.2M8.7 8.7l1.6 1.6M17.7 17.7l1.6 1.6M19.3 8.7l-1.6 1.6M10.3 17.7l-1.6 1.6"/>`,
  oil: `<path d="M14 6.8c2.8 3.6 4.8 6.4 4.8 9a4.8 4.8 0 0 1-9.6 0c0-2.6 2-5.4 4.8-9Z"/><path d="M12.2 16.4a2.2 2.2 0 0 0 2 1.8"/>`,
  rail: `<path d="M9.5 7.5 8 20.5M18.5 7.5 20 20.5M9.1 10.5h9.8M8.7 14h10.6M8.3 17.5h11.4"/>`,
  steel: `<path d="M7.5 19.5h13M9.5 19.5v-6l4.5-4.5 4.5 4.5v6"/><path d="M12 19.5v-4.2h4v4.2"/>`,
  dock: `<path d="M8.5 18.5h11l1.5-4h-14l1.5 4Z"/><path d="M14 7.5v7M14 9l4.5 2.5"/>`,
  lab: `<path d="M11.5 7.5h5M12.5 7.5v4.5l-4.2 6.8a1.2 1.2 0 0 0 1 1.8h9.4a1.2 1.2 0 0 0 1-1.8L15.5 12V7.5"/><path d="M10.4 16.5h7.2"/>`,
  tank: `<rect x="7" y="14.5" width="14" height="4.5" rx="2.2"/><path d="M10.5 14.5v-3h6v3M16.5 12.6h5"/>`,
  rifle: `<path d="M7 19.5 19.5 7M16.8 9.7l2.5 2.5M9.5 17l-1.8 1.8M11.5 15l2 2"/>`,
  artillery: `<circle cx="11.5" cy="17.5" r="2.8"/><path d="M13.8 16 21 9.5M8.8 18.8 6.5 20.2"/>`,
  wing: `<path d="M6.5 14.5h15M14 8v12M11 19l3-1.2 3 1.2"/>`,
  anchor: `<circle cx="14" cy="8.5" r="1.6"/><path d="M14 10.2v10M10.2 12.8h7.6M8.5 16.5a5.5 5.5 0 0 0 11 0"/>`,
  fort: `<path d="M7.5 20v-9h2.5v2h2.5v-2H15.5v2H18v-2h2.5v9Z"/><path d="M12.2 20v-4h3.6v4"/>`,
  radar: `<path d="M10 19.5h8M14 19.5v-3.5M9.5 10.5a6.5 6.5 0 0 0 9 5.8"/><path d="M15.2 10.8a3.2 3.2 0 0 1 2.2 2.2M17 8.5a5.8 5.8 0 0 1 3 3"/>`,
  march: `<path d="M7.5 19.5 12 10.5l4 5 4.5-7.5"/><path d="M17.5 8h3v3"/>`,
  eagle: `<path d="M7 12.5 14 9l7 3.5-3.2 1.8 1.2 4.2-5-2-5 2 1.2-4.2Z"/>`,
  treaty: `<rect x="8.5" y="7.5" width="11" height="13" rx="1"/><path d="M11 11h6M11 14h6M11 17h3.5"/>`,
  shield: `<path d="M14 7.2 20 9.6v4.6c0 3.6-2.5 5.9-6 7.1-3.5-1.2-6-3.5-6-7.1V9.6Z"/><path d="M14 10.5v7"/>`,
  sword: `<path d="M8.5 19.5 19.5 8.5M14.5 9.5l4 4M9.5 15.5l3 3"/>`,
  crown: `<path d="M7.5 18.5h13l1-7.5-4 3-3.5-5-3.5 5-4-3Z"/>`,
  star: `<polygon points="14,7.2 16,11.6 20.8,12.1 17.2,15.3 18.2,20 14,17.5 9.8,20 10.8,15.3 7.2,12.1 12,11.6"/>`,
};

export function getDirectiveStampSvg(icon: string, accent = '#2B2520'): string {
  const inner = STAMP_INNER[icon] ?? STAMP_INNER.treaty!;
  return wrapStamp(inner, accent);
}

export function getDirectiveStampDataUri(icon: string, accent = '#2B2520'): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(getDirectiveStampSvg(icon, accent))}`;
}

export const ALL_STAMP_ICONS = Object.keys(STAMP_INNER);
