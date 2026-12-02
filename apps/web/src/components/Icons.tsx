const base = {
  width: 22,
  height: 22,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
};

export const Icon = {
  Inbox: () => (
    <svg {...base}>
      <path d="M4 5h16v11H9l-5 4z" />
    </svg>
  ),
  Play: () => (
    <svg {...base}>
      <rect x="6" y="3" width="12" height="18" rx="3" />
      <path d="M10 9l4 3-4 3z" />
    </svg>
  ),
  Pulse: () => (
    <svg {...base}>
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  ),
  Bot: () => (
    <svg {...base}>
      <rect x="4" y="8" width="16" height="12" rx="3" />
      <path d="M12 4v4M9 13h.01M15 13h.01M9.5 17h5" />
    </svg>
  ),
  Settings: () => (
    <svg {...base}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  ),
  Sparkle: ({ size = 16 }: { size?: number }) => (
    <svg {...base} width={size} height={size} strokeWidth={2.4}>
      <path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z" />
    </svg>
  ),
  Back: () => (
    <svg {...base}>
      <path d="M15 5l-7 7 7 7" />
    </svg>
  ),
  Close: () => (
    <svg {...base}>
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  Image: () => (
    <svg {...base}>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <circle cx="9" cy="10" r="1.6" />
      <path d="M21 16l-5-5-8 8" />
    </svg>
  ),
  Smile: () => (
    <svg {...base}>
      <circle cx="12" cy="12" r="9" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01" />
    </svg>
  ),
  Send: () => (
    <svg {...base} strokeWidth={2.4}>
      <path d="M4 12l16-8-6 16-2-6z" />
    </svg>
  ),
  Archive: () => (
    <svg {...base}>
      <rect x="3" y="4" width="18" height="5" rx="1" />
      <path d="M5 9v10h14V9M10 13h4" />
    </svg>
  ),
  Next: () => (
    <svg {...base}>
      <path d="M6 15l6-6 6 6" />
    </svg>
  ),
  Plus: () => (
    <svg {...base} strokeWidth={2.4}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
};
