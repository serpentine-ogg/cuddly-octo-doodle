/* Best-effort bridge to the open ChatGPT website tab. Its UI selectors may change. */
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
    return [...document.querySelectorAll('[data-message-author-role="assistant"]')].filter(visible);
  }

  function isGenerating() {
    return Boolean(document.querySelector(
      'button[data-testid*="stop" i], button[aria-label*="Stop generating" i], button[aria-label*="Stop response" i]'
    ));
  }

  async function waitForComposer(timeoutMs = 20000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const composer = findComposer();
      if (composer) return composer;
      await sleep(400);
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

  async function waitForAssistantReply(previousLastNode, timeoutMs = 180000) {
    const deadline = Date.now() + timeoutMs;
    let sawNewMessage = false;
    let lastText = "";
    let stableSince = 0;

    while (Date.now() < deadline) {
      const messages = findAssistantMessages();
      const last = messages[messages.length - 1];
      if (last && last !== previousLastNode) {
        sawNewMessage = true;
        const currentText = String(last.innerText || last.textContent || "").trim();
        if (currentText && currentText !== lastText) {
          lastText = currentText;
          stableSince = Date.now();
        } else if (currentText && !stableSince) {
          stableSince = Date.now();
        }

        if (currentText && !isGenerating() && Date.now() - stableSince >= 2200) {
          return currentText.slice(0, 30000);
        }
      }
      await sleep(450);
    }

    return sawNewMessage
      ? { error: "ChatGPT started a response, but it did not finish before the 3-minute timeout." }
      : { error: "No new ChatGPT response was detected. Check that ChatGPT is signed in and the conversation is ready." };
  }

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type !== "PMA_CHATGPT_SEND_PROMPT") return undefined;
    return (async () => {
      if (location.hostname !== "chatgpt.com") {
        return { ok: false, error: "The selected tab is not chatgpt.com." };
      }
      if (isGenerating()) return { ok: false, error: "ChatGPT is already generating a response. Wait for it to finish, then try again." };

      const composer = await waitForComposer();
      if (!composer) {
        return { ok: false, error: "ChatGPT's message box was not found. Make sure you are signed in and have a conversation open." };
      }
      if (composerText(composer)) {
        return { ok: false, error: "The ChatGPT message box already contains a draft. Send or clear that draft before using the extension." };
      }
      const prompt = String(message.prompt || "");
      if (!prompt.trim() || prompt.length > 60000) {
        return { ok: false, error: "The generated prompt is empty or exceeds the 60,000-character safety limit." };
      }

      const messagesBefore = findAssistantMessages();
      const previousLastNode = messagesBefore[messagesBefore.length - 1] || null;
      setComposerText(composer, prompt);
      await sleep(180);
      const sendButton = findSendButton();
      if (!sendButton) {
        return { ok: false, error: "The ChatGPT send button could not be identified. The prompt is in the composer; review and send it manually." };
      }
      sendButton.click();

      const response = await waitForAssistantReply(previousLastNode);
      if (typeof response === "object" && response?.error) return { ok: false, error: response.error };
      return { ok: true, responseText: response };
    })();
  });
})();
