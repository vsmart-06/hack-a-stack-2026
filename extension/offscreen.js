// Capture + WebSocket run here so getDisplayMedia is not tied to the page tab.
const WS_URL = "ws://localhost:8080/ws";
// const WS_URL = "wss://YOUR-NGROK-SUBDOMAIN.ngrok-free.app/ws";

let sessionActive = false;
let framesPaused = false;
let uiTabId = null;
let mediaStream = null;
let captureVideo = null;
let captureCanvas = null;
let captureCtx = null;
let frameIntervalId = null;
let socket = null;

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "OFFSCREEN_START_CAPTURE") {
    uiTabId = message.uiTabId;
    framesPaused = false;
    startCapture()
      .then(() => sendResponse({ ok: true }))
      .catch(() => {
        chrome.runtime.sendMessage({ type: "CAPTURE_CANCELLED", uiTabId });
        sendResponse({ ok: false });
      });
    return true;
  }

  if (message.type === "OFFSCREEN_STOP") {
    stopCapture(true);
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "PAUSE_FRAME_STREAM") {
    framesPaused = true;
    sendResponse({ ok: true });
    return true;
  }

  if (message.type === "RESUME_FRAME_STREAM") {
    framesPaused = false;
    sendResponse({ ok: true });
    return true;
  }
});

async function startCapture() {
  if (sessionActive) {
    stopCapture(false);
  }

  mediaStream = await navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio: false,
  });

  captureVideo = document.createElement("video");
  captureVideo.srcObject = mediaStream;
  captureVideo.muted = true;
  captureVideo.playsInline = true;
  await captureVideo.play();

  captureCanvas = document.createElement("canvas");
  captureCanvas.width = 1280;
  captureCanvas.height = 720;
  captureCtx = captureCanvas.getContext("2d");

  socket = new WebSocket(WS_URL);

  socket.addEventListener("open", () => {
    console.info("[Remembrall] WebSocket connected", WS_URL);
    sessionActive = true;
    chrome.runtime.sendMessage({ type: "CAPTURE_STARTED", uiTabId });
    startFrameLoop();
  });

  socket.addEventListener("message", (event) => {
    try {
      const payload = JSON.parse(event.data);
      if (payload.type === "quiz" && Array.isArray(payload.questions)) {
        chrome.runtime.sendMessage({
          type: "SHOW_QUIZ",
          uiTabId,
          questions: payload.questions,
        });
      }
    } catch {
      // Minimal error handling per spec
    }
  });

  socket.addEventListener("close", () => {
    console.warn("[Remembrall] WebSocket closed");
    stopCapture(false);
  });
  socket.addEventListener("error", (event) => {
    console.error("[Remembrall] WebSocket error", event);
    stopCapture(false);
  });

  mediaStream.getVideoTracks()[0]?.addEventListener("ended", () => stopCapture(true));
}

function startFrameLoop() {
  frameIntervalId = window.setInterval(() => {
    if (!sessionActive || framesPaused || !socket || socket.readyState !== WebSocket.OPEN) {
      return;
    }
    if (!captureVideo || !captureCtx) return;

    captureCtx.drawImage(captureVideo, 0, 0, captureCanvas.width, captureCanvas.height);
    const dataUrl = captureCanvas.toDataURL("image/jpeg", 0.6);
    const base64 = dataUrl.split(",")[1] || dataUrl;
    const payload = JSON.stringify({ type: "frame", data: base64 });
    socket.send(payload);
    console.debug("[Remembrall] Frame sent, bytes:", payload.length);
  }, 1000);
}

function stopCapture(notifyUi) {
  if (!sessionActive && !mediaStream) return;

  const tabId = uiTabId;
  sessionActive = false;
  framesPaused = false;

  if (frameIntervalId) {
    clearInterval(frameIntervalId);
    frameIntervalId = null;
  }

  if (socket) {
    socket.close();
    socket = null;
  }

  mediaStream?.getTracks().forEach((track) => track.stop());
  mediaStream = null;
  captureVideo = null;
  captureCanvas = null;
  captureCtx = null;

  if (notifyUi && tabId) {
    chrome.runtime.sendMessage({ type: "CAPTURE_STOPPED", uiTabId: tabId });
  }
}
