import type { Page } from "@playwright/test";

/** Firefox before 121 and Chrome before 105 throw on :has() in a selector. Only the page's own code is affected: Playwright looks for elements in a world apart. */
export const withoutHas = (page: Page) => page.addInitScript(() => {
  for (const proto of [Document.prototype, DocumentFragment.prototype, Element.prototype] as unknown as Record<string, unknown>[]) for (const name of ["querySelector", "querySelectorAll", "matches", "closest"]) {
    const own = proto[name];
    if (typeof own === "function") proto[name] = function (this: unknown, selector: string) {
      if (selector.includes(":has(")) throw new DOMException(`'${selector}' is not a valid selector`, "SyntaxError");
      return own.call(this, selector);
    };
  }
});
