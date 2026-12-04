/* Firefox MV3 background script. Access is limited to the MyLab and TDX hosts. */

const SCAN_HOSTS = new Set(["mylab.pearson.com", "tdx.acs.pearson.com"]);
const SCAN_ORIGINS = ["https://mylab.pearson.com/*", "https://tdx.acs.pearson.com/*"];
const CHATGPT_ORIGIN = "https://chatgpt.com/*";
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


async function getPearsonTab(tabId) {
  try {
    const tab = await browser.tabs.get(tabId);
    const info = safeUrl(tab?.url || "");
    if (!tab?.id || info.protocol !== "https:" || info.host !== "mylab.pearson.com") return null;
    return tab;
  } catch {
    return null;
  }
}

async function findChatGPTTab(pearsonWindowId) {
  let tabs = [];
  try {
    tabs = await browser.tabs.query({ url: CHATGPT_ORIGIN });
  } catch {
    return null;
  }
  if (!tabs.length) return null;
  tabs.sort((a, b) => {
    const aSameWindow = a.windowId === pearsonWindowId ? 1 : 0;
    const bSameWindow = b.windowId === pearsonWindowId ? 1 : 0;
    if (aSameWindow !== bSameWindow) return bSameWindow - aSameWindow;
    return Number(b.lastAccessed || 0) - Number(a.lastAccessed || 0);
  });
  return tabs[0];
}

async function resolvePearsonTab(message) {
  if (Number.isInteger(message.tabId)) return getPearsonTab(message.tabId);
  const [active] = await browser.tabs.query({ active: true, currentWindow: true });
  return active?.id ? getPearsonTab(active.id) : null;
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
          diagnostics: { version: "0.2.0", tabHost: tabInfo.host, frameCount: 0, respondingFrameCount: 0, permissions, frames: [] }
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
        version: "0.2.0",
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


  if (message.type === "PMA_AI_SOLVE_ACTIVE_TAB") {
    return (async () => {
      const pearsonTabId = Number(message.pearsonTabId);
      const frameId = Number(message.frameId);
      if (!Number.isInteger(pearsonTabId) || !Number.isInteger(frameId)) {
        return { ok: false, error: "Scan the current Pearson question before using ChatGPT." };
      }
      if (!lastScannedFrameIds.get(pearsonTabId)?.has(frameId)) {
        return { ok: false, error: "These Pearson fields were not verified in the latest scan. Scan the question again." };
      }
      const pearsonTab = await getPearsonTab(pearsonTabId);
      if (!pearsonTab) return { ok: false, error: "The scanned MyLab tab is no longer available. Return to Pearson and scan again." };

      const hasChatGPTPermission = await browser.permissions.contains({ origins: [CHATGPT_ORIGIN] });
      if (!hasChatGPTPermission) {
        return { ok: false, permissionRequired: true, error: "ChatGPT site access is required. Approve the optional Firefox permission and try again." };
      }

      const prompt = String(message.prompt || "");
      if (!prompt.trim() || prompt.length > 60000) {
        return { ok: false, error: "The generated prompt is empty or exceeds the 60,000-character safety limit." };
      }

      let chatTab = await findChatGPTTab(pearsonTab.windowId);
      if (!chatTab) {
        try {
          chatTab = await browser.tabs.create({
            url: "https://chatgpt.com/",
            active: false,
            windowId: pearsonTab.windowId
          });
          return {
            ok: false,
            openedChatGPT: true,
            error: "No ChatGPT tab was open, so one was opened in the background. Sign in and open a conversation, then return to Pearson and click Ask ChatGPT again."
          };
        } catch {
          return { ok: false, error: "No ChatGPT tab was found. Open chatgpt.com in this Firefox window, then try again." };
        }
      }

      try {
        await browser.scripting.executeScript({
          target: { tabId: chatTab.id, frameIds: [0] },
          files: ["chatgpt-bridge.js"]
        });
      } catch (error) {
        return { ok: false, error: `Could not connect to the ChatGPT tab: ${String(error?.message || error).slice(0, 180)}` };
      }

      try {
        const result = await browser.tabs.sendMessage(chatTab.id, {
          type: "PMA_CHATGPT_SEND_PROMPT",
          prompt
        });
        if (!result?.ok) return { ok: false, error: result?.error || "ChatGPT did not return a response." };
        return {
          ok: true,
          responseText: String(result.responseText || "").slice(0, 30000),
          chatGPTTabId: chatTab.id,
          chatGPTTitle: String(chatTab.title || "ChatGPT").slice(0, 100)
        };
      } catch (error) {
        return { ok: false, error: `The ChatGPT tab did not respond: ${String(error?.message || error).slice(0, 180)}` };
      }
    })();
  }

  if (message.type === "PMA_FILL_ACTIVE_TAB") {
    return (async () => {
      const tab = await resolvePearsonTab(message);
      if (!tab?.id) return { ok: false, error: "The scanned Pearson tab is no longer available." };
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
        signature: message.signature,
        answer: message.answer
      });
      return result || { ok: false, error: "The answer field could not be reached. Scan the question again." };
    })();
  }

  if (message.type === "PMA_FILL_FIELDS_ACTIVE_TAB") {
    return (async () => {
      const tab = await resolvePearsonTab(message);
      if (!tab?.id) return { ok: false, error: "The scanned Pearson tab is no longer available." };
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
      const tab = await resolvePearsonTab(message);
      if (!tab?.id) return { ok: false, error: "The scanned Pearson tab is no longer available." };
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
