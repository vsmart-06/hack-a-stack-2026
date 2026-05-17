const OFFSCREEN_URL = "offscreen.html";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;

  await ensureOffscreenDocument();
  await ensureContentScript(tab.id);

  await sendToOffscreen({
    type: "OFFSCREEN_START_CAPTURE",
    uiTabId: tab.id,
  });
});

async function sendToOffscreen(message, retries = 8) {
  for (let attempt = 0; attempt < retries; attempt += 1) {
    try {
      await chrome.runtime.sendMessage(message);
      return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "STOP_SESSION") {
    chrome.runtime.sendMessage({ type: "OFFSCREEN_STOP" });
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "PAUSE_FRAME_STREAM" || message.type === "RESUME_FRAME_STREAM") {
    chrome.runtime.sendMessage({ type: message.type });
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "CAPTURE_STARTED" && message.uiTabId) {
    chrome.tabs
      .sendMessage(message.uiTabId, { type: "SESSION_STARTED" })
      .catch(() => {});
    return;
  }

  if (message.type === "CAPTURE_STOPPED" && message.uiTabId) {
    chrome.tabs
      .sendMessage(message.uiTabId, { type: "SESSION_STOPPED" })
      .catch(() => {});
    return;
  }

  if (message.type === "CAPTURE_CANCELLED" && message.uiTabId) {
    chrome.tabs
      .sendMessage(message.uiTabId, { type: "SESSION_STOPPED" })
      .catch(() => {});
    return;
  }

  if (message.type === "SHOW_QUIZ" && message.uiTabId) {
    chrome.tabs
      .sendMessage(message.uiTabId, {
        type: "SHOW_QUIZ",
        questions: message.questions,
      })
      .catch(() => {});
    return;
  }
});

async function ensureOffscreenDocument() {
  const offscreenUrl = chrome.runtime.getURL(OFFSCREEN_URL);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [offscreenUrl],
  });

  if (contexts.length > 0) return;

  await chrome.offscreen.createDocument({
    url: OFFSCREEN_URL,
    reasons: ["DISPLAY_MEDIA", "BLOBS"],
    justification: "Screen capture and frame streaming for lecture checkpoints",
  });
}

async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "PING" });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
  }
}
