/* Best-effort bridge to the open ChatGPT website tab. Selectors are defensive and progress is reported to the extension. */
(() => {
  if (globalThis.__PMA_CHATGPT_BRIDGE_READY__) return;
  globalThis.__PMA_CHATGPT_BRIDGE_READY__ = true;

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

  function findAssistantMessages() {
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
    return found.sort((a, b) => {
      const relation = a.compareDocumentPosition(b);
      return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 :
        relation & Node.DOCUMENT_POSITION_PRECEDING ? 1 : 0;
    });
  }

  function extractMessageText(message) {
    if (!message) return "";
    const content = message.querySelector(
      ".markdown, [class*='markdown'], [data-message-content], .prose"
    ) || message;
    return String(content.innerText || content.textContent || "")
      .replace(/\u00a0/g, " ")
      .replace(/[\t\r ]+/g, " ")
      .trim();
  }

  function findStopControl() {
    const selectors = [
      'button[data-testid="stop-button"]',
      'button[data-testid*="stop" i]',
      'button[aria-label*="Stop generating" i]',
      'button[aria-label*="Stop response" i]',
      'button[aria-label^="Stop" i]',
      'button[title*="Stop" i]'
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

  async function waitForAssistantReply(beforeTexts, jobId, timeoutMs = 210000) {
    const deadline = Date.now() + timeoutMs;
    const start = Date.now();
    let lastText = "";
    let stableSince = 0;
    let responseStarted = false;
    let lastProgress = 0;
    let noResponseWarningSent = false;

    while (Date.now() < deadline) {
      const messages = findAssistantMessages();
      const texts = messages.map(extractMessageText).filter(Boolean);
      const latest = texts[texts.length - 1] || "";
      const baselineLatest = beforeTexts[beforeTexts.length - 1] || "";
      const changed = Boolean(latest) && (
        texts.length > beforeTexts.length || latest !== baselineLatest
      );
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

        if (!generating && latest && Date.now() - stableSince >= 2600) {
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
        if (!generating && Date.now() - start > 65000 && !responseStarted) {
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

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type !== "PMA_CHATGPT_SEND_PROMPT") return undefined;
    return (async () => {
      const jobId = String(message.jobId || "");
      if (location.hostname !== "chatgpt.com") {
        return { ok: false, error: "The selected tab is not chatgpt.com." };
      }
      if (!jobId) return { ok: false, error: "The request is missing its job ID. Start a new scan." };
      if (findStopControl()) {
        return { ok: false, error: "ChatGPT is already generating a response. Let it finish before starting another request." };
      }

      await reportProgress(jobId, "connecting", "Connected to the ChatGPT tab. Looking for the message box.");
      const composer = await waitForComposer();
      if (!composer) {
        return { ok: false, error: "ChatGPT's message box was not found. Make sure you are signed in and a conversation is open." };
      }
      if (composerText(composer)) {
        return { ok: false, error: "The ChatGPT message box already contains a draft. Send or clear that draft before using the extension." };
      }
      const prompt = String(message.prompt || "");
      if (!prompt.trim() || prompt.length > 60000) {
        return { ok: false, error: "The generated prompt is empty or exceeds the 60,000-character safety limit." };
      }

      const beforeTexts = findAssistantMessages().map(extractMessageText);
      setComposerText(composer, prompt);
      await sleep(250);

      const actualComposerText = composerText(composer);
      if (!actualComposerText || !actualComposerText.includes(prompt.slice(0, 60))) {
        return { ok: false, error: "ChatGPT did not accept the generated prompt in its message box. Use Copy prompt instead and paste it manually." };
      }

      const sendButton = findSendButton();
      if (!sendButton) {
        return { ok: false, error: "The ChatGPT send button could not be identified. The prompt remains in the message box; review and send it manually." };
      }

      await reportProgress(jobId, "sending", "The question prompt is in ChatGPT. Sending it now.");
      sendButton.click();
      await sleep(700);

      if (composerText(composer).length > 0 && !findStopControl()) {
        return { ok: false, error: "The prompt may not have been sent because it remains in the ChatGPT message box. Send it manually, then paste the JSON response into the extension." };
      }

      await reportProgress(jobId, "sent", "Prompt sent. Waiting for ChatGPT's answer.");
      const response = await waitForAssistantReply(beforeTexts, jobId);
      if (typeof response === "object" && response?.error) {
        await reportProgress(jobId, "failed", response.error);
        return { ok: false, error: response.error };
      }

      await reportProgress(jobId, "response_received", "ChatGPT's response was received. Validating its JSON.");
      return { ok: true, responseText: response };
    })();
  });
})();
