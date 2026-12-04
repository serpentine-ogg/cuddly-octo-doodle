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

function isChatGPTSender(sender) {
  return [sender?.url, sender?.tab?.url]
    .some((url) => safeUrl(url || "").host === "chatgpt.com");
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
      files: ["dropdown-utils.js", "content.js"]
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

async function isFrameVerified(tabId, frameId) {
  if (lastScannedFrameIds.get(tabId)?.has(frameId)) return true;
  try {
    const key = `pmaVerifiedFrames_${tabId}`;
    const saved = await browser.storage.session.get(key);
    return Array.isArray(saved[key]) && saved[key].includes(frameId);
  } catch {
    return false;
  }
}

async function saveAiJob(job) {
  await browser.storage.session.set({ pmaAiJob: job });
}

async function registerEmbeddedFrameScanner() {
  try {
    const existing = await browser.scripting.getRegisteredContentScripts({ ids: [REGISTERED_SCRIPT_ID] });
    if (existing?.length) {
      await browser.scripting.unregisterContentScripts({ ids: [REGISTERED_SCRIPT_ID] });
    }

    await browser.scripting.registerContentScripts([{
      id: REGISTERED_SCRIPT_ID,
      matches: SCAN_ORIGINS,
      js: ["dropdown-utils.js", "content.js"],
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

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message) return undefined;

  if (message.type === "PMA_CHATGPT_PROGRESS") {
    if (!isChatGPTSender(sender)) return undefined;
    return (async () => {
      try {
        const stored = await browser.storage.session.get("pmaAiJob");
        const current = stored.pmaAiJob;
        if (!current || current.jobId !== String(message.jobId || "")) return { ok: false };
        if (Number.isInteger(sender?.tab?.id) &&
            Number.isInteger(current.chatGPTTabId) &&
            sender.tab.id !== current.chatGPTTabId) return { ok: false };
        const next = {
          ...current,
          stage: String(message.stage || "working").slice(0, 60),
          detail: String(message.detail || "").slice(0, 500),
          updatedAt: Number(message.at) || Date.now()
        };
        await saveAiJob(next);
        return { ok: true };
      } catch {
        return { ok: false };
      }
    })();
  }

  if (message.type === "PMA_CHATGPT_COMPLETE") {
    if (!isChatGPTSender(sender)) return undefined;
    return (async () => {
      try {
        const stored = await browser.storage.session.get("pmaAiJob");
        const current = stored.pmaAiJob;
        if (!current || current.jobId !== String(message.jobId || "")) return { ok: false };
        if (Number.isInteger(sender?.tab?.id) &&
            Number.isInteger(current.chatGPTTabId) &&
            sender.tab.id !== current.chatGPTTabId) return { ok: false };
        const ok = Boolean(message.ok) && Boolean(String(message.responseText || "").trim());
        await saveAiJob({
          ...current,
          status: ok ? "complete" : "failed",
          stage: ok ? "complete" : "failed",
          detail: ok
            ? "ChatGPT's response was received. Ready to validate."
            : String(message.error || "ChatGPT did not return a usable response. Use the manual response box.").slice(0, 500),
          responseText: ok ? String(message.responseText).slice(0, 30000) : "",
          updatedAt: Number(message.at) || Date.now()
        });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    })();
  }

  if (!message.fromPopup) return undefined;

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
          diagnostics: { version: "0.2.6", tabHost: tabInfo.host, frameCount: 0, respondingFrameCount: 0, permissions, frames: [] }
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
        version: "0.2.6",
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
      const verifiedFrameIds = [...new Set(validResults.map((item) => item.frameId))];
      lastScannedFrameIds.set(tab.id, new Set(verifiedFrameIds));
      await browser.storage.session.set({
        [`pmaVerifiedFrames_${tab.id}`]: verifiedFrameIds
      });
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
      if (!await isFrameVerified(pearsonTabId, frameId)) {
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

      const jobId = `pma-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const jobStartedAt = Date.now();
      const initialJob = {
        jobId,
        status: "running",
        stage: "connecting",
        detail: "Preparing the request for ChatGPT.",
        pearsonTabId,
        frameId,
        startedAt: jobStartedAt,
        updatedAt: jobStartedAt,
        responseText: ""
      };
      await saveAiJob(initialJob);

      let chatTab = await findChatGPTTab(pearsonTab.windowId);
      if (!chatTab) {
        try {
          chatTab = await browser.tabs.create({
            url: "https://chatgpt.com/",
            active: false,
            windowId: pearsonTab.windowId
          });
          const error = "No ChatGPT tab was open, so one was opened in the background. Sign in and open a conversation, then return to the workspace and click Ask ChatGPT again.";
          await saveAiJob({ ...initialJob, status: "failed", stage: "no_chat_tab", detail: error, updatedAt: Date.now() });
          return { ok: false, openedChatGPT: true, error, jobId };
        } catch {
          const error = "No ChatGPT tab was found. Open chatgpt.com in this Firefox window, then try again.";
          await saveAiJob({ ...initialJob, status: "failed", stage: "no_chat_tab", detail: error, updatedAt: Date.now() });
          return { ok: false, error, jobId };
        }
      }

      try {
        await browser.scripting.executeScript({
          target: { tabId: chatTab.id, frameIds: [0] },
          files: ["chatgpt-bridge.js"]
        });
      } catch (error) {
        const detail = `Could not connect to the ChatGPT tab: ${String(error?.message || error).slice(0, 180)}`;
        await saveAiJob({
          ...initialJob, status: "failed", stage: "bridge_injection_failed",
          detail, chatGPTTabId: chatTab.id, updatedAt: Date.now()
        });
        return { ok: false, error: detail, jobId };
      }

      try {
        await saveAiJob({
          ...initialJob,
          stage: "sending",
          detail: "Connecting to ChatGPT and starting the question request.",
          chatGPTTabId: chatTab.id,
          updatedAt: Date.now()
        });
        const acknowledgement = await browser.tabs.sendMessage(chatTab.id, {
          type: "PMA_CHATGPT_SEND_PROMPT",
          jobId,
          prompt
        });
        if (!acknowledgement?.ok || !acknowledgement?.accepted) {
          const detail = acknowledgement?.error || "The ChatGPT tab did not accept the request.";
          await saveAiJob({
            ...initialJob, status: "failed", stage: "bridge_rejected",
            detail, chatGPTTabId: chatTab.id, updatedAt: Date.now()
          });
          return { ok: false, error: detail, jobId };
        }

        return {
          ok: true,
          pending: true,
          jobId,
          chatGPTTabId: chatTab.id,
          chatGPTTitle: String(chatTab.title || "ChatGPT").slice(0, 100)
        };
      } catch (error) {
        const detail = `The ChatGPT tab did not accept the request: ${String(error?.message || error).slice(0, 180)}`;
        await saveAiJob({
          ...initialJob, status: "failed", stage: "bridge_send_failed",
          detail, chatGPTTabId: chatTab.id, updatedAt: Date.now()
        });
        return { ok: false, error: detail, jobId };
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
      const wasScannedOnApprovedTab = await isFrameVerified(tab.id, frameId);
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
      const wasScannedOnApprovedTab = await isFrameVerified(tab.id, frameId);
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
      const wasScannedOnApprovedTab = await isFrameVerified(tab.id, frameId);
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
