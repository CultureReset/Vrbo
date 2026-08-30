/**
 * Icon set — inline SVG, no icon library.
 *
 * All icons share a 24×24 viewBox and inherit `currentColor`, so a single
 * `size` prop and the surrounding text colour control them everywhere.
 */

type IconProps = { size?: number; className?: string; strokeWidth?: number };

function base({ size = 20, className, strokeWidth = 1.75 }: IconProps) {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    className,
    'aria-hidden': true,
  };
}

export const Search = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

export const Heart = ({ filled, ...p }: IconProps & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? 'currentColor' : 'none'}>
    <path d="M12 20.5S3.5 15 3.5 9.2A4.7 4.7 0 0 1 12 6.6a4.7 4.7 0 0 1 8.5 2.6c0 5.8-8.5 11.3-8.5 11.3z" />
  </svg>
);

export const Suitcase = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3" y="7.5" width="18" height="12" rx="2.5" />
    <path d="M8.5 7.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.5M3 12.5h18" />
  </svg>
);

export const Chat = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M21 11.5a7.5 7.5 0 0 1-10.9 6.7L4 20l1.8-5.1A7.5 7.5 0 1 1 21 11.5z" />
  </svg>
);

export const User = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="8" r="3.75" />
    <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
  </svg>
);

export const Home = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 10.5 12 3.5l8.5 7M5.5 9.5V20h13V9.5" />
  </svg>
);

export const Calendar = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
    <path d="M3.5 10h17M8 3.5V6.5M16 3.5V6.5" />
  </svg>
);

export const Chart = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

export const Building = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 20V5.5a1.5 1.5 0 0 1 1.5-1.5h6A1.5 1.5 0 0 1 13 5.5V20M13 20V10h5.5A1.5 1.5 0 0 1 20 11.5V20M2.5 20h19M7 8h2M7 12h2M7 16h2M16 14h1.5M16 17h1.5" />
  </svg>
);

export const Wallet = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 7.5A2.5 2.5 0 0 1 6 5h12.5A1.5 1.5 0 0 1 20 6.5v2M3.5 7.5V17A2.5 2.5 0 0 0 6 19.5h13a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H6" />
    <circle cx="16.5" cy="13.5" r="1.15" fill="currentColor" stroke="none" />
  </svg>
);

export const Star = ({ filled = true, ...p }: IconProps & { filled?: boolean }) => (
  <svg {...base(p)} fill={filled ? 'currentColor' : 'none'} strokeWidth={filled ? 0 : 1.75}>
    <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" />
  </svg>
);

export const MapPin = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11z" />
    <circle cx="12" cy="10" r="2.6" />
  </svg>
);

export const Users = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="9" cy="8" r="3.4" />
    <path d="M2.8 19.5a6.2 6.2 0 0 1 12.4 0M16 5.2a3.4 3.4 0 0 1 0 5.6M17.5 13.6a6.2 6.2 0 0 1 3.7 5.9" />
  </svg>
);

export const Bed = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 18v-8M3 13h18v5M21 18v-4.5a2.5 2.5 0 0 0-2.5-2.5H10v2.5" />
    <circle cx="6.5" cy="9.5" r="1.8" />
  </svg>
);

export const Bath = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3 12h18v3a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4v-3zM6 12V6.2A2.2 2.2 0 0 1 8.2 4c1 0 1.6.5 2 1.2M6 19.5 5 21M18 19.5 19 21" />
  </svg>
);

export const Check = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 12.5 9.5 17.5 19.5 7" />
  </svg>
);

export const X = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);

export const ChevronLeft = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14.5 5.5 8 12l6.5 6.5" />
  </svg>
);

export const ChevronRight = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9.5 5.5 16 12l-6.5 6.5" />
  </svg>
);

export const ChevronDown = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5.5 9.5 12 16l6.5-6.5" />
  </svg>
);

export const Plus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const Minus = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 12h14" />
  </svg>
);

export const Filter = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 6.5h17M6.5 12h11M10 17.5h4" />
  </svg>
);

export const Map = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 4.5 3.5 6.5v13L9 17.5m0-13 6 2.5m-6-2.5v13m6-10.5 5.5-2v13l-5.5 2m0-13v13m0 0-6-2.5" />
  </svg>
);

