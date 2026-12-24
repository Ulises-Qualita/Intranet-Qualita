import { expect, test } from "@playwright/test";

// La pantalla pública en los tamaños donde se rompe primero: nada más ancho que la
// pantalla y campos de 16 px o más (con menos, iOS agranda la página al tocarlos).
const SIZES = [
  { width: 320, height: 568 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 844, height: 390 },
];

for (const size of SIZES) {
  test(`login entra en ${size.width}×${size.height}`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto("/login");
    await expect(page.getByLabel("Mail")).toBeVisible();

    const found = await page.evaluate(() => {
      const width = document.documentElement.clientWidth;
      return {
        overflow: Math.max(0, document.documentElement.scrollWidth - width),
        outside: [...document.querySelectorAll("a, button, input, h1, h2, p, label")]
          .map((e) => ({ tag: e.tagName, box: e.getBoundingClientRect() }))
          .filter(({ box }) => box.width > 0 && (box.left < -1 || box.right > width + 1))
          .map(({ tag }) => tag),
        smallInputs: width > 820
          ? 0
          : [...document.querySelectorAll("input:not([type=hidden])")].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length,
      };
    });
    expect(found).toEqual({ overflow: 0, outside: [], smallInputs: 0 });
  });
}
