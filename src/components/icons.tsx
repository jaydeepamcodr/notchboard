import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement>;
const base = (p: P) => ({ viewBox: "0 0 16 16", fill: "currentColor", "aria-hidden": true, ...p });

export const CheckCircle = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 15A7 7 0 1 0 8 1a7 7 0 0 0 0 14Zm3.36-8.64-3.9 3.9a.75.75 0 0 1-1.06 0L4.64 8.5a.75.75 0 1 1 1.06-1.06l1.23 1.23 3.37-3.37a.75.75 0 1 1 1.06 1.06Z" />
  </svg>
);
export const Lock = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 1a3.5 3.5 0 0 0-3.5 3.5V7H4a1.5 1.5 0 0 0-1.5 1.5v5A1.5 1.5 0 0 0 4 15h8a1.5 1.5 0 0 0 1.5-1.5v-5A1.5 1.5 0 0 0 12 7h-.5V4.5A3.5 3.5 0 0 0 8 1Zm2 6H6V4.5a2 2 0 1 1 4 0V7Z" />
  </svg>
);
export const Warning = (p: P) => (
  <svg {...base(p)}>
    <path d="M7.13 1.5a1 1 0 0 1 1.74 0l6.5 11.5A1 1 0 0 1 14.5 14.5h-13a1 1 0 0 1-.87-1.5l6.5-11.5ZM8 5a.75.75 0 0 0-.75.75v3.5a.75.75 0 0 0 1.5 0v-3.5A.75.75 0 0 0 8 5Zm0 7.5a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" />
  </svg>
);
export const Pin = (p: P) => (
  <svg {...base(p)}>
    <path d="M10.3 1.3a1 1 0 0 1 1.4 0l3 3a1 1 0 0 1-.26 1.6l-2.66 1.33-1.97 3.94.9.9a.75.75 0 0 1-1.06 1.06L7.5 10.97l-4.22 4.22a.75.75 0 0 1-1.06-1.06l4.22-4.22-2.16-2.16a.75.75 0 0 1 1.06-1.06l.9.9 3.94-1.97L11.5 3l-1.2-.3a1 1 0 0 1 0-1.4Z" />
  </svg>
);
export const Pause = (p: P) => (
  <svg {...base(p)}>
    <path d="M4.5 2A1.5 1.5 0 0 0 3 3.5v9a1.5 1.5 0 0 0 3 0v-9A1.5 1.5 0 0 0 4.5 2Zm7 0A1.5 1.5 0 0 0 10 3.5v9a1.5 1.5 0 0 0 3 0v-9A1.5 1.5 0 0 0 11.5 2Z" />
  </svg>
);
export const Play = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 2.8a1 1 0 0 1 1.52-.85l8.2 5.2a1 1 0 0 1 0 1.7l-8.2 5.2A1 1 0 0 1 4 13.2V2.8Z" />
  </svg>
);
export const Gear = (p: P) => (
  <svg {...base(p)}>
    <path d="M7.07 1h1.86l.33 1.95c.4.14.78.35 1.12.6l1.85-.7.93 1.6-1.53 1.26a4.6 4.6 0 0 1 0 1.3l1.53 1.25-.93 1.62-1.85-.7c-.34.24-.72.45-1.12.59L8.93 12H7.07l-.33-1.95a4.5 4.5 0 0 1-1.12-.6l-1.85.7-.93-1.6L4.37 7.3a4.6 4.6 0 0 1 0-1.3L2.84 4.76l.93-1.62 1.85.7c.34-.24.72-.45 1.12-.59L7.07 1ZM8 8.5a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z" transform="translate(0 1.5)" />
  </svg>
);
export const Search = (p: P) => (
  <svg {...base(p)}>
    <path d="M7 1.5a5.5 5.5 0 0 1 4.38 8.82l3.15 3.15a.75.75 0 1 1-1.06 1.06l-3.15-3.15A5.5 5.5 0 1 1 7 1.5ZM3 7a4 4 0 1 0 8 0 4 4 0 0 0-8 0Z" />
  </svg>
);
export const Globe = (p: P) => (
  <svg {...base(p)}>
    <path d="M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1Zm4.93 6.25h-2.2a10.9 10.9 0 0 0-.9-3.97 5.52 5.52 0 0 1 3.1 3.97Zm-4.93 6.2c-.6-.8-1.13-2.2-1.24-4.7h2.48c-.11 2.5-.64 3.9-1.24 4.7Zm-1.24-6.2c.11-2.5.64-3.9 1.24-4.7.6.8 1.13 2.2 1.24 4.7H6.76Zm-.6-3.97a10.9 10.9 0 0 0-.9 3.97h-2.2a5.52 5.52 0 0 1 3.1-3.97Zm-3.1 5.47h2.2c.07 1.53.38 2.9.9 3.97a5.52 5.52 0 0 1-3.1-3.97Zm6.77 3.97c.52-1.07.83-2.44.9-3.97h2.2a5.52 5.52 0 0 1-3.1 3.97Z" />
  </svg>
);
export const FileIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 1.5A1.5 1.5 0 0 0 2.5 3v10A1.5 1.5 0 0 0 4 14.5h8a1.5 1.5 0 0 0 1.5-1.5V5.6a1.5 1.5 0 0 0-.44-1.06l-2.6-2.6A1.5 1.5 0 0 0 9.4 1.5H4Zm5 1.6L11.9 6H9.5a.5.5 0 0 1-.5-.5V3.1Z" />
  </svg>
);
export const Close = (p: P) => (
  <svg {...base(p)}>
    <path d="M4.28 3.22a.75.75 0 0 0-1.06 1.06L6.94 8l-3.72 3.72a.75.75 0 1 0 1.06 1.06L8 9.06l3.72 3.72a.75.75 0 1 0 1.06-1.06L9.06 8l3.72-3.72a.75.75 0 0 0-1.06-1.06L8 6.94 4.28 3.22Z" />
  </svg>
);
export const Note = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 2.5A1.5 1.5 0 0 1 4.5 1h7A1.5 1.5 0 0 1 13 2.5V10l-4 5H4.5A1.5 1.5 0 0 1 3 13.5v-11ZM5.5 4a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1h-5Zm0 2.5a.5.5 0 0 0 0 1h5a.5.5 0 0 0 0-1h-5Z" />
  </svg>
);

