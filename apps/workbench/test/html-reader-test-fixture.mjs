export async function sourceHtmlFrame(page, origin) {
  const endpoint = origin + "/html-review-frame";
  if ((await page.request.get(endpoint)).ok()) return;
  await page.route(endpoint, route => route.fulfill({
    contentType: "text/html",
    headers: { "Content-Security-Policy": "default-src 'none'; script-src 'none'; img-src data:; " +
      "style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'; form-action 'none'" },
    body: "<!doctype html><html><head><meta charset=utf-8></head><body></body></html>",
  }));
}
