// Rich-text (HTML) email bodies. The editor (src/components/RichTextEditor.tsx) writes HTML; older templates and
// actions hold plain text, which is still accepted and turned into HTML when it is sent.
// Pure: used by the server (save, send) and by the browser (preview, outbox).
import sanitizeHtml from "sanitize-html";
import { PLACEHOLDER_RE } from "./template";
import type { RecordData } from "./types";
import { formatValue } from "./values";

const BLOCK_TAGS = ["p", "h1", "h2", "h3", "h4", "ul", "ol", "li", "blockquote", "pre", "hr", "div", "table"];

/** The tags and attributes an email body may keep; everything else is removed. */
const SANITIZE: sanitizeHtml.IOptions = {
  allowedTags: [...BLOCK_TAGS.filter((t) => t !== "div" && t !== "table"), "br", "strong", "b", "em", "i", "u", "s", "strike", "code", "a", "span"],
  allowedAttributes: { a: ["href", "target", "rel"] },
  allowedSchemes: ["http", "https", "mailto", "tel"],
  allowProtocolRelative: false,
  transformTags: {
    a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer" } }),
  },
};

/** True when the body was written in the rich-text editor (it starts with a block tag). */
export function isHtml(body: string | null | undefined): boolean {
  return new RegExp(`^\\s*<(${BLOCK_TAGS.join("|")}|br)[\\s/>]`, "i").test(body ?? "");
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Removes scripts, styles, event handlers and unsafe links from an HTML body. */
export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, SANITIZE).trim();
}

/** Plain text as HTML: blank lines start a paragraph, single line breaks become <br>. */
export function textToHtml(text: string): string {
  const paragraphs = text.replace(/\r\n?/g, "\n").trim().split(/\n{2,}/);
  return paragraphs
    .filter((p) => p.trim())
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** Any body as safe HTML: rich-text bodies are sanitized, plain-text ones converted. */
export function toEmailHtml(body: string): string {
  return isHtml(body) ? sanitizeEmailHtml(body) : textToHtml(body);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** The text version of an HTML body: the plain-text part of the email and the outbox/list summary. */
export function htmlToText(html: string): string {
  if (!isHtml(html)) return html;
  const marked = sanitizeEmailHtml(html)
    // Links keep their address when it differs from their text: "Fill the form (https://...)".
    .replace(/<a\b[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (_, href: string, text: string) => {
      const label = text.replace(/<[^>]+>/g, "");
      return decodeEntities(label).trim() === decodeEntities(href).trim() ? text : `${text} (${href})`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<\/(li|h[1-4]|pre)>/gi, "\n")
    .replace(/<hr\s*\/?>/gi, "\n---\n")
    .replace(/<\/(p|blockquote|ul|ol)>/gi, "\n\n");
  const text = sanitizeHtml(marked, { allowedTags: [], allowedAttributes: {} });
  return decodeEntities(text)
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** True when a body has no text in it, e.g. the editor's empty "<p></p>". */
export function isBlank(body: string | null | undefined): boolean {
  return !htmlToText(body ?? "").trim();
}

/**
 * Fills {{placeholders}} in an HTML body. Values are HTML-escaped, so a row value can't add markup; the result
 * is sanitized again, so a value placed in a link (href="{{website}}") can't become a javascript: link.
 */
export function renderHtmlTemplate(template: string, data: Record<string, RecordData[string] | string>): string {
  const filled = toEmailHtml(template).replace(PLACEHOLDER_RE, (_, key: string) => escapeHtml(formatValue(data[key])));
  return sanitizeEmailHtml(filled);
}
