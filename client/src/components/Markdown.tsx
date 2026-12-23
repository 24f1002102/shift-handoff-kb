// Hardened markdown renderer. The harden/urlTransform setup is MODIFIED from
// databricks/app-templates rag-chat ChatPage.tsx (DB license, see LICENSE-DATABRICKS);
// [[wiki link]] and [S1] citation handling added in Dec 2026.
import { Streamdown, defaultRehypePlugins, defaultUrlTransform, type StreamdownProps, type UrlTransform } from 'streamdown';
import { useMemo, type AnchorHTMLAttributes, type ReactNode } from 'react';

type RehypePluggable = NonNullable<StreamdownProps['rehypePlugins']>[number];
const [harden] = defaultRehypePlugins.harden as Extract<RehypePluggable, unknown[]>;
const markdownRehypePlugins: StreamdownProps['rehypePlugins'] = [
  defaultRehypePlugins.raw,
  defaultRehypePlugins.sanitize,
  [
    harden,
    {
      defaultOrigin: window.location.origin,
      allowedImagePrefixes: [`${window.location.origin}/`],
      allowedLinkPrefixes: [`${window.location.origin}/`],
      allowDataImages: false,
    },
  ],
];

const markdownUrlTransform: UrlTransform = (url, key, node) => {
  if (key === 'href' && !/^(https?:|\/|#)/i.test(url)) return null;
  return defaultUrlTransform(url, key, node);
};

/** Turn [[Title]] into a same-page link and [S1] into a citation link. */
function preprocess(md: string, withCitations: boolean) {
  let out = md.replace(/\[\[([^\]\n]{1,200})\]\]/g, (_m, t: string) => `[${t.trim()}](#note=${encodeURIComponent(t.trim())})`);
  if (withCitations) out = out.replace(/\[(S\d{1,2})\](?!\()/g, (_m, r: string) => `[${r}](#cite=${r})`);
  return out;
}

interface Props {
  children: string;
  className?: string;
  onWikiLink?: (title: string) => void;
  onCitation?: (ref: string) => void;
  citations?: boolean;
}

export function Markdown({ children, className, onWikiLink, onCitation, citations = false }: Props) {
  // Streamdown renders links as its own buttons, so links are handled here:
  // [[wiki]] links open the note, [S1] citations jump to their source, and any
  // other same-origin link is a plain anchor (the harden plugin already removed
  // off-site links).
  const components = useMemo<StreamdownProps['components']>(
    () => ({
      a: ({ href, children: label }: AnchorHTMLAttributes<HTMLAnchorElement> & { children?: ReactNode }) => {
        const url = href ?? '';
        const hash = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
        if (hash.startsWith('note=')) {
          const title = decodeURIComponent(hash.slice(5));
          return (
            <button type="button" className="kb-wiki" onClick={() => onWikiLink?.(title)} title={`Open “${title}”`}>
              {label}
            </button>
          );
        }
        if (hash.startsWith('cite=')) {
          const ref = hash.slice(5);
          return (
            <button type="button" className="kb-cite" onClick={() => onCitation?.(ref)} title={`Show source ${ref}`}>
              {ref}
            </button>
          );
        }
        return (
          <a href={url} className="text-[#0B2026] underline" rel="noopener noreferrer">
            {label}
          </a>
        );
      },
    }),
    [onWikiLink, onCitation]
  );
  return (
    <div className={`kb-markdown ${className ?? ''}`}>
      <Streamdown animated={false} rehypePlugins={markdownRehypePlugins} urlTransform={markdownUrlTransform} components={components}>
        {preprocess(children, citations)}
      </Streamdown>
    </div>
  );
}
