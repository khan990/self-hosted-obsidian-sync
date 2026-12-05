// Read mode: the note rendered, not editable. Raw HTML in a note is shown as
// text and never becomes part of the page (react-markdown's default), so a
// note cannot run a script here.

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { color, font } from '@vaultsync/ui/theme';
import { findWikilinks } from '../lib/names.ts';
import { Embed } from './Embeds.tsx';

const WIKI = 'wikilink:';
const EMBED = 'embed:';

/** Wikilinks and embeds as ordinary Markdown links with a scheme of their own. Code is left alone. */
function withLinks(text: string): string {
  const parts = text.split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[^\n]*$|`[^`\n]*`)/m);
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      let out = '';
      let at = 0;
      for (const link of findWikilinks(part)) {
        const label = link.label.replace(/[\[\]]/g, '\\$&');
        out += part.slice(at, link.from) + `${link.embed ? '!' : ''}[${label}](${link.embed ? EMBED : WIKI}${encodeURIComponent(link.target)})`;
        at = link.to;
      }
      return out + part.slice(at);
    })
    .join('');
}

const serif = { fontFamily: font.serif, fontSize: 18, lineHeight: '30px', color: color.ink } as const;
const heading = { fontFamily: font.display, fontWeight: 600, color: color.ink, m: 0 } as const;

const look = {
  ...serif,
  pb: '160px',
  overflowWrap: 'anywhere',
  '& p': { m: '0 0 20px' },
  '& h1': { ...heading, fontSize: 32, lineHeight: '40px', letterSpacing: '-0.02em', p: '14px 0 10px' },
  '& h2': { ...heading, fontSize: 26, lineHeight: '32px', letterSpacing: '-0.015em', p: '12px 0 10px' },
  '& h3': { ...heading, fontSize: 21, lineHeight: '28px', letterSpacing: '-0.01em', p: '10px 0 6px' },
  '& h4, & h5, & h6': { ...heading, fontSize: 18, lineHeight: '26px', p: '8px 0 4px' },
  '& ul, & ol': { m: '0 0 20px', pl: '26px' },
  '& li': { mb: '6px' },
  '& li > p': { m: 0 },
  '& ul.contains-task-list': { listStyle: 'none', pl: 0 },
  '& li.task-list-item': { display: 'flex', alignItems: 'flex-start', gap: '12px' },
  '& li.task-list-item > .box': {
    width: 18,
    height: 18,
    mt: '6px',
    flexShrink: 0,
    boxSizing: 'border-box',
    border: '1.5px solid #A9A596',
    borderRadius: '5px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  '& li.task-list-item > .box.done': { bgcolor: color.accent, borderColor: color.accent },
  '& li.task-list-item.done > .text': { color: color.muted, textDecoration: 'line-through 1px' },
  '& a': { color: color.accent, textDecoration: `underline 1px ${color.accentLight}`, textUnderlinePosition: 'from-font', cursor: 'pointer' },
  '& a.unresolved': { color: color.warning, textDecoration: `underline 1px dashed ${color.warning}` },
  '& code': { fontFamily: font.mono, fontSize: 15, bgcolor: color.ground, borderRadius: '4px', p: '2px 4px' },
  '& pre': { m: '0 0 20px', p: '12px 14px', bgcolor: color.ground, borderRadius: '8px', overflowX: 'auto' },
  '& pre code': { fontSize: 14, lineHeight: '22px', p: 0, bgcolor: 'transparent' },
  '& blockquote': { m: '0 0 20px', pl: '14px', borderLeft: `2px solid ${color.line}`, color: color.inkSoft },
  '& hr': { border: 0, borderTop: `1px solid ${color.line}`, m: '24px 0' },
  '& table': { borderCollapse: 'collapse', m: '0 0 20px', fontFamily: font.body, fontSize: 14, lineHeight: '20px' },
  '& th, & td': { borderBottom: `1px solid ${color.lineSoft}`, p: '8px 16px 8px 0', textAlign: 'left', verticalAlign: 'top' },
  '& th': { color: color.muted, fontWeight: 400, fontSize: 12, borderBottomColor: color.line },
  '& img': { maxWidth: '100%' },
  '& .embed': { display: 'block', m: '4px 0 20px', fontFamily: font.body },
} as const;

export function Reader(props: { text: string; resolve(target: string): string | null; onLink(target: string): void }) {
  const source = useMemo(() => withLinks(props.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')), [props.text]);
  return (
    <Box sx={look}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        // The two schemes of our own, besides what the library lets through.
        urlTransform={(url) => (url.startsWith(WIKI) || url.startsWith(EMBED) || /^(https?:|mailto:|#|\/|\.)/i.test(url) ? url : '')}
        components={{
          a({ href, children }) {
            if (href?.startsWith(WIKI)) {
              const target = decodeURIComponent(href.slice(WIKI.length));
              return (
                <a
                  role="link"
                  tabIndex={0}
                  className={props.resolve(target) ? undefined : 'unresolved'}
                  onClick={() => props.onLink(target)}
                  onKeyDown={(e) => e.key === 'Enter' && props.onLink(target)}
                >
                  {children}
                </a>
              );
            }
            return (
              <a href={href} target="_blank" rel="noreferrer noopener">
                {children}
              </a>
            );
          },
          img({ src, alt }) {
            const url = typeof src === 'string' ? src : '';
            if (url.startsWith(EMBED)) {
              return (
                <span className="embed">
                  <Embed target={decodeURIComponent(url.slice(EMBED.length))} />
                </span>
              );
            }
            // A picture in the vault, by its path; pictures elsewhere on the web are not fetched.
            if (url && !/^[a-z][a-z0-9+.-]*:/i.test(url)) {
              return (
                <span className="embed">
                  <Embed target={decodeURIComponent(url)} />
                </span>
              );
            }
            return <span>{alt}</span>;
          },
          input: () => null,
          li({ className, children }) {
            if (!className?.includes('task-list-item')) return <li>{children}</li>;
            const items = Array.isArray(children) ? (children as ReactNode[]) : [children];
            const box = items.find((c) => typeof c === 'object' && c !== null && 'props' in c && (c as { props: { type?: string } }).props.type === 'checkbox') as
              | { props: { checked?: boolean } }
              | undefined;
            const done = Boolean(box?.props.checked);
            return (
              <li className={`task-list-item${done ? ' done' : ''}`}>
                <span className={`box${done ? ' done' : ''}`} role="img" aria-label={done ? 'Done' : 'To do'}>
                  {done && (
                    <svg width="11" height="11" viewBox="0 0 11 11" aria-hidden="true">
                      <path d="m2.2 5.8 2.2 2.2 4.4-5" fill="none" stroke="#FBFAF6" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </span>
                <span className="text">{items.filter((c) => c !== box)}</span>
              </li>
            );
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </Box>
  );
}
