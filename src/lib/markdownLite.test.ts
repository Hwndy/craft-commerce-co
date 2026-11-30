import { describe, expect, it } from "vitest";

import { renderMarkdownLite } from "./markdownLite";

describe("renderMarkdownLite", () => {
  it("returns an empty string for empty/whitespace-only input", () => {
    expect(renderMarkdownLite("")).toBe("");
    expect(renderMarkdownLite("   \n  ")).toBe("");
  });

  it("wraps a single paragraph in <p>", () => {
    expect(renderMarkdownLite("Hello world")).toBe("<p>Hello world</p>");
  });

  it("renders **bold** and *italic*", () => {
    expect(renderMarkdownLite("**bold** and *italic*")).toBe("<p><strong>bold</strong> and <em>italic</em></p>");
  });

  it("renders a safe http(s) link", () => {
    expect(renderMarkdownLite("[ALL LIFE](https://alllifeworks.com)")).toBe(
      '<p><a href="https://alllifeworks.com" target="_blank" rel="noreferrer noopener">ALL LIFE</a></p>'
    );
  });

  // The output is set via dangerouslySetInnerHTML (PageForm's own live
  // preview) — a scheme other than http(s) rendered as a real href would
  // be a genuine injection vector, not just a cosmetic miss.
  it("refuses a javascript: URL — renders the link text only, not a clickable link", () => {
    expect(renderMarkdownLite("[click me](javascript:xss)")).toBe("<p>click me</p>");
  });

  it("escapes real HTML in the input instead of letting it through", () => {
    expect(renderMarkdownLite("<script>alert(1)</script>")).toBe(
      "<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>"
    );
  });

  it("splits on a blank line into separate paragraphs, and keeps a single newline as <br />", () => {
    expect(renderMarkdownLite("Line one\nLine two\n\nSecond paragraph")).toBe(
      "<p>Line one<br />Line two</p><p>Second paragraph</p>"
    );
  });
});