const line = (p: P) => ({
  viewBox: "0 0 16 16",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.5,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  ...p,
});

export const TextLines = (p: P) => (
  <svg {...line(p)}>
    <path d="M2.5 4h11M2.5 8h11M2.5 12h6.5" />
  </svg>
);
export const Picture = (p: P) => (
  <svg {...line(p)}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
    <path d="m2.5 11.5 3.3-3.3 2.4 2.4 2-2 3.3 3.3" />
    <circle cx="10.75" cy="5.9" r=".6" fill="currentColor" />
  </svg>
);
export const Code = (p: P) => (
  <svg {...line(p)}>
    <path d="M5.25 4.25 1.75 8l3.5 3.75M10.75 4.25 14.25 8l-3.5 3.75" />
  </svg>
);
export const Drop = (p: P) => (
  <svg {...line(p)}>
    <path d="M8 1.75S3.5 6.4 3.5 9.75a4.5 4.5 0 0 0 9 0C12.5 6.4 8 1.75 8 1.75Z" />
  </svg>
);
export const TaskCheck = (p: P) => (
  <svg {...line(p)}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="m5.4 8.2 1.8 1.8 3.4-3.7" />
  </svg>
);
export const Pencil = (p: P) => (
  <svg {...line(p)}>
    <path d="m2.5 13.5.75-3.25 7.5-7.5a1.6 1.6 0 0 1 2.25 0l.25.25a1.6 1.6 0 0 1 0 2.25l-7.5 7.5-3.25.75Z" />
  </svg>
);
export const Clipboard = (p: P) => (
  <svg {...line(p)}>
    <rect x="3" y="2.75" width="10" height="11.5" rx="2" />
    <path d="M6 1.75h4v2.5H6zM5.75 8h4.5M5.75 10.75h3" />
  </svg>
);
export const NotchPanel = (p: P) => (
  <svg {...line(p)}>
    <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
    <path d="M5 2.75v1.5a1 1 0 0 0 1 1h4a1 1 0 0 0 1-1v-1.5" fill="currentColor" />
  </svg>
);
export const Command = (p: P) => (
  <svg {...line(p)}>
    <path d="M5.75 5.75h4.5v4.5h-4.5zM5.75 5.75H4.1A1.85 1.85 0 1 1 5.75 4.1v1.65ZM10.25 5.75V4.1a1.85 1.85 0 1 1 1.65 1.65h-1.65ZM10.25 10.25h1.65a1.85 1.85 0 1 1-1.65 1.65v-1.65ZM5.75 10.25v1.65a1.85 1.85 0 1 1-1.65-1.65h1.65Z" />
  </svg>
);
export const Star = (p: P) => (
  <svg {...base(p)}>
    <path d="m8 1.5 1.95 4.05 4.45.6-3.25 3.1.8 4.4L8 11.5l-3.95 2.15.8-4.4L1.6 6.15l4.45-.6L8 1.5Z" />
  </svg>
);
export const Info = (p: P) => (
  <svg {...line(p)}>
    <circle cx="8" cy="8" r="6.25" />
    <path d="M8 7.4v3.6M8 5v.1" />
  </svg>
);
export const Pointer = (p: P) => (
  <svg {...line(p)}>
    <path d="m3 2.5 10 4.4-4.3 1.6L7 13 3 2.5Z" />
  </svg>
);

