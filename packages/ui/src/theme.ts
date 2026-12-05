// The Paper designs of the dashboard and the web editor as one MUI theme: light, flat and typographic.
// Data sits on the page surface with hairline dividers; there are no cards and no shadows.

import { createTheme } from '@mui/material/styles';

/** The palette of the design. Components read these through the theme or directly. */
export const color = {
  /** Page ground (bone). */
  ground: '#F4F1EA',
  /** Raised surface: dialogs, menus, fields (limestone). */
  surface: '#FBFAF6',
  /** Text and the dark rule (slate). */
  ink: '#23282B',
  /** Secondary text. */
  inkSoft: '#4A5356',
  /** Labels, captions, column heads (weathered slate). */
  muted: '#667073',
  /** The outline of an offline dot. */
  faint: '#9AA0A1',
  /** Hairlines that separate regions (sediment). */
  line: '#DDD8CC',
  /** Hairlines between rows. */
  lineSoft: '#E6E1D5',
  /** Selected navigation item. */
  selected: '#E9E4D8',
  /** Live, primary actions and links (oxidized copper). */
  accent: '#2F7F73',
  /** Second bar segment. */
  accentLight: '#8DBDB3',
  /** Conflicts only (raw copper). */
  warning: '#B5652F',
  /** Refused actions and destructive controls. */
  error: '#A33B2B',
} as const;

export const font = {
  display: '"Inter Tight", system-ui, sans-serif',
  body: '"Inter", system-ui, sans-serif',
  mono: '"IBM Plex Mono", ui-monospace, monospace',
  /** The text of a note in the web editor. */
  serif: '"Source Serif 4", Georgia, serif',
} as const;

/** Machine names and counts. */
export const mono = { fontFamily: font.mono, fontSize: 13, lineHeight: '16px' } as const;

export const theme = createTheme({
  cssVariables: false,
  palette: {
    mode: 'light',
    background: { default: color.ground, paper: color.surface },
    text: { primary: color.ink, secondary: color.muted },
    divider: color.line,
    primary: { main: color.accent, light: color.accentLight, contrastText: color.surface },
    secondary: { main: color.ink, contrastText: color.surface },
    warning: { main: color.warning },
    error: { main: color.error },
    action: { hover: 'rgba(35, 40, 43, 0.04)', selected: color.selected },
  },
  shape: { borderRadius: 6 },
  typography: {
    fontFamily: font.body,
    fontSize: 14,
    // Page title.
    h1: { fontFamily: font.display, fontSize: 40, fontWeight: 600, letterSpacing: '-0.025em', lineHeight: '44px' },
    // Section title.
    h2: { fontFamily: font.display, fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: '24px' },
    // Dialog title.
    h3: { fontFamily: font.display, fontSize: 20, fontWeight: 600, letterSpacing: '-0.01em', lineHeight: '24px' },
    body1: { fontSize: 14, lineHeight: '18px' },
    body2: { fontSize: 13, lineHeight: '16px' },
    caption: { fontSize: 12, lineHeight: '16px' },
    button: { fontSize: 13, fontWeight: 500, lineHeight: '16px', textTransform: 'none' },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          backgroundColor: color.ground,
          color: color.ink,
          WebkitFontSmoothing: 'antialiased',
          MozOsxFontSmoothing: 'grayscale',
          fontSynthesis: 'none',
        },
        '::selection': { backgroundColor: color.accentLight, color: color.ink },
      },
    },
    MuiButtonBase: { defaultProps: { disableRipple: true } },
    MuiPaper: {
      defaultProps: { elevation: 0 },
      styleOverrides: { root: { backgroundImage: 'none', boxShadow: 'none' } },
    },
    MuiButton: {
      defaultProps: { disableElevation: true },
      styleOverrides: {
        root: { borderRadius: 6, padding: '8px 14px', minWidth: 0 },
        outlined: { borderColor: color.line, color: color.ink, '&:hover': { borderColor: color.muted, backgroundColor: 'transparent' } },
        text: { padding: '4px 6px', margin: '-4px -6px', '&:hover': { backgroundColor: 'transparent', textDecoration: 'underline' } },
      },
    },
    MuiLink: {
      defaultProps: { underline: 'hover' },
      styleOverrides: { root: { fontWeight: 500 } },
    },
    MuiTable: { styleOverrides: { root: { tableLayout: 'fixed' } } },
    MuiTableRow: { styleOverrides: { root: { '&:last-child td': { borderBottomColor: 'transparent' } } } },
    MuiTableCell: {
      styleOverrides: {
        root: {
          // Columns have fixed widths, as in the design; they need no padding to stay apart.
          padding: 0,
          height: 46,
          borderBottom: `1px solid ${color.lineSoft}`,
          fontSize: 14,
          lineHeight: '18px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        },
        head: {
          height: 32,
          borderBottom: `1px solid ${color.line}`,
          color: color.muted,
          fontSize: 12,
          fontWeight: 400,
          lineHeight: '16px',
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paper: { backgroundColor: color.surface, border: `1px solid ${color.line}`, borderRadius: 10, boxShadow: 'none' },
      },
    },
    MuiBackdrop: { styleOverrides: { root: { backgroundColor: 'rgba(35, 40, 43, 0.28)' }, invisible: { backgroundColor: 'transparent' } } },
    MuiDialogTitle: { defaultProps: { variant: 'h3' }, styleOverrides: { root: { padding: '24px 28px 8px' } } },
    MuiDialogContent: { styleOverrides: { root: { padding: '8px 28px 8px' } } },
    MuiDialogActions: { styleOverrides: { root: { padding: '16px 28px 24px', gap: 4 } } },
    MuiTextField: { defaultProps: { size: 'small', fullWidth: true } },
    MuiInputLabel: { styleOverrides: { root: { fontSize: 14 } } },
    MuiOutlinedInput: {
      styleOverrides: {
        root: {
          fontSize: 14,
          backgroundColor: color.surface,
          '& .MuiOutlinedInput-notchedOutline': { borderColor: color.line },
          '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: color.muted },
          '&.Mui-focused .MuiOutlinedInput-notchedOutline': { borderColor: color.accent, borderWidth: 1 },
        },
      },
    },
    MuiMenu: { styleOverrides: { paper: { border: `1px solid ${color.line}`, boxShadow: 'none' } } },
    MuiMenuItem: { styleOverrides: { root: { fontSize: 14, minHeight: 34 } } },
    MuiFormControlLabel: { styleOverrides: { label: { fontSize: 14 } } },
  },
});
