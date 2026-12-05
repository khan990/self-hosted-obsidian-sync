import Box from '@mui/material/Box';
import { color, font } from '@vaultsync/ui/theme';

export function Wordmark() {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" style={{ flexShrink: 0 }}>
        <path d="M10 1.5 17.5 6v8L10 18.5 2.5 14V6L10 1.5Z" fill={color.ink} />
        <path d="M10 6.2 13.6 8.3v4.1L10 14.5l-3.6-2.1V8.3L10 6.2Z" fill={color.accent} />
      </svg>
      <Box sx={{ color: color.ink, fontFamily: font.display, fontSize: 17, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: '22px' }}>
        VaultSync
      </Box>
    </Box>
  );
}

/** A chevron: down for an open folder or a menu, right for a closed folder. */
export function Chevron({ open = true }: { open?: boolean }) {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" style={{ flexShrink: 0 }}>
      <path
        d={open ? 'M2.5 4 5 6.5 7.5 4' : 'M4 2.5 6.5 5 4 7.5'}
        fill="none"
        stroke={color.muted}
        strokeWidth="1.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SearchIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 14 14" aria-hidden="true" style={{ flexShrink: 0 }}>
      <circle cx="6" cy="6" r="4.2" fill="none" stroke={color.muted} strokeWidth="1.3" />
      <path d="m9.2 9.2 3 3" fill="none" stroke={color.muted} strokeWidth="1.3" strokeLinecap="round" />
    </svg>
  );
}

export const mod = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+';