export const Sliders = (p: P) => (
  <svg {...line(p)}>
    <path d="M2 4.75h6.5M12.5 4.75H14M2 11.25h1.5M7.5 11.25H14" />
    <circle cx="10.5" cy="4.75" r="1.9" />
    <circle cx="5.5" cy="11.25" r="1.9" />
  </svg>
);
export const LockLine = (p: P) => (
  <svg {...line(p)}>
    <rect x="3" y="7" width="10" height="7" rx="1.75" />
    <path d="M5.25 7V4.75a2.75 2.75 0 0 1 5.5 0V7" />
  </svg>
);
export const StarLine = (p: P) => (
  <svg {...line(p)}>
    <path d="m8 2 1.8 3.75 4.1.55-3 2.85.75 4.05L8 11.25 4.35 13.2l.75-4.05-3-2.85 4.1-.55L8 2Z" />
  </svg>
);
export const Copy = (p: P) => (
  <svg {...line(p)}>
    <rect x="5.25" y="5.25" width="8.5" height="8.5" rx="1.75" />
    <path d="M10.75 2.75A1.5 1.5 0 0 0 9.5 2.25H4A1.75 1.75 0 0 0 2.25 4v5.5c0 .5.2 1 .5 1.25" />
  </svg>
);
export const Trash = (p: P) => (
  <svg {...line(p)}>
    <path d="M2.5 4.25h11M6 4V2.75A.75.75 0 0 1 6.75 2h2.5a.75.75 0 0 1 .75.75V4M4 4.25l.6 8.4A1.5 1.5 0 0 0 6.1 14h3.8a1.5 1.5 0 0 0 1.5-1.35l.6-8.4" />
  </svg>
);
export const OpenOut = (p: P) => (
  <svg {...line(p)}>
    <path d="M6.5 3H4.25A1.75 1.75 0 0 0 2.5 4.75v7a1.75 1.75 0 0 0 1.75 1.75h7A1.75 1.75 0 0 0 13 11.75V9.5M9.5 2.5h4v4M13.25 2.75 7.5 8.5" />
  </svg>
);
export const PinLine = (p: P) => (
  <svg {...line(p)}>
    <path d="M9.6 2.4 13.6 6.4M10.3 3.1 7.6 5.8 4.2 6.9l4.9 4.9 1.1-3.4 2.7-2.7M6.6 9.4 2.5 13.5" />
  </svg>
);
export const PasteIn = (p: P) => (
  <svg {...line(p)}>
    <path d="M5.5 3H4.25A1.25 1.25 0 0 0 3 4.25v8.5A1.25 1.25 0 0 0 4.25 14h7.5A1.25 1.25 0 0 0 13 12.75v-8.5A1.25 1.25 0 0 0 11.75 3H10.5" />
    <rect x="5.5" y="1.75" width="5" height="2.5" rx=".8" />
    <path d="M8 6.75v4.25M6.25 9.4 8 11.1l1.75-1.7" />
  </svg>
);
export const Inbox = (p: P) => (
  <svg {...line(p)}>
    <path d="M8 1.75v6.5M5.5 6 8 8.5 10.5 6M2 9.5h3l1 1.75h4L11 9.5h3v3.25c0 .7-.55 1.25-1.25 1.25h-9.5C2.55 14 2 13.45 2 12.75Z" />
  </svg>
);
export const Bell = (p: P) => (
  <svg {...line(p)}>
    <path d="M4 6.75a4 4 0 0 1 8 0c0 3 1.25 4 1.25 4H2.75S4 9.75 4 6.75ZM6.6 13.25a1.5 1.5 0 0 0 2.8 0" />
  </svg>
);
export const ScanText = (p: P) => (
  <svg {...line(p)}>
    <path d="M2.25 5V3.5c0-.7.55-1.25 1.25-1.25H5M11 2.25h1.5c.7 0 1.25.55 1.25 1.25V5M13.75 11v1.5c0 .7-.55 1.25-1.25 1.25H11M5 13.75H3.5c-.7 0-1.25-.55-1.25-1.25V11M5.25 5.75h5.5M8 5.75v5" />
  </svg>
);
export const InOrder = (p: P) => (
  <svg {...line(p)}>
    <path d="M7 3.75h6.5M7 8h6.5M7 12.25h6.5M2.5 3.25l1-.75v3M2.4 10.9c.3-.6 1.7-.6 1.7.3 0 .8-1.7 1.4-1.7 2.3h1.8" />
  </svg>
);
export const LinkLine = (p: P) => (
  <svg {...line(p)}>
    <path d="M6.75 9.25a2.75 2.75 0 0 0 4 .2l2-2a2.75 2.75 0 0 0-3.9-3.9l-.85.85M9.25 6.75a2.75 2.75 0 0 0-4-.2l-2 2a2.75 2.75 0 0 0 3.9 3.9l.85-.85" />
  </svg>
);
export const FileLine = (p: P) => (
  <svg {...line(p)}>
    <path d="M9.25 1.75H4.5c-.7 0-1.25.55-1.25 1.25v10c0 .7.55 1.25 1.25 1.25h7c.7 0 1.25-.55 1.25-1.25V5.25l-3.5-3.5ZM9 2v3.5h3.5" />
  </svg>
);
export const Folder = (p: P) => (
  <svg {...line(p)}>
    <path d="M1.75 12V4c0-.7.55-1.25 1.25-1.25h3l1.5 1.75H13c.7 0 1.25.55 1.25 1.25V12c0 .7-.55 1.25-1.25 1.25H3c-.7 0-1.25-.55-1.25-1.25Z" />
  </svg>
);
export const Grid = (p: P) => (
  <svg {...line(p)}>
    <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1.25" />
    <rect x="9" y="2.25" width="4.75" height="4.75" rx="1.25" />
    <rect x="2.25" y="9" width="4.75" height="4.75" rx="1.25" />
    <rect x="9" y="9" width="4.75" height="4.75" rx="1.25" />
  </svg>
);
export const Bubble = (p: P) => (
  <svg {...line(p)}>
    <path d="M3.5 2.75h9c.7 0 1.25.55 1.25 1.25v6c0 .7-.55 1.25-1.25 1.25H8L5 13.75v-2.5H3.5c-.7 0-1.25-.55-1.25-1.25V4c0-.7.55-1.25 1.25-1.25Z" />
  </svg>
);
export const More = (p: P) => (
  <svg {...base(p)}>
    <path d="M3.25 6.6a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm4.75 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Zm4.75 0a1.4 1.4 0 1 1 0 2.8 1.4 1.4 0 0 1 0-2.8Z" />
  </svg>
);