export const List = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.01M4 12h.01M4 17.5h.01" />
  </svg>
);

export const Settings = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="3.2" />
    <path d="M19.4 14.5a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-2.7 1.1v.2a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-2.8-1.1l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0-1.1-2.7H3.4a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.1-2.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 2.7-1.1V3.4a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 2.8 1.1l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0 1.1 2.7h.2a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" />
  </svg>
);

export const Sparkle = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5 13.6 8.4 18.5 10 13.6 11.6 12 16.5 10.4 11.6 5.5 10 10.4 8.4zM18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" />
  </svg>
);

export const Shield = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 3.5 19 6v6c0 4.3-3 7.4-7 8.5-4-1.1-7-4.2-7-8.5V6z" />
    <path d="M9 12l2 2 4-4" />
  </svg>
);

export const Info = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 11v5M12 8h.01" />
  </svg>
);

export const Warning = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4.5 21 19.5H3zM12 10v4M12 17h.01" />
  </svg>
);

export const Clock = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7v5.2l3.2 2" />
  </svg>
);

export const Send = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20.5 3.5 10.5 13.5M20.5 3.5 14 20.5l-3.5-7-7-3.5z" />
  </svg>
);

export const Photo = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="5" width="17" height="14" rx="2.5" />
    <circle cx="9" cy="10" r="1.6" />
    <path d="m4 17 4.5-4.5 3 3 3.5-3.5L20.5 16" />
  </svg>
);

export const Trash = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 7h15M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 12A1.5 1.5 0 0 0 8.8 20.5h6.4a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
  </svg>
);

export const Sync = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M20 11.5a8 8 0 0 0-14-5M4 12.5a8 8 0 0 0 14 5" />
    <path d="M6 3v3.5h3.5M18 21v-3.5h-3.5" />
  </svg>
);

export const Logout = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14M17 8.5 20.5 12 17 15.5M20.5 12H10" />
  </svg>
);

export const Wifi = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 9.5a15 15 0 0 1 19 0M5.5 13a10.5 10.5 0 0 1 13 0M8.5 16.5a6 6 0 0 1 7 0M12 20h.01" />
  </svg>
);

export const Pool = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M2.5 17.5c1.6 0 1.6 1.2 3.2 1.2s1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2 1.6-1.2 3.2-1.2 1.6 1.2 3.2 1.2M8 15V5.5A1.5 1.5 0 0 1 9.5 4M16 15V5.5A1.5 1.5 0 0 0 14.5 4M8 8.5h8M8 12h8" />
  </svg>
);

export const Pet = (p: IconProps) => (
  <svg {...base(p)}>
    <ellipse cx="12" cy="15.5" rx="4" ry="3.2" />
    <ellipse cx="6.5" cy="10" rx="1.8" ry="2.3" />
    <ellipse cx="17.5" cy="10" rx="1.8" ry="2.3" />
    <ellipse cx="9.7" cy="6.5" rx="1.7" ry="2.2" />
    <ellipse cx="14.3" cy="6.5" rx="1.7" ry="2.2" />
  </svg>
);

export const Parking = (p: IconProps) => (
  <svg {...base(p)}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M9.5 17V7.5h3.2a2.8 2.8 0 1 1 0 5.6H9.5" />
  </svg>
);

/** Maps an amenity code to an icon, with a sensible generic fallback. */
export function amenityIcon(code: string, size = 18) {
  const map: Record<string, (p: IconProps) => React.ReactElement> = {
    wifi: Wifi,
    fast_wifi: Wifi,
    pool: Pool,
    hot_tub: Pool,
    pets_allowed: Pet,
    free_parking: Parking,
    garage: Parking,
    street_parking: Parking,
    workspace: Chart,
    kitchen: Home,
    beach_access: MapPin,
    waterfront: MapPin,
    ocean_view: MapPin,
    lake_view: MapPin,
    mountain_view: MapPin,
    smoke_detector: Shield,
    carbon_monoxide_detector: Shield,
    fire_extinguisher: Shield,
    first_aid_kit: Shield,
  };
  const Component = map[code] ?? Check;
  return <Component size={size} />;
}
