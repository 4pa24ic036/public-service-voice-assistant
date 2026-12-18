import { useId } from 'react';

/**
 * JanVaani brand mark: a speech-bubble ring with a voice waveform and a
 * rising sun dot — "voice of the people" for public services.
 */
export default function Logo({ size = 40, withText = true, compact = false }) {
  const uid = useId().replace(/:/g, '');
  const gradId = `jv-grad-${uid}`;
  const glowId = `jv-glow-${uid}`;

  return (
    <span className={`brand ${compact ? 'brand--compact' : ''}`}>
      <svg
        className="brand__mark"
        width={size}
        height={size}
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="4" y1="4" x2="44" y2="44" gradientUnits="userSpaceOnUse">
            <stop stopColor="#60a5fa" />
            <stop offset="0.55" stopColor="#818cf8" />
            <stop offset="1" stopColor="#a855f7" />
          </linearGradient>
          <radialGradient id={glowId} cx="0.3" cy="0.25" r="0.9">
            <stop stopColor="#ffffff" stopOpacity="0.55" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect x="2" y="2" width="44" height="44" rx="14" fill={`url(#${gradId})`} />
        <rect x="2" y="2" width="44" height="44" rx="14" fill={`url(#${glowId})`} />
        <rect x="2.75" y="2.75" width="42.5" height="42.5" rx="13.25" stroke="white" strokeOpacity="0.28" strokeWidth="1.5" />
        {/* speech bubble */}
        <path
          d="M13.5 15.5h21a4.5 4.5 0 0 1 4.5 4.5v9.5a4.5 4.5 0 0 1-4.5 4.5H24.2l-6.6 5.2a.8.8 0 0 1-1.3-.63V34.2a4.5 4.5 0 0 1-2.8-4.2V20a4.5 4.5 0 0 1 4.5-4.5Z"
          fill="white"
          fillOpacity="0.16"
          stroke="white"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        {/* voice waveform */}
        <path d="M17.5 25.2v-1.4" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M21.5 25.2v-5.4" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M25.5 25.2v-8" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        <path d="M29.5 25.2v-4.4" stroke="white" strokeWidth="2.6" strokeLinecap="round" />
        <circle cx="34.5" cy="14" r="3.4" fill="#fbbf24" stroke="white" strokeWidth="1.6" />
      </svg>
      {withText && (
        <span className="brand__text">
          <span className="brand__name">
            Jan<span>Vaani</span>
            <span className="brand__ai">AI</span>
          </span>
          {!compact && <span className="brand__sub">Voice of Public Services</span>}
        </span>
      )}
    </span>
  );
}
