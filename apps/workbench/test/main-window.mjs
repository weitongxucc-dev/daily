// The status island may be the first BrowserWindow on Windows and macOS.
export async function workbenchWindow(app, base, path = "/") {
  const waitForHost = async (page) => {
    await page.waitForURL(base + path, { timeout: 15000 });
    return page;
  };
  await app.firstWindow();
  return Promise.any([
    ...app.windows().map(waitForHost),
    app.context().waitForEvent("page", { timeout: 15000 }).then(waitForHost),
  ]);
}
