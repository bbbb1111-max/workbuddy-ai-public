import React from 'react';

interface MascotBuddyProps {
  active?: boolean;
  onClick?: () => void;
}

/**
 * 悬浮在输入框右上角的萌系 AI 机器人助手（对应截图右下角吉祥物）
 */
export const MascotBuddy: React.FC<MascotBuddyProps> = ({ active = false, onClick }) => {
  return (
    <button
      type="button"
      onClick={onClick}
      title={active ? 'WorkBuddy 正在深度思考与构建...' : 'WorkBuddy AI 助理随时待命'}
      className="group relative flex items-center justify-center w-14 h-14 select-none cursor-pointer focus:outline-none transition-transform duration-150 active:scale-[0.96]"
    >
      {/* Subtle ambient glow when active */}
      <span
        className={`pointer-events-none absolute inset-1 rounded-full blur-md transition-opacity duration-300 ${
          active ? 'bg-amber-400/25 opacity-100 animate-pulse-glow' : 'bg-indigo-400/10 opacity-0 group-hover:opacity-100'
        }`}
      />
      <svg
        viewBox="0 0 80 80"
        className={`relative w-13 h-13 drop-shadow-[0_6px_14px_rgba(0,0,0,0.55)] ${
          active ? 'animate-buddy-float' : 'group-hover:-translate-y-0.5 transition-transform duration-200'
        }`}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id="buddyShell" x1="16" y1="14" x2="64" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#52525b" />
            <stop offset="45%" stopColor="#2e2e36" />
            <stop offset="100%" stopColor="#1c1c22" />
          </linearGradient>
          <linearGradient id="buddyScreen" x1="22" y1="24" x2="58" y2="52" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#18181f" />
            <stop offset="100%" stopColor="#0d0d12" />
          </linearGradient>
          <linearGradient id="buddyGold" x1="28" y1="32" x2="52" y2="44" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#fde68a" />
            <stop offset="100%" stopColor="#f59e0b" />
          </linearGradient>
        </defs>

        {/* Cat-like robot ears / antennae */}
        <path d="M22 25 L19 15 Q20 12 24 14 L31 21 Z" fill="url(#buddyShell)" stroke="#71717a" strokeWidth="1.2" />
        <path d="M58 25 L61 15 Q60 12 56 14 L49 21 Z" fill="url(#buddyShell)" stroke="#71717a" strokeWidth="1.2" />

        {/* Side earpieces */}
        <rect x="12" y="34" width="6" height="14" rx="3" fill="#3f3f46" stroke="#71717a" strokeWidth="1" />
        <rect x="62" y="34" width="6" height="14" rx="3" fill="#3f3f46" stroke="#71717a" strokeWidth="1" />

        {/* Head shell */}
        <rect x="17" y="20" width="46" height="38" rx="16" fill="url(#buddyShell)" stroke="#71717a" strokeWidth="1.4" />

        {/* Glossy visor */}
        <rect x="23" y="27" width="34" height="23" rx="10" fill="url(#buddyScreen)" stroke="#3f3f46" strokeWidth="1" />

        {/* Happy glowing eyes */}
        <path
          d={active ? 'M30 39 Q33.5 34.5 37 39' : 'M30 39.5 Q33.5 35.5 37 39.5'}
          stroke="url(#buddyGold)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <path
          d={active ? 'M43 39 Q46.5 34.5 50 39' : 'M43 39.5 Q46.5 35.5 50 39.5'}
          stroke="url(#buddyGold)"
          strokeWidth="2.8"
          strokeLinecap="round"
        />

        {/* Subtle cheeks */}
        <circle cx="28" cy="43" r="1.8" fill="#fbbf24" opacity="0.4" />
        <circle cx="52" cy="43" r="1.8" fill="#fbbf24" opacity="0.4" />

        {/* Cute torso & little hands resting on composer */}
        <rect x="25" y="57" width="30" height="14" rx="7" fill="url(#buddyShell)" stroke="#52525b" strokeWidth="1.2" />
        <ellipse cx="24" cy="67" rx="5.5" ry="3.8" fill="#d4a359" />
        <ellipse cx="56" cy="67" rx="5.5" ry="3.8" fill="#d4a359" />
      </svg>
    </button>
  );
};
