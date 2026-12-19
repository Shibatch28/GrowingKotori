(() => {
  const IDLE_MS = 30 * 1000;
  const MSG_KEY = "__growingKotori";
  const ACTIVITY_EVENTS = [
    "mousemove",
    "mousedown",
    "keydown",
    "wheel",
    "scroll",
    "touchstart",
    "pointerdown",
  ];

  // In sub-frames, just forward user activity to the top frame.
  if (window !== window.top) {
    let last = 0;
    const forward = () => {
      const now = Date.now();
      if (now - last < 1000) return;
      last = now;
      window.top.postMessage({ [MSG_KEY]: "activity" }, "*");
    };
    ACTIVITY_EVENTS.forEach((e) =>
      window.addEventListener(e, forward, { capture: true, passive: true }),
    );
    return;
  }

  const playerUrl = chrome.runtime.getURL("player.html");
  const playerOrigin = new URL(playerUrl).origin;
  let timer = null;
  let frame = null;
  let finished = false; // playback ended and the last frame is being shown

  function onActivity() {
    // Once stopped on the last frame, the next user input dismisses it.
    if (finished) hide();
    else resetTimer();
  }

  function resetTimer() {
    clearTimeout(timer);
    timer = null;
    if (frame || document.visibilityState !== "visible" || isFullscreen())
      return;
    timer = setTimeout(show, IDLE_MS);
  }

  // True while something on the page (e.g. a video, or an iframe such as a
  // YouTube embed) is in fullscreen mode.
  function isFullscreen() {
    return !!(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function onFullscreenChange() {
    // Never show over fullscreen content; restart the count when it exits.
    if (isFullscreen() && frame) hide();
    else resetTimer();
  }

  function show() {
    timer = null;
    if (frame || isFullscreen()) return;
    frame = document.createElement("iframe");
    frame.src = playerUrl;
    frame.setAttribute("allow", "autoplay");
    frame.setAttribute("aria-hidden", "true");
    frame.tabIndex = -1;
    const style = {
      position: "fixed",
      left: "0",
      bottom: "0",
      width: "0",
      height: "0",
      border: "0",
      margin: "0",
      padding: "0",
      background: "transparent",
      "color-scheme": "normal",
      "pointer-events": "none",
      "z-index": "2147483647",
    };
    for (const [k, v] of Object.entries(style))
      frame.style.setProperty(k, v, "important");
    document.documentElement.appendChild(frame);
  }

  function hide() {
    if (frame) frame.remove();
    frame = null;
    finished = false;
    resetTimer();
  }

  window.addEventListener("message", (ev) => {
    const data = ev.data;
    if (!data || typeof data !== "object" || !(MSG_KEY in data)) return;
    if (data[MSG_KEY] === "activity") {
      onActivity();
      return;
    }
    if (
      ev.origin !== playerOrigin ||
      !frame ||
      ev.source !== frame.contentWindow
    )
      return;
    if (data[MSG_KEY] === "size") {
      // Native size in CSS pixels.
      frame.style.setProperty("width", `${data.width}px`, "important");
      frame.style.setProperty("height", `${data.height}px`, "important");
    } else if (data[MSG_KEY] === "ended") {
      finished = true;
    } else if (data[MSG_KEY] === "error") {
      hide();
    }
  });

  ACTIVITY_EVENTS.forEach((e) =>
    window.addEventListener(e, onActivity, { capture: true, passive: true }),
  );
  document.addEventListener("visibilitychange", resetTimer);
  document.addEventListener("fullscreenchange", onFullscreenChange);
  document.addEventListener("webkitfullscreenchange", onFullscreenChange);
  resetTimer();
})();
