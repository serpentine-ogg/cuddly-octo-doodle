/* Firefox MV3 background script. Access is limited to the MyLab and TDX hosts. */

const SCAN_HOSTS = new Set(["mylab.pearson.com", "tdx.acs.pearson.com"]);
const SCAN_ORIGINS = ["https://mylab.pearson.com/*", "https://tdx.acs.pearson.com/*"];
const REGISTERED_SCRIPT_ID = "pma-mylab-question-frames";
const lastScannedFrameIds = new Map();

function safeUrl(url) {
  try {
    const parsed = new URL(url);
    return { host: parsed.hostname, protocol: parsed.protocol };
  } catch {
    return { host: "", protocol: "" };
  }
}

async function getTabFrames(tabId) {
  try {
    const frames = await browser.webNavigation.getAllFrames({ tabId });
    return frames && frames.length ? frames : [{ frameId: 0, parentFrameId: -1, url: "" }];
  } catch {
    return [{ frameId: 0, parentFrameId: -1, url: "" }];
  }
}

async function askFrame(tabId, frameId, message) {
  try {
    return await browser.tabs.sendMessage(tabId, message, { frameId });
  } catch {
    return null;
  }
}

async function injectScanner(tabId, frameId) {
  try {
    const injected = await browser.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ["content.js"]
    });
    const frameResult = injected?.find((item) => item.frameId === frameId) || injected?.[0];
    if (frameResult?.error) return { injected: false, error: String(frameResult.error?.message || frameResult.error).slice(0, 240) };
    return { injected: Boolean(frameResult), error: frameResult ? "" : "Firefox returned no injection result." };
  } catch (error) {
    return { injected: false, error: String(error?.message || error).slice(0, 240) };
  }
}

async function getPermissionStatus() {
  const status = {};
  for (const [key, origin] of Object.entries({ mylab: SCAN_ORIGINS[0], tdx: SCAN_ORIGINS[1] })) {
    try { status[key] = await browser.permissions.contains({ origins: [origin] }); }
    catch { status[key] = false; }
  }
  return status;
}

async function registerEmbeddedFrameScanner() {
  try {
    const existing = await browser.scripting.getRegisteredContentScripts({ ids: [REGISTERED_SCRIPT_ID] });
    if (existing?.length) return { ok: true, newlyRegistered: false, detail: "Already registered for embedded frames." };

    await browser.scripting.registerContentScripts([{
      id: REGISTERED_SCRIPT_ID,
      matches: SCAN_ORIGINS,
      js: ["content.js"],
      allFrames: true,
      // Firefox accepts matchOriginAsFallback for inherited and opaque embedded-frame origins.
      matchOriginAsFallback: true,
      runAt: "document_idle",
      persistAcrossSessions: false
    }]);
    return { ok: true, newlyRegistered: true, detail: "Registered for Pearson-created about:blank, srcdoc, data, and blob frames on the approved parent origins." };
  } catch (error) {
    return { ok: false, newlyRegistered: false, detail: String(error?.message || error).slice(0, 240) };
  }
}

