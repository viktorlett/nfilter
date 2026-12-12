import { describe, expect, it } from "vitest";
import { escapeHtml, htmlToText, isBlank, isHtml, renderHtmlTemplate, sanitizeEmailHtml, textToHtml, toEmailHtml } from "@/lib/rich-text";

describe("isHtml", () => {
  it.each([
    ["<p>Hi</p>", true],
    ["  <h2>Title</h2>", true],
    ["<ul><li>a</li></ul>", true],
    ["<br>", true],
    ["Hi {{name}}", false],
    ["Hi <b>there</b>", false],
    ["<3 you", false],
    ["", false],
  ])("%j -> %s", (body, expected) => {
    expect(isHtml(body)).toBe(expected);
  });

  it("is false for null and undefined", () => {
    expect(isHtml(null)).toBe(false);
    expect(isHtml(undefined)).toBe(false);
  });
});

describe("escapeHtml", () => {
  it("escapes the five special characters", () => {
    expect(escapeHtml(`<a href="x">Tom & Jerry's</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;Tom &amp; Jerry&#39;s&lt;/a&gt;");
  });
});

describe("sanitizeEmailHtml", () => {
  it("keeps formatting the editor writes", () => {
    const html = "<h2>Hi</h2><p><strong>b</strong> <em>i</em> <u>u</u> <s>s</s> <code>c</code></p><ul><li><p>one</p></li></ul><ol><li>two</li></ol><blockquote><p>q</p></blockquote><hr>";
    expect(sanitizeEmailHtml(html)).toBe(html.replace("<hr>", "<hr />"));
  });

  it("removes scripts, styles, event handlers and unknown tags", () => {
    expect(sanitizeEmailHtml(`<p onclick="x()" style="color:red">Hi<script>alert(1)</script><img src=x onerror=alert(1)></p><style>p{}</style><iframe src="x"></iframe>`)).toBe("<p>Hi</p>");
  });

  it("drops unsafe link schemes and opens safe links in a new tab", () => {
    expect(sanitizeEmailHtml(`<p><a href="javascript:alert(1)">x</a></p>`)).toBe(`<p><a target="_blank" rel="noopener noreferrer">x</a></p>`);
    expect(sanitizeEmailHtml(`<p><a href="https://a.com" target="_self">x</a></p>`)).toBe(`<p><a href="https://a.com" target="_blank" rel="noopener noreferrer">x</a></p>`);
    expect(sanitizeEmailHtml(`<p><a href="mailto:a@b.com">x</a></p>`)).toContain(`href="mailto:a@b.com"`);
  });

  it("keeps a placeholder used as a link address", () => {
    expect(sanitizeEmailHtml(`<p><a href="{{form_link}}">Fill the form</a></p>`)).toContain(`href="{{form_link}}"`);
  });
});

describe("textToHtml / toEmailHtml", () => {
  it("turns blank lines into paragraphs and line breaks into <br>", () => {
    expect(textToHtml("Hi {{name}},\n\nLine one\nLine two\r\n\r\n\n")).toBe("<p>Hi {{name}},</p><p>Line one<br>Line two</p>");
  });

  it("escapes markup in plain text", () => {
    expect(textToHtml("a < b & <script>")).toBe("<p>a &lt; b &amp; &lt;script&gt;</p>");
  });

  it("sanitizes rich-text bodies and converts plain ones", () => {
    expect(toEmailHtml("<p>Hi<script>x</script></p>")).toBe("<p>Hi</p>");
    expect(toEmailHtml("Hi\nthere")).toBe("<p>Hi<br>there</p>");
  });
});

describe("htmlToText", () => {
  it("keeps paragraphs, line breaks, lists and link addresses", () => {
    const html = `<h2>News</h2><p>Hi <strong>Ann</strong> &amp; co,<br>welcome.</p><ul><li><p>one</p></li><li><p>two</p></li></ul><p><a href="https://x.com/f">Fill the form</a> or <a href="https://y.com">https://y.com</a></p>`;
    expect(htmlToText(html)).toBe("News\nHi Ann & co,\nwelcome.\n\n- one\n\n- two\n\nFill the form (https://x.com/f) or https://y.com");
  });

  it("decodes entities", () => {
    expect(htmlToText("<p>&lt;b&gt; &#39;x&#39; &#x41; &nbsp;</p>")).toBe("<b> 'x' A");
  });

  it("returns plain text unchanged", () => {
    expect(htmlToText("Hi <there>\n\nbye")).toBe("Hi <there>\n\nbye");
  });
});

describe("isBlank", () => {
  it.each([
    ["", true],
    ["<p></p>", true],
    ["<p> <br></p>", true],
    ["   ", true],
    ["<p>x</p>", false],
    ["x", false],
  ])("%j -> %s", (body, expected) => {
    expect(isBlank(body)).toBe(expected);
  });
});

describe("renderHtmlTemplate", () => {
  it("fills placeholders and escapes the values", () => {
    expect(renderHtmlTemplate("<p>Hi <strong>{{name}}</strong></p>", { name: "<b>Ann</b> & Co" })).toBe("<p>Hi <strong>&lt;b&gt;Ann&lt;/b&gt; &amp; Co</strong></p>");
  });

  it("fills a link address and drops it when a value makes it unsafe", () => {
    const tpl = `<p><a href="{{url}}">open</a></p>`;
    expect(renderHtmlTemplate(tpl, { url: "https://f.com/?a=1&b=2" })).toBe(`<p><a href="https://f.com/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">open</a></p>`);
    expect(renderHtmlTemplate(tpl, { url: "javascript:alert(1)" })).toBe(`<p><a target="_blank" rel="noopener noreferrer">open</a></p>`);
    // A quote in the value stays inside the address; it can't add an attribute.
    expect(renderHtmlTemplate(tpl, { url: `" onclick="x` })).toBe(`<p><a href="&quot; onclick=&quot;x" target="_blank" rel="noopener noreferrer">open</a></p>`);
  });

  it("fills plain-text bodies as HTML too", () => {
    expect(renderHtmlTemplate("Hi {{name}}\nbye", { name: "<Ann>" })).toBe("<p>Hi &lt;Ann&gt;<br />bye</p>");
  });

  it("formats missing and typed values like renderTemplate", () => {
    expect(renderHtmlTemplate("<p>{{missing}}|{{n}}|{{ok}}</p>", { n: 3, ok: true })).toBe("<p>|3|" + renderOk() + "</p>");
  });
});

// formatValue(true) is the same text as the plain-text template gives.
import { renderTemplate } from "@/lib/template";
function renderOk() {
  return renderTemplate("{{ok}}", { ok: true });
}
