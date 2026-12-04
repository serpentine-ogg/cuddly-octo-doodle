/* Best-effort bridge to the open ChatGPT website tab. Selectors are defensive and progress is reported to the extension. */
(() => {
  const BRIDGE_BUILD = "3";
  if (globalThis.__PMA_CHATGPT_BRIDGE_BUILD__ === BRIDGE_BUILD) return;
  if (globalThis.__PMA_CHATGPT_BRIDGE_LISTENER__) {
    try { browser.runtime.onMessage.removeListener(globalThis.__PMA_CHATGPT_BRIDGE_LISTENER__); } catch { /* Previous extension context may already be gone. */ }
  }
  globalThis.__PMA_CHATGPT_BRIDGE_BUILD__ = BRIDGE_BUILD;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const visible = (element) => {
    if (!element || !element.isConnected) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== "none" && style.visibility !== "hidden" &&
      Number(style.opacity) !== 0 && rect.width > 0 && rect.height > 0;
  };

  async function reportProgress(jobId, stage, detail) {
    try {
      await browser.runtime.sendMessage({
        type: "PMA_CHATGPT_PROGRESS",
        jobId,
        stage,
        detail: String(detail || "").slice(0, 500),
        at: Date.now()
      });
    } catch {
      // Progress updates are best-effort. The final response is still returned.
    }
  }

  function findComposer() {
    const selectors = [
      "#prompt-textarea",
      '[data-testid="prompt-textarea"]',
      '[contenteditable="true"][data-placeholder]',
      '[contenteditable="true"][role="textbox"]',
      'textarea[placeholder]'
    ];
    for (const selector of selectors) {
      const item = [...document.querySelectorAll(selector)].find(visible);
      if (item) return item;
    }
    return null;
  }

  function composerText(composer) {
    return String(composer?.value ?? composer?.innerText ?? composer?.textContent ?? "").trim();
  }

  function findSendButton() {
    const selectors = [
      'button[data-testid="send-button"]',
      'button[data-testid="composer-submit-button"]',
      'button[aria-label="Send prompt"]',
      'button[aria-label*="Send" i]'
    ];
    for (const selector of selectors) {
      const item = [...document.querySelectorAll(selector)].find((button) =>
        visible(button) && !button.disabled && button.getAttribute("aria-disabled") !== "true"
      );
      if (item) return item;
    }
    return null;
  }

  function normalizeText(value) {
    return String(value || "").replace(/\s+/g, " ").trim();
  }

  function sortDocumentOrder(elements) {
    return elements.sort((a, b) => {
      const relation = a.compareDocumentPosition(b);
      return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 :
        relation & Node.DOCUMENT_POSITION_PRECEDING ? 1 : 0;
    });
  }

  function findAssistantMessages(prompt = "") {
    const selectors = [
      '[data-message-author-role="assistant"]',
      '[data-testid*="conversation-turn" i] [data-message-author-role="assistant"]',
      'article [data-message-author-role="assistant"]'
    ];
    const found = [];
    const seen = new Set();
    for (const selector of selectors) {
      for (const element of document.querySelectorAll(selector)) {
        if (!seen.has(element) && visible(element)) {
          seen.add(element);
          found.push(element);
        }
      }
    }
    if (found.length || !prompt) return sortDocumentOrder(found);

    // Fallback for ChatGPT layouts that retain conversation-turn wrappers
    // but no longer expose data-message-author-role on their message nodes.
    const turns = [...document.querySelectorAll(
      'main [data-testid^="conversation-turn"], main [data-testid*="conversation-turn" i]'
    )].filter(visible);
    const needle = normalizeText(prompt).slice(0, 120);
    let promptTurnIndex = -1;
    if (needle) {
      turns.forEach((turn, index) => {
        if (normalizeText(turn.innerText || turn.textContent).includes(needle)) {
          promptTurnIndex = index;
        }
      });
    }
    return promptTurnIndex >= 0 ? turns.slice(promptTurnIndex + 1) : [];
  }

  function extractMessageText(message) {
    if (!message) return "";
    const content = message.querySelector(
      ".markdown, [class*='markdown'], [data-message-content], .prose"
    ) || message;
    return normalizeText(String(content.innerText || content.textContent || "").replace(/\u00a0/g, " "));
  }

  function extractConversationTextAfterPrompt(prompt) {
    const normalizedPrompt = normalizeText(prompt);
    if (normalizedPrompt.length < 60) return "";
    const needles = [
      normalizedPrompt.slice(0, 220),
      normalizedPrompt.slice(0, 160),
      normalizedPrompt.slice(0, 110),
      normalizedPrompt.slice(0, 70)
    ].filter((value, index, values) => value.length >= 60 && values.indexOf(value) === index);

    for (const main of [...document.querySelectorAll("main")].filter(visible)) {
      const conversationText = normalizeText(main.innerText || main.textContent || "");
      let matchIndex = -1;
      let matchedNeedle = "";
      for (const needle of needles) {
        const index = conversationText.lastIndexOf(needle);
        if (index >= 0 && index + needle.length > matchIndex + matchedNeedle.length) {
          matchIndex = index;
          matchedNeedle = needle;
        }
      }
      if (matchIndex >= 0) {
        const reply = conversationText.slice(matchIndex + matchedNeedle.length).trim();
        if (reply.length >= 12) return reply;
      }
    }
    return "";
  }

  function findStopControl() {
    const selectors = [
      'button[data-testid="stop-button"]',
      'button[data-testid*="stop" i]',
      'button[aria-label*="Stop generating" i]',
      'button[aria-label*="Stop response" i]',
      'button[aria-label*="Stop" i]',
      'button[title*="Stop" i]',
      '[data-testid*="stop" i]'
    ];
    return selectors.some((selector) =>
      [...document.querySelectorAll(selector)].some(visible)
    );
  }

  async function waitForComposer(timeoutMs = 25000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const composer = findComposer();
      if (composer) return composer;
      await sleep(350);
    }
    return null;
  }

  async function waitForSendAcceptance(composer, beforeTexts, prompt, timeoutMs = 10000) {
    const deadline = Date.now() + timeoutMs;
    const baselineLatest = beforeTexts[beforeTexts.length - 1] || "";
    while (Date.now() < deadline) {
      const text = composerText(composer);
      const currentTexts = findAssistantMessages(prompt).map(extractMessageText).filter(Boolean);
      const latest = currentTexts[currentTexts.length - 1] || "";
      const changed = Boolean(latest) && (
        currentTexts.length > beforeTexts.length || latest !== baselineLatest
      );
      if (!text || findStopControl() || changed) return true;
      await sleep(250);
    }
    return false;
  }

  function setComposerText(composer, value) {
    composer.focus();
    if (composer.isContentEditable || composer.getAttribute("contenteditable") === "true") {
      let inserted = false;
      try {
        document.execCommand("selectAll", false, null);
        inserted = document.execCommand("insertText", false, value);
      } catch { inserted = false; }
      if (!inserted) composer.textContent = value;
      composer.dispatchEvent(new InputEvent("input", {
        bubbles: true, composed: true, inputType: "insertText", data: value
      }));
      return;
    }

    const prototype = composer instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (setter) setter.call(composer, value);
    else composer.value = value;
    composer.dispatchEvent(new InputEvent("input", {
      bubbles: true, composed: true, inputType: "insertText", data: value
    }));
    composer.dispatchEvent(new Event("change", { bubbles: true }));
  }

  async function waitForAssistantReply(beforeTexts, jobId, prompt, timeoutMs = 210000) {
    const deadline = Date.now() + timeoutMs;
    const start = Date.now();
    let lastText = "";
    let stableSince = 0;
    let responseStarted = false;
    let lastProgress = 0;
    let noResponseWarningSent = false;

    while (Date.now() < deadline) {
      const messages = findAssistantMessages(prompt);
      const texts = messages.map(extractMessageText).filter(Boolean);
      const roleLatest = texts[texts.length - 1] || "";
      const mainReply = extractConversationTextAfterPrompt(prompt);
      const latest = mainReply || roleLatest;
      const baselineLatest = beforeTexts[beforeTexts.length - 1] || "";
      const changed = Boolean(mainReply) || Boolean(roleLatest && (
        texts.length > beforeTexts.length || roleLatest !== baselineLatest
      ));
      const generating = findStopControl();

      if (changed) {
        if (!responseStarted) {
          responseStarted = true;
          await reportProgress(jobId, "response_started", "ChatGPT has started writing its response.");
        }
        if (latest !== lastText) {
          lastText = latest;
          stableSince = Date.now();
        } else if (!stableSince) {
          stableSince = Date.now();
        }

        if (Date.now() - lastProgress > 3500) {
          lastProgress = Date.now();
          const excerpt = latest.slice(-180).replace(/\s+/g, " ");
          await reportProgress(
            jobId,
            generating ? "generating" : "checking_response",
            generating ? "ChatGPT is still generating its answer." : `Checking the response for completion. Latest text: ${excerpt}`
          );
        }

        if (!generating && latest && Date.now() - stableSince >= 4500) {
          return latest.slice(0, 30000);
        }
      } else {
        if (generating && Date.now() - lastProgress > 5000) {
          lastProgress = Date.now();
          await reportProgress(jobId, "generating", "ChatGPT is generating a response. The extension is monitoring its message.");
        }
        if (!generating && Date.now() - start > 35000 && !noResponseWarningSent) {
          noResponseWarningSent = true;
          await reportProgress(
            jobId,
            "waiting_for_message",
            "The prompt was sent, but no new assistant message is visible yet. Checking ChatGPT's conversation view."
          );
        }
        if (!generating && Date.now() - start > 150000 && !responseStarted) {
          return {
            error: "The prompt was sent, but the extension could not detect a new assistant message in ChatGPT. The website layout may have changed. Use Copy prompt instead and paste the response back manually."
          };
        }
      }

      await sleep(450);
    }

    return {
      error: responseStarted
        ? "ChatGPT started responding, but the response did not finish within 3.5 minutes. The response may still be visible in ChatGPT; copy it and use the manual response box."
        : "The extension timed out while waiting for a new ChatGPT message. Check the ChatGPT tab, then use the manual response box if an answer is visible."
    };
  }

  const activeJobs = new Set();

  async function completeJob(jobId, result) {
    try {
      await browser.runtime.sendMessage({
        type: "PMA_CHATGPT_COMPLETE",
        jobId,
        ok: Boolean(result.ok),
        responseText: String(result.responseText || "").slice(0, 30000),
        error: String(result.error || "").slice(0, 500),
        at: Date.now()
      });
    } catch {
      // The bridge has no persistent connection to keep open; the background
      // job state remains the source of truth when the sidebar is reopened.
    }
  }

  async function runPromptJob(message) {
    const jobId = String(message.jobId || "");
    try {
      if (location.hostname !== "chatgpt.com") {
        throw new Error("The selected tab is not chatgpt.com.");
      }
      if (!jobId) throw new Error("The request is missing its job ID. Start a new scan.");
      if (findStopControl()) {
        throw new Error("ChatGPT is already generating a response. Let it finish before starting another request.");
      }

      await reportProgress(jobId, "connecting", "Connected to the ChatGPT tab. Looking for the message box.");
      const composer = await waitForComposer();
      if (!composer) {
        throw new Error("ChatGPT's message box was not found. Make sure you are signed in and a conversation is open.");
      }
      if (composerText(composer)) {
        throw new Error("The ChatGPT message box already contains a draft. Send or clear that draft before using the extension.");
      }

      const prompt = String(message.prompt || "");
      if (!prompt.trim() || prompt.length > 60000) {
        throw new Error("The generated prompt is empty or exceeds the 60,000-character safety limit.");
      }

      const beforeTexts = findAssistantMessages().map(extractMessageText).filter(Boolean);
      setComposerText(composer, prompt);
      await sleep(350);

      const actualComposerText = composerText(composer);
      if (!actualComposerText || !actualComposerText.includes(prompt.slice(0, 60))) {
        throw new Error("ChatGPT did not accept the generated prompt in its message box. Use Copy prompt instead and paste it manually.");
      }

      const sendButton = findSendButton();
      if (!sendButton) {
        throw new Error("The ChatGPT send button could not be identified. The prompt remains in the message box; review and send it manually.");
      }

      await reportProgress(jobId, "sending", "The question prompt is in ChatGPT. Sending it now.");
      sendButton.click();

      const accepted = await waitForSendAcceptance(composer, beforeTexts, prompt);
      if (!accepted) {
        throw new Error("The prompt still appears in ChatGPT's message box and no response started. Send it manually, then paste the JSON response into the extension.");
      }

      await reportProgress(jobId, "sent", "Prompt sent. Waiting for ChatGPT's answer.");
      const response = await waitForAssistantReply(beforeTexts, jobId, prompt);
      if (typeof response === "object" && response?.error) throw new Error(response.error);

      await reportProgress(jobId, "response_received", "ChatGPT's response was received. Validating its JSON.");
      await completeJob(jobId, { ok: true, responseText: response });
    } catch (error) {
      const detail = String(error?.message || error || "ChatGPT communication failed.").slice(0, 500);
      await reportProgress(jobId, "failed", detail);
      await completeJob(jobId, { ok: false, error: detail });
    }
  }

  const chatGPTBridgeListener = (message) => {
    if (message?.type !== "PMA_CHATGPT_SEND_PROMPT") return undefined;
    const jobId = String(message.jobId || "");
    if (!jobId) return { ok: false, error: "The request is missing its job ID." };
    if (activeJobs.has(jobId)) return { ok: true, accepted: true, duplicate: true, jobId };

    activeJobs.add(jobId);
    void runPromptJob(message).finally(() => activeJobs.delete(jobId));

    // Return immediately. A long-lived sendMessage response can be closed by
    // Firefox while ChatGPT is still generating; completion arrives separately.
    return { ok: true, accepted: true, jobId };
  };
  browser.runtime.onMessage.addListener(chatGPTBridgeListener);
  globalThis.__PMA_CHATGPT_BRIDGE_LISTENER__ = chatGPTBridgeListener;
})();
