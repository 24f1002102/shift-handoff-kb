// Hardened markdown renderer. The harden/urlTransform setup is MODIFIED from
// databricks/app-templates rag-chat ChatPage.tsx (DB license, see LICENSE-DATABRICKS);
// [[wiki link]] and [S1] citation handling added in Dec 2026.
import { Streamdown, defaultRehypePlugins, defaultUrlTransform, type StreamdownProps, type UrlTransform } from 'streamdown';
import { useCallback, type MouseEvent } from 'react';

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
  resolvedTitles?: Set<string>;
}

export function Markdown({ children, className, onWikiLink, onCitation, citations = false }: Props) {
  const onClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const a = (e.target as HTMLElement).closest('a');
      if (!a) return;
      const href = a.getAttribute('href') ?? '';
      const hash = href.includes('#') ? href.slice(href.indexOf('#') + 1) : '';
      if (hash.startsWith('note=')) {
        e.preventDefault();
        onWikiLink?.(decodeURIComponent(hash.slice(5)));
      } else if (hash.startsWith('cite=')) {
        e.preventDefault();
        onCitation?.(hash.slice(5));
      }
    },
    [onWikiLink, onCitation]
  );
  return (
    <div onClick={onClick} className={`kb-markdown ${className ?? ''}`}>
      <Streamdown animated={false} rehypePlugins={markdownRehypePlugins} urlTransform={markdownUrlTransform}>
        {preprocess(children, citations)}
      </Streamdown>
    </div>
  );
}
