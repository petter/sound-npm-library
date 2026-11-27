/** The few pictures the page needs, drawn in the colour of the text around them. */

import type { JSX } from "preact";

type Name =
  | "play"
  | "stop"
  | "loop"
  | "download"
  | "dice"
  | "search"
  | "menu"
  | "chevron"
  | "settings"
  | "copy"
  | "check"
  | "volume"
  | "close";

const PATHS: Record<Name, JSX.Element> = {
  play: (
    <path
      d="M5 3.2v9.6a.6.6 0 0 0 .92.5l7.4-4.8a.6.6 0 0 0 0-1L5.92 2.7a.6.6 0 0 0-.92.5Z"
      fill="currentColor"
      stroke="none"
    />
  ),
  stop: <rect x="3.5" y="3.5" width="9" height="9" rx="1.2" fill="currentColor" stroke="none" />,
  loop: (
    <path d="M11 2.5 13.5 5 11 7.5M13 5H5.5A3 3 0 0 0 2.5 8M5 13.5 2.5 11 5 8.5M3 11h7.5a3 3 0 0 0 3-3" />
  ),
  download: <path d="M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" />,
  dice: (
    <>
      <rect x="2.5" y="2.5" width="11" height="11" rx="2.2" />
      <circle cx="5.6" cy="5.6" r=".9" fill="currentColor" stroke="none" />
      <circle cx="10.4" cy="10.4" r=".9" fill="currentColor" stroke="none" />
      <circle cx="8" cy="8" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  search: <path d="M7 12A5 5 0 1 0 7 2a5 5 0 0 0 0 10ZM10.6 10.6 14 14" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  chevron: <path d="m6 3.5 4.5 4.5L6 12.5" />,
  settings: <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6M10 3v3M6 10v3" />,
  copy: (
    <>
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
      <path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2" />
    </>
  ),
  check: <path d="m3 8.5 3.2 3.2L13 4.8" />,
  volume: (
    <path d="M2.5 6.2v3.6h2.4l3.6 3V3.2l-3.6 3H2.5ZM11 5.6a3.4 3.4 0 0 1 0 4.8M12.8 3.8a6 6 0 0 1 0 8.4" />
  ),
  close: <path d="m4 4 8 8M12 4l-8 8" />,
};

export function Icon({ name, size = 16 }: { name: Name; size?: number }): JSX.Element {
  return (
    <svg
      class="icon"
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
