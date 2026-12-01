import { describe, expect, it } from "vitest";

import { htmlToText } from "./text";

const ORIGIN = "https://splashplay.es";

describe("htmlToText", () => {
  it("keeps external links with their URL", () => {
    expect(
      htmlToText(
        'Message us on <a href="https://wa.me/34641671670" target="_blank">WhatsApp</a>.',
        ORIGIN,
      ),
    ).toBe("Message us on WhatsApp (https://wa.me/34641671670).");
  });

  it("makes site-relative links absolute", () => {
    expect(
      htmlToText('See <a href="/en/corporate">team building</a>', ORIGIN),
    ).toBe("See team building (https://splashplay.es/en/corporate)");
  });

  it("drops in-page anchors but keeps their text", () => {
    expect(
      htmlToText('The map is in <a href="#contact">Contact</a>.', ORIGIN),
    ).toBe("The map is in Contact.");
  });

  it("turns line breaks into newlines and strips other tags", () => {
    expect(
      htmlToText(
        "<strong>1.5 h</strong> | Adults<br><br>No skills <em>needed</em>",
        ORIGIN,
      ),
    ).toBe("1.5 h | Adults\n\nNo skills needed");
  });
});
