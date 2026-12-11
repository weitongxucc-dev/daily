// BrowserWindow identity, top-level frame identity and the registered page must all match.
// A hash only selects a view inside the same document.
function matchesDesktopSender(event, contents, page) {
  const frame = event.senderFrame;
  return event.sender === contents && Boolean(frame) && frame === contents.mainFrame &&
    typeof frame.url === "string" && frame.url.split("#")[0] === page;
}

module.exports = { matchesDesktopSender };
