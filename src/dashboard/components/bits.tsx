// The small pieces every page is made of.

import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MuiLink from '@mui/material/Link';
import Typography from '@mui/material/Typography';
import type { SxProps, Theme } from '@mui/material/styles';
import type { FormEvent, ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';
import { reason } from '../api.ts';
import { RANGES } from '../format.ts';
import { useRange } from '../session.tsx';
import { color, font, mono } from '../theme.ts';

/** A link to another page of the dashboard. */
export function PageLink({ to, children, sx }: { to: string; children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <MuiLink component={RouterLink} to={to} sx={{ fontSize: 13, lineHeight: '16px', ...sx } as SxProps<Theme>}>
      {children}
    </MuiLink>
  );
}

/** A name that leads to its detail page, in the text colour. */
export function NameLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <MuiLink component={RouterLink} to={to} color="inherit" sx={{ fontWeight: 500 }}>
      {children}
    </MuiLink>
  );
}

/** The small line, the page title and whatever sits at the top right. */
export function PageHeader({ eyebrow, title, action }: { eyebrow: ReactNode; title: ReactNode; action?: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'end', justifyContent: 'space-between', gap: 3 }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 }}>
        <Typography variant="body2" sx={{ color: 'text.secondary' }} component="div">
          {eyebrow}
        </Typography>
        <Typography variant="h1" noWrap>
          {title}
        </Typography>
      </Box>
      {action && <Box sx={{ flexShrink: 0 }}>{action}</Box>}
    </Box>
  );
}

/** Today, 7 days or 30 days. */
export function RangeSelector() {
  const { range, setRange } = useRange();
  return (
    <Box
      role="group"
      aria-label="Range"
      sx={{ display: 'flex', alignItems: 'center', gap: '2px', p: '3px', border: `1px solid ${color.line}`, borderRadius: '8px' }}
    >
      {RANGES.map(({ key, label }) => {
        const selected = key === range;
        return (
          <Box
            key={key}
            component="button"
            type="button"
            aria-pressed={selected}
            onClick={() => setRange(key)}
            sx={{
              border: 0,
              borderRadius: '5px',
              px: '12px',
              py: '5px',
              cursor: 'pointer',
              fontFamily: font.body,
              fontSize: 13,
              lineHeight: '16px',
              fontWeight: selected ? 500 : 400,
              color: selected ? color.surface : color.inkSoft,
              backgroundColor: selected ? color.ink : 'transparent',
              '&:hover': selected ? {} : { color: color.ink },
              '&:focus-visible': { outline: `2px solid ${color.accent}`, outlineOffset: 1 },
            }}
          >
            {label}
          </Box>
        );
      })}
    </Box>
  );
}

/** A section title with a link or a note at its right. `ruled` draws the hairline a list without column heads needs. */
export function SectionHead({ title, aside, ruled }: { title: ReactNode; aside?: ReactNode; ruled?: boolean }) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 2,
        pb: ruled ? '10px' : '14px',
        borderBottom: ruled ? `1px solid ${color.line}` : 0,
      }}
    >
      <Typography variant="h2">{title}</Typography>
      {aside}
    </Box>
  );
}

/** A note beside a section title. */
export function Aside({ children }: { children: ReactNode }) {
  return (
    <Typography variant="caption" sx={{ color: 'text.secondary' }}>
      {children}
    </Typography>
  );
}

/** Live (accent), with a conflict (warning) or offline (hollow). */
export function Dot({ state }: { state: 'live' | 'conflict' | 'offline' }) {
  return (
    <Box
      aria-hidden
      sx={{
        width: 7,
        height: 7,
        borderRadius: '50%',
        flexShrink: 0,
        ...(state === 'offline'
          ? { border: `1.5px solid ${color.faint}` }
          : { backgroundColor: state === 'live' ? color.accent : color.warning }),
      }}
    />
  );
}

/** A machine name or a count. */
export function Mono({ children, strong, sx }: { children: ReactNode; strong?: boolean; sx?: SxProps<Theme> }) {
  return (
    <Box component="span" sx={{ ...mono, fontWeight: strong ? 500 : 400, ...sx } as SxProps<Theme>}>
      {children}
    </Box>
  );
}

/** A machine name with its platform beside it. */
export function Machine({ name, note, noteColor }: { name: string; note?: ReactNode; noteColor?: string }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '8px', minWidth: 0 }}>
      <Mono strong sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
        {name}
      </Mono>
      {note && (
        <Typography variant="caption" sx={{ color: noteColor ?? color.muted, flexShrink: 0 }}>
          {note}
        </Typography>
      )}
    </Box>
  );
}

/** One line where a table or list would be, when there is nothing to list. */
export function EmptyLine({ children, dot }: { children: ReactNode; dot?: boolean }) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 46 }}>
      {dot && (
        <Box sx={{ width: 22, flexShrink: 0 }}>
          <Dot state="offline" />
        </Box>
      )}
      <Typography variant="body2" sx={{ color: 'text.secondary' }} component="div">
        {children}
      </Typography>
    </Box>
  );
}

/** Why a request failed, in the place where its result would have been. */
export function Problem({ error, sx }: { error: unknown; sx?: SxProps<Theme> }) {
  if (!error) return null;
  return (
    <Typography role="alert" variant="body2" sx={{ color: color.error, lineHeight: '18px', ...sx } as SxProps<Theme>}>
      {reason(error)}
    </Typography>
  );
}

/** What a page shows until its first answer arrives, or instead of it. */
export function Pending({ error }: { error: unknown }) {
  if (error) return <Problem error={error} sx={{ py: '14px' }} />;
  return <EmptyLine>Loading…</EmptyLine>;
}

/** A dialog around a form. A refused submission keeps it open with the server's reason above the buttons. */
export function FormDialog({
  open,
  title,
  children,
  submitLabel,
  destructive,
  pending,
  error,
  onSubmit,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  submitLabel: string;
  destructive?: boolean;
  pending: boolean;
  error: unknown;
  onSubmit(): void;
  onClose(): void;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!pending) onSubmit();
  };
  return (
    <Dialog open={open} onClose={pending ? undefined : onClose} maxWidth="xs" fullWidth>
      <form onSubmit={submit} noValidate>
        <DialogTitle>{title}</DialogTitle>
        <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '12px !important' }}>
          {children}
          <Problem error={error} />
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" variant="contained" color={destructive ? 'error' : 'primary'} disabled={pending}>
            {submitLabel}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** The sentence a confirmation asks with. */
export function DialogText({ children }: { children: ReactNode }) {
  return (
    <Typography variant="body1" sx={{ color: color.inkSoft, lineHeight: '20px' }}>
      {children}
    </Typography>
  );
}

/** A quiet action at the end of a row. */
export function RowAction({ children, onClick, disabled }: { children: ReactNode; onClick(): void; disabled?: boolean }) {
  return (
    <Button variant="text" color="primary" onClick={onClick} disabled={disabled} sx={{ fontSize: 13 }}>
      {children}
    </Button>
  );
}

/** A label over a value, for the facts at the top of a detail page. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <Typography variant="caption" sx={{ color: 'text.secondary' }}>
        {label}
      </Typography>
      <Typography variant="body1" component="div">
        {children}
      </Typography>
    </Box>
  );
}
