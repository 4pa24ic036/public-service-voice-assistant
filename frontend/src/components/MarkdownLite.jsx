import { Fragment } from 'react';

const INLINE_RE = /(\*\*[^*\n]+\*\*|https?:\/\/[^\s<>()]+)/g;
const TRAILING_PUNCT = /[.,;:!?]+$/;

function renderInline(text, keyPrefix) {
  const nodes = [];
  let lastIndex = 0;
  let match;
  INLINE_RE.lastIndex = 0;
  while ((match = INLINE_RE.exec(text)) !== null) {
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    const token = match[0];
    if (token.startsWith('**')) {
      nodes.push(<strong key={`${keyPrefix}-b-${match.index}`}>{token.slice(2, -2)}</strong>);
    } else {
      let url = token;
      let trailing = '';
      const punct = url.match(TRAILING_PUNCT);
      if (punct) {
        trailing = punct[0];
        url = url.slice(0, -trailing.length);
      }
      if (/^https?:\/\/[^\s]+$/i.test(url)) {
        nodes.push(
          <a key={`${keyPrefix}-a-${match.index}`} href={url} target="_blank" rel="noopener noreferrer">
            {url}
          </a>,
        );
      } else {
        nodes.push(url);
      }
      if (trailing) nodes.push(trailing);
    }
    lastIndex = match.index + token.length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes;
}

/**
 * Tiny, safe markdown renderer for assistant answers. Supports paragraphs,
 * bold text, bullet/numbered lists and auto-linked http(s) URLs. It never
 * uses dangerouslySetInnerHTML.
 */
export default function MarkdownLite({ content }) {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const blocks = [];
  let index = 0;
  let blockKey = 0;

  while (index < lines.length) {
    const line = lines[index];
    const trimmed = line.trim();

    if (!trimmed) {
      index += 1;
      continue;
    }

    // Bullet list
    if (/^[-•*]\s+/.test(trimmed)) {
      const items = [];
      while (index < lines.length && /^[-•*]\s+/.test(lines[index].trim())) {
        items.push(lines[index].trim().replace(/^[-•*]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ul key={`ul-${blockKey}`} className="md-list md-list--bullet">
          {items.map((item, i) => (
            <li key={i}>{renderInline(item, `ul-${blockKey}-${i}`)}</li>
          ))}
        </ul>,
      );
      blockKey += 1;
      continue;
    }

    // Numbered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items = [];
      let start = 1;
      let first = true;
      while (index < lines.length && /^\d+[.)]\s+/.test(lines[index].trim())) {
        const item = lines[index].trim();
        if (first) {
          start = parseInt(item, 10) || 1;
          first = false;
        }
        items.push(item.replace(/^\d+[.)]\s+/, ''));
        index += 1;
      }
      blocks.push(
        <ol key={`ol-${blockKey}`} className="md-list md-list--numbered" start={start}>
          {items.map((item, i) => (
            <li key={i}>{renderInline(item, `ol-${blockKey}-${i}`)}</li>
          ))}
        </ol>,
      );
      blockKey += 1;
      continue;
    }

    // Heading-style lines (### Title) degrade to a bold paragraph.
    if (/^#{1,6}\s+/.test(trimmed)) {
      blocks.push(
        <p key={`h-${blockKey}`} className="md-heading">
          {renderInline(trimmed.replace(/^#{1,6}\s+/, ''), `h-${blockKey}`)}
        </p>,
      );
      blockKey += 1;
      index += 1;
      continue;
    }

    // Paragraph: collect consecutive plain lines.
    const paragraph = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !/^[-•*]\s+/.test(lines[index].trim()) &&
      !/^\d+[.)]\s+/.test(lines[index].trim()) &&
      !/^#{1,6}\s+/.test(lines[index].trim())
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push(
      <p key={`p-${blockKey}`} className="md-para">
        {paragraph.map((part, i) => (
          <Fragment key={i}>
            {i > 0 && <br />}
            {renderInline(part, `p-${blockKey}-${i}`)}
          </Fragment>
        ))}
      </p>,
    );
    blockKey += 1;
  }

  return <div className="md">{blocks}</div>;
}
