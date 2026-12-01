/**
 * Turns locale copy (which holds inline HTML for the website) into plain text
 * for an agent. Links keep their target, made absolute against `origin`, so
 * the agent can pass them on; in-page anchors ("#contact") only keep the text.
 */
export function htmlToText(html: string, origin: string): string {
  return html
    .replace(
      /<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi,
      (_match, href: string, text: string) => {
        if (!href || href.startsWith("#")) return text;
        const url = href.startsWith("/") ? `${origin}${href}` : href;
        return `${text} (${url})`;
      },
    )
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
