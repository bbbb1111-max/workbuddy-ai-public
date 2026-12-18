import React from 'react';
import type { ModelFamily } from '../types';

export const ModelFamilyIcon: React.FC<{
  family?: ModelFamily;
  className?: string;
}> = ({ family = 'custom', className = 'w-4 h-4' }) => {
  switch (family) {
    case 'balanced':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <circle cx="9" cy="9" r="6.5" stroke="currentColor" strokeWidth="1.4" />
          <path d="M9 9 L12.4 6.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          <circle cx="9" cy="9" r="1.1" fill="currentColor" />
        </svg>
      );
    case 'extreme':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M5 4.2 H13 L15.5 7.4 L9 14.5 L2.5 7.4 L5 4.2 Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
          <path d="M2.8 7.4 H15.2 M6.6 4.2 L9 14.5 L11.4 4.2" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
        </svg>
      );
    case 'hy':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M9 2.6 A6.4 6.4 0 0 1 15.1 7.2 C13.5 5.4 10.6 5.5 9.2 7.5 C7.8 9.6 5 10.2 3.1 8.5 A6.4 6.4 0 0 1 9 2.6 Z"
            fill="currentColor"
            opacity="0.92"
          />
          <path
            d="M9 15.4 A6.4 6.4 0 0 1 2.9 10.8 C4.5 12.6 7.4 12.5 8.8 10.5 C10.2 8.4 13 7.8 14.9 9.5 A6.4 6.4 0 0 1 9 15.4 Z"
            fill="currentColor"
            opacity="0.55"
          />
        </svg>
      );
    case 'deepseek':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M3.2 10.2 C3.2 6.8 6.4 4.5 10.2 5.2 C12.4 5.6 14 7.1 14.4 8.6 C15.2 8 16 7.9 16.4 8.5 C15.9 9.8 15 10.6 13.8 11 C12.8 12.8 10.3 13.8 7.6 13.5 C5 13.2 3.2 11.9 3.2 10.2 Z"
            fill="currentColor"
            opacity="0.9"
          />
          <circle cx="7.4" cy="8.6" r="0.9" fill="#171718" />
        </svg>
      );
    case 'minimax':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M3 10.5 V7.5 M5.5 12.5 V5.5 M8 14 V4 M10.5 12.5 V5.5 M13 13.5 V4.5 M15.2 10.5 V7.5"
            stroke="currentColor"
            strokeWidth="1.45"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'glm':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M4.2 4.5 H13.8 L4.6 13.5 H13.8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'anthropic':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M6.2 14 L9 4 L11.8 14 M7.1 11 H10.9"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'openai':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <circle cx="9" cy="9" r="5.8" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M9 3.4 V14.6 M4.1 6.2 L13.9 11.8 M13.9 6.2 L4.1 11.8"
            stroke="currentColor"
            strokeWidth="1.1"
            opacity="0.7"
          />
        </svg>
      );
    case 'gemini':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M9 2 C9.6 6.2 11.8 8.4 16 9 C11.8 9.6 9.6 11.8 9 16 C8.4 11.8 6.2 9.6 2 9 C6.2 8.4 8.4 6.2 9 2 Z"
            fill="currentColor"
            opacity="0.92"
          />
        </svg>
      );
    case 'qwen':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <circle cx="8.5" cy="8.5" r="5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M11.6 11.6 L15 15" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'ollama':
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <rect x="4.2" y="6.2" width="9.6" height="7.8" rx="3.8" stroke="currentColor" strokeWidth="1.4" />
          <path d="M6.5 6.2 V3.6 M11.5 6.2 V3.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
          <circle cx="7.2" cy="10" r="0.9" fill="currentColor" />
          <circle cx="10.8" cy="10" r="0.9" fill="currentColor" />
        </svg>
      );
    default:
      // Four-point star matching screenshot 2 custom models
      return (
        <svg viewBox="0 0 18 18" className={className} fill="none">
          <path
            d="M9 2.2 L10.7 7.3 L15.8 9 L10.7 10.7 L9 15.8 L7.3 10.7 L2.2 9 L7.3 7.3 Z"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinejoin="round"
          />
        </svg>
      );
  }
};
