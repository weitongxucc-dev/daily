import assert from "node:assert/strict";
import test from "node:test";
import ipc from "../desktop-ipc.cjs";

for (const page of ["http://127.0.0.1:12345/", "http://127.0.0.1:12345/island.html"]) {
  test("桌面 IPC 匹配已登记窗口、主帧和页面 " + new URL(page).pathname, () => {
    const contents = { mainFrame: { url: page } };
    const other = { mainFrame: { url: page } };
    const allowed = (sender, senderFrame) => ipc.matchesDesktopSender({ sender, senderFrame }, contents, page);
    assert.equal(allowed(contents, contents.mainFrame), true);
    contents.mainFrame.url = page + "#session";
    assert.equal(allowed(contents, contents.mainFrame), true);
    assert.equal(allowed(other, other.mainFrame), false);
    assert.equal(allowed(contents, { url: page }), false);
    assert.equal(allowed(contents, null), false);
    for (const url of ["about:blank", "http://127.0.0.1:12346/", page + "?view=other", page + "other"]) {
      contents.mainFrame.url = url;
      assert.equal(allowed(contents, contents.mainFrame), false);
    }
  });
}