browser.runtime.onMessage.addListener((message) => {
  if (!message || !message.fromPopup) return undefined;

  if (message.type === "PMA_SCAN_ACTIVE_TAB") {
    return (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const tabUrl = tab?.url || "";
      const tabInfo = safeUrl(tabUrl);
      if (!tab?.id || tabInfo.protocol !== "https:" || tabInfo.host !== "mylab.pearson.com") {
        return { ok: false, error: "Open MyLab Math at mylab.pearson.com before scanning." };
      }

      const permissions = await getPermissionStatus();
      if (!permissions.mylab || !permissions.tdx) {
        return {
          ok: false,
          error: "MyLab and TDX page access are both required. Use Read current question and approve the Firefox permission prompt.",
          diagnostics: { version: "0.1.22", tabHost: tabInfo.host, frameCount: 0, respondingFrameCount: 0, permissions, frames: [] }
        };
      }

      const registration = await registerEmbeddedFrameScanner();
      const frames = await getTabFrames(tab.id);
      const blankFrames = frames.filter((frame) => !safeUrl(frame.url || "").host);
      const frameResults = await Promise.all(frames.map(async (frame) => {
        const frameUrl = frame.url || (frame.frameId === 0 ? tabUrl : "");
        const info = safeUrl(frameUrl);
        if (!SCAN_HOSTS.has(info.host) || info.protocol !== "https:") {
          const isBlank = !info.host;
          return {
            frameId: frame.frameId,
            parentFrameId: frame.parentFrameId,
            host: info.host || (frame.frameId === 0 ? tabInfo.host : "blank / opaque"),
            eligible: false,
            injected: false,
            responded: false,
            skipReason: isBlank
              ? "Blank/opaque frame deferred to the registered embedded-frame scanner. Refresh MyLab once to activate it in these frames."
              : `Not scanned: ${info.host || "unknown host"} is not one of the approved question-content hosts.`
          };
        }

        const injection = await injectScanner(tab.id, frame.frameId);
        const result = await askFrame(tab.id, frame.frameId, { type: "PMA_SCAN_FRAME" });
        return {
          frameId: frame.frameId,
          parentFrameId: frame.parentFrameId,
          host: info.host,
          eligible: true,
          injected: injection.injected,
          injectionError: injection.error,
          responded: Boolean(result),
          result
        };
      }));

      const responding = frameResults.filter((item) => item.result);
      const validResults = responding
        .filter((item) => item.result.ok && item.result.questionText)
        .map((item) => ({ ...item.result, frameId: item.frameId, frameHost: item.host }));

      const diagnostics = {
        version: "0.1.22",
        tabHost: tabInfo.host,
        frameCount: frames.length,
        respondingFrameCount: responding.length,
        blankFrameCount: blankFrames.length,
        embeddedFrameRegistration: registration,
        permissions,
        frames: frameResults.slice(0, 40).map((item) => ({
          frameId: item.frameId,
          parentFrameId: item.parentFrameId,
          host: item.host,
          eligible: item.eligible,
          injected: item.injected,
          responded: item.responded,
          injectionError: item.injectionError,
          skipReason: item.skipReason,
          ...(item.result?.diagnostics || (item.result ? { note: "Scanner ran but did not identify a question prompt." } : {}))
        }))
      };

      if (!validResults.length) {
        let error = "The scanner reached Pearson frames, but the visible text looks like navigation rather than a question prompt.";
        if (blankFrames.length && registration.ok) {
          error = "The scanner has been registered for MyLab's embedded blank/opaque question frames. Refresh the MyLab page, reopen the question, and scan again. The current TDX frame appears to contain the question list, not the active prompt.";
        } else if (!registration.ok) {
          error += ` Embedded-frame registration failed: ${registration.detail}`;
        }
        return { ok: false, error, diagnostics };
      }

      validResults.sort((a, b) => (b.score || 0) - (a.score || 0));
      const chosen = validResults[0];
      lastScannedFrameIds.set(tab.id, new Set(validResults.map((item) => item.frameId)));
      return { ...chosen, tabId: tab.id, diagnostics };
    })();
  }

  if (message.type === "PMA_FILL_ACTIVE_TAB") {
    return (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return { ok: false, error: "No active tab was found." };
      const frameId = Number.isInteger(message.frameId) ? message.frameId : 0;
      const frames = await getTabFrames(tab.id);
      const frame = frames.find((item) => item.frameId === frameId);
      const host = safeUrl(frame?.url || tab.url || "").host;
      const wasScannedOnApprovedTab = lastScannedFrameIds.get(tab.id)?.has(frameId);
      if (!SCAN_HOSTS.has(host) && !wasScannedOnApprovedTab) {
        return { ok: false, error: "The selected answer field is not in a frame verified during the latest MyLab scan." };
      }
      const result = await askFrame(tab.id, frameId, {
        type: "PMA_FILL_FRAME",
        fieldIndex: message.fieldIndex,
        answer: message.answer
      });
      return result || { ok: false, error: "The answer field could not be reached. Scan the question again." };
    })();
  }

  if (message.type === "PMA_FILL_FIELDS_ACTIVE_TAB") {
    return (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return { ok: false, error: "No active tab was found." };
      const frameId = Number.isInteger(message.frameId) ? message.frameId : 0;
      const wasScannedOnApprovedTab = lastScannedFrameIds.get(tab.id)?.has(frameId);
      if (!wasScannedOnApprovedTab) {
        return { ok: false, error: "These answer fields are not in a frame verified during the latest MyLab scan. Scan the question again." };
      }
      const result = await askFrame(tab.id, frameId, {
        type: "PMA_FILL_FIELDS_FRAME",
        fills: message.fills
      });
      return result || { ok: false, error: "The MyLab answer fields could not be reached. Scan the question again." };
    })();
  }

  if (message.type === "PMA_SELECT_CHOICE_ACTIVE_TAB") {
    return (async () => {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) return { ok: false, error: "No active tab was found." };
      const frameId = Number.isInteger(message.frameId) ? message.frameId : 0;
      const wasScannedOnApprovedTab = lastScannedFrameIds.get(tab.id)?.has(frameId);
      if (!wasScannedOnApprovedTab) {
        return { ok: false, error: "The answer choices are not in a frame verified during the latest MyLab scan. Scan the question again." };
      }
      const result = await askFrame(tab.id, frameId, {
        type: "PMA_SELECT_CHOICE_FRAME",
        groupIndex: message.groupIndex,
        choiceIndex: message.choiceIndex
      });
      return result || { ok: false, error: "The MyLab answer-choice control could not be reached. Scan the question again." };
    })();
  }

  return undefined;
});
