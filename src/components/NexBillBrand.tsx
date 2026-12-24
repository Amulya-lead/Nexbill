import React, { useId } from 'react';

interface NexBillLogoProps {
  variant?: 'full' | 'compact' | 'icon';
  theme?: 'light' | 'dark';
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

/**
 * Signature NexBill brand mark matching the visual reference:
 * - Deep navy shopping cart holding a crisp white 'N'
 * - Burnt orange handle, speed streaks, and crown arc
 * - Editorial wordmark in white/navy + burnt orange (#bf430a / #f07c3e)
 */
export const NexBillBrand: React.FC<NexBillLogoProps> = ({
  variant = 'full',
  theme = 'light',
  size = 'md',
  className = '',
}) => {
  const uid = useId().replace(/:/g, '');
  const dims =
    size === 'lg'
      ? { icon: 48, text: 'text-[1.6rem]', sub: 'text-[9px]' }
      : size === 'sm'
        ? { icon: 28, text: 'text-[1.02rem]', sub: 'text-[8px]' }
        : { icon: 36, text: 'text-[1.28rem]', sub: 'text-[9px]' };

  const orangeGradId = `nb-orange-${uid}`;
  const blueGradId = `nb-blue-${uid}`;
  const arcGradId = `nb-arc-${uid}`;

  return (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={dims.icon}
        height={dims.icon}
        viewBox="0 0 96 84"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="NexBill Emblem"
        className="shrink-0"
      >
        <defs>
          <linearGradient id={orangeGradId} x1="4" y1="20" x2="48" y2="56" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#EB7A24" />
            <stop offset="55%" stopColor="#CE4B0D" />
            <stop offset="100%" stopColor="#A63706" />
          </linearGradient>
          <linearGradient id={blueGradId} x1="26" y1="24" x2="88" y2="62" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#071633" />
            <stop offset="58%" stopColor="#0E347C" />
            <stop offset="100%" stopColor="#1657C0" />
          </linearGradient>
          <linearGradient id={arcGradId} x1="16" y1="18" x2="78" y2="8" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A83807" />
            <stop offset="55%" stopColor="#D65314" />
            <stop offset="100%" stopColor="#EE8B34" />
          </linearGradient>
        </defs>

        {/* Speed Motion Streaks */}
        <rect x="5" y="32.5" width="15" height="5" rx="2.5" fill={`url(#${orangeGradId})`} />
        <rect x="2" y="42.5" width="20" height="5" rx="2.5" fill={`url(#${orangeGradId})`} />
        <rect x="8" y="52.5" width="15" height="5" rx="2.5" fill={`url(#${orangeGradId})`} />

        {/* Cart Handle */}
        <path
          d="M14 19.5H27.5C30.2 19.5 32.6 21.2 33.4 23.8L38.5 39H31L26.8 25.8H14C12.2 25.8 10.8 24.4 10.8 22.65C10.8 20.9 12.2 19.5 14 19.5Z"
          fill={`url(#${orangeGradId})`}
        />

        {/* Cart Basket */}
        <path
          d="M27.5 28.5C27.1 26.8 28.4 25.2 30.1 25.2H82.6C85.5 25.2 87.6 28 86.7 30.8L78.4 56.6C77.5 59.4 74.9 61.3 72 61.3H36.6C33.8 61.3 31.4 59.4 30.7 56.6L27.5 28.5Z"
          fill={`url(#${blueGradId})`}
        />

        {/* Subtle Inner Highlight */}
        <path
          d="M32 28.2H81.6C83.1 28.2 84.1 29.6 83.7 31L79.5 44C69 37 52 34 32.5 35.5L32 28.2Z"
          fill="#6BA8F2"
          opacity="0.16"
        />

        {/* Bold Stylized 'N' Inside Cart */}
        <path
          d="M40.5 54.5L45.3 32.8H52.2L58.7 45.2L61.4 32.8H68.1L63.3 54.5H56.6L49.9 41.8L47.2 54.5H40.5Z"
          fill="#FFFFFF"
        />

        {/* Wheels */}
        <circle cx="42" cy="70.5" r="5.5" fill="#071633" />
        <circle cx="42" cy="70.5" r="2" fill="#3B76DF" opacity="0.7" />
        <circle cx="70" cy="70.5" r="5.5" fill="#071633" />
        <circle cx="70" cy="70.5" r="2" fill="#3B76DF" opacity="0.7" />

        {/* Subtle Crown Arc */}
        {variant !== 'compact' && (
          <path
            d="M34 15.5C47 6.8 67 6.3 80 13.5"
            stroke={`url(#${arcGradId})`}
            strokeWidth="3"
            strokeLinecap="round"
          />
        )}
      </svg>

      {variant !== 'icon' && (
        <div className="flex flex-col leading-none">
          <div className={`font-display font-bold tracking-[-0.03em] flex items-baseline ${dims.text}`}>
            <span className={theme === 'dark' ? 'text-white' : 'text-[#071226]'}>Nex</span>
            <span className={theme === 'dark' ? 'text-[#f07c3e]' : 'text-[#bf430a]'}>Bill</span>
          </div>
          {variant === 'full' && (
            <span
              className={`${dims.sub} font-semibold uppercase tracking-[0.22em] mt-0.5 ${
                theme === 'dark' ? 'text-[#8ba0c4]' : 'text-[#6c7b93]'
              }`}
            >
              Retail OS
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const RETAIL_PROVERBS = [
  {
    quote: 'Calm counters build loyal crowds; honest ledgers build lasting empires.',
    attribution: 'Principle of Craft',
  },
  {
    quote: 'Let the wires sleep if they must — a true merchant never pauses the till.',
    attribution: 'Principle of Continuity',
  },
  {
    quote: 'Precision at checkout; serenity when the shutters close.',
    attribution: 'Principle of Clarity',
  },
  {
    quote: 'Count every rupee with grace; steward every shelf with foresight.',
    attribution: 'Principle of Stewardship',
  },
] as const;
