/* MyLab Math scanner. The prompt and response-widget adapters are based on the DOM supplied by the user. */
(() => {
  if (globalThis.__PMA_CONTENT_READY__) return;
  globalThis.__PMA_CONTENT_READY__ = true;

  const PMA_VERSION = "0.2.5"

  function cleanText(value) {
    return String(value || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/[\t\r ]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function isVisible(element) {
    if (!element || !element.isConnected) return false;
    try {
      let current = element;
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        const style = window.getComputedStyle(current);
        if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) return false;
        current = current.parentElement;
      }
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  function getSearchRoots() {
    const roots = [document];
    const seen = new Set(roots);
    for (let i = 0; i < roots.length; i += 1) {
      let elements = [];
      try { elements = roots[i].querySelectorAll("*"); } catch { /* Ignore inaccessible roots. */ }
      for (const element of elements) {
        if (element.shadowRoot && !seen.has(element.shadowRoot)) {
          seen.add(element.shadowRoot);
          roots.push(element.shadowRoot);
        }
      }
    }
    return roots;
  }

  function queryAcrossRoots(selector, roots) {
    const found = [];
    const seen = new Set();
    for (const root of roots) {
      try {
        for (const element of root.querySelectorAll(selector)) {
          if (!seen.has(element)) {
            seen.add(element);
            found.push(element);
          }
        }
      } catch { /* Ignore unsupported selectors in an individual root. */ }
    }
    return found;
  }

  function hasNavigationAncestor(element) {
    let current = element;
    for (let i = 0; current && i < 6; i += 1, current = current.parentElement) {
      const descriptor = `${current.id || ""} ${typeof current.className === "string" ? current.className : ""} ${current.getAttribute?.("role") || ""}`;
      if (/(^|[-_\s])(nav|navigation|sidebar|side-bar|toc|table-of-contents|question-list|item-list|menu|overview|breadcrumb)([-_\s]|$)/i.test(descriptor)) return true;
      if (current.tagName === "NAV" || current.getAttribute?.("role") === "navigation") return true;
    }
    return false;
  }

  function extractPearsonStep(roots) {
    // MyLab's active prompt panel has this stable structure (from the supplied Inspector HTML).
    const selectors = [
      "#top .contentHolder .step",
      ".dijitContentPane#top .contentHolder .step",
      '[aria-description="Question content area top"] .contentHolder .step'
    ];
    const stepNodes = [];
    const seen = new Set();
    for (const selector of selectors) {
      for (const node of queryAcrossRoots(selector, roots)) {
        const hasVisibleParagraph = Array.from(node.querySelectorAll(".rvParagraph")).some(isVisible);
        if (!seen.has(node) && (isVisible(node) || hasVisibleParagraph)) {
          seen.add(node);
          stepNodes.push(node);
        }
      }
    }

    for (const step of stepNodes) {
      const lines = [];
      const paragraphs = Array.from(step.querySelectorAll(".rvParagraph"));
      for (const paragraph of paragraphs) {
        if (!isVisible(paragraph)) continue;
        let line = cleanText(paragraph.innerText || paragraph.textContent || "");
        const accessibleMath = Array.from(paragraph.querySelectorAll(
          ".equation[aria-label], [role='math'][aria-label], math[aria-label]"
        ))
          .map((node) => cleanText(node.getAttribute("aria-label") || node.textContent))
          .filter(Boolean);
        for (const mathText of accessibleMath) {
          if (!line.toLowerCase().includes(mathText.toLowerCase())) line = cleanText(`${line} ${mathText}`);
        }
        line = line.replace(/^Part\s+\d+\s*/i, "").trim();
        if (line && !lines.includes(line)) lines.push(line);
      }

      let text = lines.join("\n").trim();
      if (!text) {
        text = cleanText(step.innerText || step.textContent || "");
        text = text.replace(/\bPart\s+\d+\b/g, "").trim();
      }
      // The step should contain instructional text, not merely a part label.
      if (text.length >= 8 && /\b(determine|solve|simplify|evaluate|find|calculate|identify|which|what|whether|function|graph|write|factor|convert|select|choose)\b/i.test(text)) {
        return {
          element: step,
          text: text.slice(0, 5000),
          score: 150,
          candidateCount: stepNodes.length,
          selectedTag: step.tagName.toLowerCase(),
          selectedSelector: "#top .contentHolder .step",
          source: "MyLab active prompt panel",
          previews: [{ tag: step.tagName.toLowerCase(), score: 150, hasAnswerField: false, preview: text.slice(0, 180) }]
        };
      }
    }
    return null;
  }

  const TASK_WORDS = /\b(solve|simplify|evaluate|factor|find|calculate|determine|write|expand|reduce|convert|identify|compute|round|graph|plot|estimate|what is|how many|how much|which value|enter your answer|select the correct|choose the correct)\b/i;
  const MATH_PATTERN = /(?:\d\s*[+\-−×÷*/^=<>]\s*\d)|(?:\d\s*[a-z]\s*[+\-−×÷*/^=<>])|(?:[a-z]\s*[+\-−×÷*/^=<>]\s*\d)|(?:\b(?:sin|cos|tan|log|ln|sqrt)\s*\()/i;

  function identityFor(element, levels = 5) {
    const parts = [];
    let current = element;
    for (let i = 0; current && i < levels; i += 1, current = current.parentElement) {
      const className = typeof current.className === "string" ? current.className : "";
      parts.push(`${current.tagName || ""} ${current.id || ""} ${className} ${current.getAttribute?.("role") || ""} ${current.getAttribute?.("aria-label") || ""}`);
    }
    return parts.join(" ").toLowerCase();
  }

  function elementText(element) {
    let value = cleanText(element.innerText || element.textContent || "");
    const accessible = Array.from(element.querySelectorAll("[aria-label], [alt], [title]"))
      .filter(isVisible)
      .map((node) => cleanText(node.getAttribute("aria-label") || node.getAttribute("alt") || node.getAttribute("title")))
      .filter((text) => text && text.length < 350);
    for (const text of accessible) {
      if (!value.toLowerCase().includes(text.toLowerCase())) value = cleanText(`${value} ${text}`);
    }
    return value;
  }

  function findFallbackQuestion(roots, fields, choiceGroups) {
    const selectors = [
      '[data-testid*="question" i]', '[data-test*="question" i]', '[data-qa*="question" i]',
      '[id*="prompt" i]', '[class*="prompt" i]', '.rvParagraph', '[role="main"]', 'main', 'article', 'section', 'p'
    ];
    const candidates = [];
    const seen = new Set();
    for (const selector of selectors) {
      for (const element of queryAcrossRoots(selector, roots)) {
        if (!isVisible(element) || seen.has(element) || hasNavigationAncestor(element)) continue;
        seen.add(element);
        const text = elementText(element);
        if (text.length < 8 || text.length > 2500) continue;
        const hasField = fields.some((field) => element.contains?.(field.element)) ||
          choiceGroups.some((group) => element.contains?.(group.element));
        let score = 0;
        if (TASK_WORDS.test(text)) score += 20;
        if (MATH_PATTERN.test(text) || /[=<>±√π∞∫∑]/.test(text)) score += 12;
        if (/question|problem|prompt|exercise/i.test(identityFor(element))) score += 3;
        if (hasField) score += 25;
        if (text.length >= 60 && text.length <= 1200) score += 5;
        if (text.length < 35) score -= 10;
        if (text.length > 1600) score -= 15;
        if (/(homework|completed:|my score|attempts allowed|question\s+\d+\s*\/\s*\d+)/i.test(text)) score -= 35;
        const tag = element.tagName.toLowerCase();
        if (["a", "button", "li"].includes(tag)) score -= 20;
        candidates.push({ element, text, score, tag, hasField });
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates.find((candidate) => candidate.score >= 18 && (TASK_WORDS.test(candidate.text) || MATH_PATTERN.test(candidate.text)));
    return {
      element: best?.element || null,
      text: best ? best.text.slice(0, 5000) : "",
      score: best?.score || 0,
      candidateCount: candidates.length,
      selectedTag: best?.tag || "",
      selectedSelector: "fallback prompt candidate",
      source: "fallback prompt candidate",
      previews: candidates.slice(0, 6).map((candidate) => ({
        tag: candidate.tag, score: candidate.score, hasAnswerField: candidate.hasField,
        preview: candidate.text.slice(0, 180)
      }))
    };
  }

  function cloneTextWithoutControls(node) {
    if (!node) return "";
    const clone = node.cloneNode(true);
    for (const control of clone.querySelectorAll(".equation.inputField, .eqEditor.inputField, input, textarea, [contenteditable='true']")) {
      control.remove();
    }
    return cleanText(clone.innerText || clone.textContent || "");
  }

  function findActiveSubpartText(wrapper, roots) {
    const isOperationPrompt = (text) =>
      /\(\s*[fg]\s*[+*/-]\s*[fg]\s*\)|\b[fg]\s+(?:plus|minus|times|divided\s+by|over)\s+[fg]\b/i.test(text);

    const topTexts = new Set(queryAcrossRoots("#top .contentHolder .step", roots)
      .map((node) => cloneTextWithoutControls(node))
      .filter(Boolean));

    // Prefer the step that actually contains the current answer editor.
    const localStep = wrapper.closest?.(".step");
    if (localStep && isVisible(localStep)) {
      const localText = cloneTextWithoutControls(localStep).slice(0, 1800);
      if (localText && !topTexts.has(localText) && isOperationPrompt(localText)) return localText;
    }

    const candidates = new Set();
    for (const selector of [
      "#contentHolderbottom .step",
      ".contentHolder#contentHolderbottom .step",
      "#bottom .contentHolder .step",
      "[aria-description*='Question content area bottom' i] .step"
    ]) {
      for (const node of queryAcrossRoots(selector, roots)) {
        if (isVisible(node)) candidates.add(node);
      }
    }

    const ordered = [...candidates].sort((a, b) => {
      if (a.contains(wrapper)) return -1;
      if (b.contains(wrapper)) return 1;
      return 0;
    });
    for (const node of ordered) {
      const text = cloneTextWithoutControls(node).slice(0, 1800);
      if (text && !topTexts.has(text) && isOperationPrompt(text)) return text;
    }

    // Some layouts put the active instruction in a paragraph outside .step.
    for (const selector of ["#contentHolderbottom", ".contentHolder#contentHolderbottom"]) {
      for (const node of queryAcrossRoots(selector, roots)) {
        const paragraphs = Array.from(node.querySelectorAll(".rvParagraph, p, h4, h5, [role='heading']"));
        for (const paragraph of paragraphs) {
          if (!isVisible(paragraph)) continue;
          const text = cloneTextWithoutControls(paragraph).slice(0, 1000);
          if (text && isOperationPrompt(text)) return text;
        }
      }
    }
    return "";
  }

  function readActivePartNumber(wrapper, roots) {
    // Pearson's active subpart is commonly exposed as an sr-only h5 such as
    // <h5 id="part1">Part 1</h5> in the bottom content step.
    let current = wrapper;
    for (let depth = 0; current && depth < 8; depth += 1, current = current.parentElement) {
      const headings = [];
      if (current.matches?.('[id^="part" i], h5.sr-only, [data-part-number]')) headings.push(current);
      try { headings.push(...current.querySelectorAll('[id^="part" i], h5.sr-only, [data-part-number]')); } catch { /* ignore */ }
      for (const heading of headings) {
        const idMatch = String(heading.id || "").match(/^part(\d+)$/i);
        const dataMatch = String(heading.getAttribute?.("data-part-number") || "").match(/^(\d+)$/);
        const text = cleanText(heading.innerText || heading.textContent || "");
        const textMatch = text.match(/\bPart\s+(\d+)(?:\s+of\s+\d+)?\b/i);
        const number = Number(idMatch?.[1] || dataMatch?.[1] || textMatch?.[1]);
        if (Number.isInteger(number) && number >= 1 && number <= 26) return number;
      }
      if (current.classList?.contains("step")) break;
    }

    // If the heading is a sibling, prioritize the visible step that owns
    // the current editor instead of choosing the first hidden/neighboring step.
    const bottomSteps = [
      ...queryAcrossRoots("#contentHolderbottom .step", roots),
      ...queryAcrossRoots(".contentHolder#contentHolderbottom .step", roots)
    ].filter((step, index, all) => isVisible(step) && all.indexOf(step) === index);
    const activeStep = bottomSteps.find((step) => step.contains(wrapper)) ||
      bottomSteps.find((step) => step.querySelector(".equation.inputField, .eqEditor.inputField")) ||
      bottomSteps[0];
    if (activeStep) {
      const heading = activeStep.querySelector('[id^="part" i], h5.sr-only, [data-part-number]');
      const idMatch = String(heading?.id || "").match(/^part(\d+)$/i);
      const dataMatch = String(heading?.getAttribute?.("data-part-number") || "").match(/^(\d+)$/);
      const text = cleanText(heading?.innerText || heading?.textContent || activeStep.innerText || "");
      const textMatch = text.match(/\bPart\s+(\d+)(?:\s+of\s+\d+)?\b/i);
      const number = Number(idMatch?.[1] || dataMatch?.[1] || textMatch?.[1]);
      if (Number.isInteger(number) && number >= 1 && number <= 26) return number;
    }
    return null;
  }

  function isFunctionEvaluationPrompt(roots) {
    for (const selector of ["#top .contentHolder .step", "#contentHoldertop .step"]) {
      for (const node of queryAcrossRoots(selector, roots)) {
        const text = cleanText(node.innerText || node.textContent || "");
        if (/find\s+the\s+following\s+for\s+the\s+function/i.test(text) && /\bf\s*(?:left\s+parenthesis|\()/i.test(text)) return true;
      }
    }
    return false;
  }

  function isFunctionOperationsPrompt(roots) {
    for (const selector of ["#top .contentHolder .step", "#contentHoldertop .step"]) {
      for (const node of queryAcrossRoots(selector, roots)) {
        const text = cleanText(node.innerText || node.textContent || "");
        if (/for\s+the\s+given\s+functions?\s+f\s+and\s+g/i.test(text) &&
            /complete\s+parts?\s*\(?\s*a\s*\)?\s*[-–]\s*\(?\s*h\s*\)?/i.test(text) &&
            /f\s*(?:left\s+parenthesis|\()\s*x/i.test(text) &&
            /g\s*(?:left\s+parenthesis|\()\s*x/i.test(text)) return true;
      }
    }
    return false;
  }

  function getFieldSemantic(wrapper, roots, functionPrompt, allowActivePartFallback) {
    const localContexts = [];
    let current = wrapper;
    for (let depth = 0; current && depth < 6; depth += 1, current = current.parentElement) {
      const text = cloneTextWithoutControls(current);
      if (text && text.length <= 700) localContexts.push(text);
      if (current.classList?.contains("step")) break;
    }
    const context = localContexts[0] || "";
    const combined = localContexts.join(" | ");
    const lower = combined.toLowerCase();
    let answerKey = "";
    if (/\bdomain\b/.test(lower)) answerKey = "domain";
    else if (/\brange\b/.test(lower)) answerKey = "range";
    else if (!functionPrompt && /\bfunction\b/.test(lower)) answerKey = "function";

    // If the active field's nearby text includes the requested subpart,
    // prefer that explicit match over a generic Part N marker.
    const explicitPartPatterns = [
      { key: "a", pattern: /\bf\s*(?:left\s+parenthesis\s+0\s+right\s+parenthesis|\(\s*0\s*\))/i },
      { key: "b", pattern: /\bf\s*(?:left\s+parenthesis\s+1\s+right\s+parenthesis|\(\s*1\s*\))/i },
      { key: "c", pattern: /\bf\s*(?:left\s+parenthesis\s+(?:negative\s+1|-1)\s+right\s+parenthesis|\(\s*-1\s*\))/i },
      { key: "d", pattern: /\bf\s*(?:left\s+parenthesis\s+(?:negative\s+x|-x)\s+right\s+parenthesis|\(\s*-x\s*\))/i },
      { key: "e", pattern: /(?:negative\s+|-)f\s*(?:left\s+parenthesis\s+x\s+right\s+parenthesis|\(\s*x\s*\))/i },
      { key: "f", pattern: /\bf\s*(?:left\s+parenthesis\s+x\s+plus\s+1\s+right\s+parenthesis|\(\s*x\s*\+\s*1\s*\))/i },
      { key: "g", pattern: /\bf\s*(?:left\s+parenthesis\s+4\s*x\s+right\s+parenthesis|\(\s*4x\s*\))/i },
      { key: "h", pattern: /\bf\s*(?:left\s+parenthesis\s+x\s+plus\s+h\s+right\s+parenthesis|\(\s*x\s*\+\s*h\s*\))/i }
    ];
    if (!answerKey && functionPrompt) {
      const explicitMatches = explicitPartPatterns.filter((item) => item.pattern.test(context));
      if (explicitMatches.length === 1) answerKey = explicitMatches[0].key;
    }

    const activePartNumber = functionPrompt ? readActivePartNumber(wrapper, roots) : null;
    // Only use a global active-part marker as a fallback when there is exactly
    // one visible editor field. If several fields are present, their individual
    // context must identify each subpart; otherwise filling is deliberately disabled.
    if (!answerKey && functionPrompt && allowActivePartFallback && activePartNumber) {
      answerKey = "abcdefgh"[activePartNumber - 1] || "";
    }
    const activeSubpartText = findActiveSubpartText(wrapper, roots);
    return { answerKey, context, activePartNumber, activeSubpartText, partSource: answerKey ? (activePartNumber ? "active MyLab part" : "nearby prompt text") : "unmatched" };
  }

  function getAnswerFields(roots = getSearchRoots()) {
    const selector = [
      'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="password"])',
      "textarea", '[contenteditable="true"]', '[role="textbox"]'
    ].join(",");
    const found = [];
    const seen = new Set();
    const functionPrompt = isFunctionEvaluationPrompt(roots) || isFunctionOperationsPrompt(roots);

    // Standard visible text fields.
    for (const element of queryAcrossRoots(selector, roots)) {
      if (seen.has(element) || !isVisible(element) || element.disabled || element.readOnly) continue;
      // Pearson's equation editor has a separate adapter below; do not count its
      // visually hidden focus input as a generic text box.
      if (element.closest?.(".equation.inputField, .eqEditor.inputField")) continue;
      seen.add(element);
      const hint = [element.getAttribute("aria-label"), element.getAttribute("placeholder"), element.name, element.id].join(" ");
      if (/search|filter|password|email|username|navigation/i.test(hint) || hasNavigationAncestor(element)) continue;
      const label = element.getAttribute("aria-label") || element.getAttribute("placeholder") || element.name || element.id || `Answer field ${found.length + 1}`;
      found.push({ element, wrapper: element, kind: "text", answerKey: "", context: "", label: String(label).slice(0, 100), tag: element.tagName.toLowerCase(), type: element.type || "text" });
    }

    // MyLab answer-entry fields are equation-editor widgets. Their actual input
    // is visually hidden inside .hiddenInputContainer, so visibility must be
    // checked on the visible .equation.inputField widget instead of the input.
    const editorSelector = ".equation.inputField, .eqEditor.inputField";
    const editorWrappers = queryAcrossRoots(editorSelector, roots)
      .filter((wrapper) => isVisible(wrapper) && !hasNavigationAncestor(wrapper) &&
        wrapper.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]'));
    // If MyLab exposes exactly one equation editor in the active prompt, its
    // Part N heading is an unambiguous subpart identifier. Other generic page
    // controls (for example, hidden/player controls) must not disable this.
    const allowActivePartFallback = functionPrompt && editorWrappers.length === 1;
    for (const wrapper of editorWrappers) {
      const element = wrapper.querySelector('input:not([type="hidden"]), textarea, [contenteditable="true"]');
      if (!element || seen.has(element) || element.disabled || element.readOnly) continue;
      seen.add(element);
      const semantic = getFieldSemantic(wrapper, roots, functionPrompt, allowActivePartFallback);
      const accessibleLabel = cleanText(wrapper.getAttribute("aria-label") || element.getAttribute("aria-label") || "");
      const fallbackLabel = accessibleLabel || wrapper.id || `Equation answer ${found.length + 1}`;
      const label = semantic.answerKey
        ? `${semantic.answerKey[0].toUpperCase()}${semantic.answerKey.slice(1)} answer`
        : fallbackLabel;
      found.push({
        element,
        wrapper,
        kind: "equation-editor",
        answerKey: semantic.answerKey,
        context: semantic.context,
        activePartNumber: semantic.activePartNumber,
        partSource: semantic.partSource,
        activeSubpartText: semantic.activeSubpartText,
        label: String(label).slice(0, 100),
        tag: element.tagName.toLowerCase(),
        type: "equation editor"
      });
    }

    // Keep DOM order stable so the field index used by the popup remains valid.
    found.sort((a, b) => {
      if (a.wrapper === b.wrapper) return 0;
      const relation = a.wrapper.compareDocumentPosition(b.wrapper);
      return relation & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : relation & Node.DOCUMENT_POSITION_PRECEDING ? 1 : 0;
    });
    return found;
  }

  function dropdownControlLabel(control) {
    const direct = cleanText(
      control.getAttribute("aria-label") ||
      control.getAttribute("title") ||
      control.getAttribute("data-label") ||
      control.getAttribute("name") ||
      ""
    );
    if (direct) return direct.slice(0, 120);
    const labelledBy = String(control.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    for (const id of labelledBy) {
      for (const root of getSearchRoots()) {
        let label = null;
        try {
          if (root.getElementById) label = root.getElementById(id);
          if (!label) label = [...root.querySelectorAll("[id]")].find((node) => node.id === id) || null;
        } catch { /* Continue through other search roots. */ }
        const text = label ? cleanText(label.innerText || label.textContent || "") : "";
        if (text) return text.slice(0, 120);
      }
    }
    const externalLabel = control.labels?.[0] ||
      control.closest?.("label") ||
      control.parentElement?.querySelector?.("label");
    const labelText = cleanText(externalLabel?.innerText || externalLabel?.textContent || "");
    if (labelText) return labelText.slice(0, 120);
    const dijitLabel = control.closest?.(".dijitSelect, .dijitComboBox")?.querySelector?.(".dijitSelectLabel, .dijitButtonText");
    return cleanText(dijitLabel?.innerText || dijitLabel?.textContent || "Dropdown answer").slice(0, 120);
  }

  function isPlaceholderDropdownOption(value, optionIndex) {
    const normalized = cleanText(value).toLowerCase();
    return optionIndex === 0 &&
      /^(?:select|choose|pick)(?:\s+(?:one|an?\s+option))?(?:\s*\.{0,3})?$/.test(normalized);
  }

  function getDropdownOptionContainers(control, roots) {
    const containers = [];
    const seen = new Set();
    const add = (node) => {
      if (node && !seen.has(node)) {
        seen.add(node);
        containers.push(node);
      }
    };

    const controlIds = [
      ...String(control.getAttribute("aria-controls") || "").split(/\s+/),
      ...String(control.getAttribute("aria-owns") || "").split(/\s+/),
      ...String(control.getAttribute("data-controls") || "").split(/\s+/)
    ].filter(Boolean);
    for (const id of controlIds) {
      for (const root of roots) {
        try {
          let node = root.getElementById?.(id) || null;
          if (!node) node = [...root.querySelectorAll("[id]")].find((candidate) => candidate.id === id) || null;
          add(node);
        } catch { /* Continue through other roots. */ }
      }
    }

    const owner = control.closest?.(".dijitSelect, .dijitComboBox, [role='combobox']");
    add(owner);
    add(control);
    for (const node of [control, owner].filter(Boolean)) {
      try {
        for (const nested of node.querySelectorAll('[role="listbox"], [role="menu"], .dijitMenu, .dijitSelectMenu, .dijitPopup')) {
          add(nested);
        }
      } catch { /* Ignore an individual custom widget root. */ }
    }
    if (control.id) {
      const popupNodes = queryAcrossRoots('[role="listbox"], [role="menu"], .dijitMenu, .dijitSelectMenu, .dijitPopup', roots);
      for (const list of popupNodes) {
        const labelledBy = String(list.getAttribute("aria-labelledby") || "").split(/\s+/);
        if (labelledBy.includes(control.id)) add(list);
      }
    }
    return containers;
  }

  function getCustomDropdownOptions(control, roots) {
    const containers = getDropdownOptionContainers(control, roots);
    const selector = '[role="option"], [role="menuitemradio"], .dijitMenuItem';
    const nodes = [];
    const seen = new Set();
    for (const container of containers) {
      if (container.matches?.(selector) && !seen.has(container)) {
        seen.add(container);
        nodes.push(container);
      }
      try {
        for (const option of container.querySelectorAll(selector)) {
          if (!seen.has(option)) {
            seen.add(option);
            nodes.push(option);
          }
        }
      } catch { /* Ignore unavailable custom option containers. */ }
    }
    return nodes.filter((option) =>
      option.isConnected &&
      option.getAttribute("aria-disabled") !== "true" &&
      !option.disabled &&
      cleanText(option.getAttribute("aria-label") || option.innerText || option.textContent || "")
    );
  }

  function getMultipleChoiceGroups(roots) {
    const groups = [];
    const seen = new Set();

    // Pearson radio-button multiple-choice questions.
    const radioSelectors = [
      '.xlMultipleChoice[role="radiogroup"]',
      '.xlMultipleChoice[aria-labelledby]',
      '[role="radiogroup"].xlMultipleChoice'
    ].join(",");
    for (const group of queryAcrossRoots(radioSelectors, roots)) {
      if (seen.has(group) || !isVisible(group)) continue;
      seen.add(group);
      const radios = Array.from(group.querySelectorAll('input[type="radio"], [role="radio"]'));
      const choices = [];
      for (const radio of radios) {
        const wrapper = radio.closest(".xlMultipleChoice-child") || radio.parentElement;
        if (radio.disabled || radio.getAttribute("aria-disabled") === "true") continue;
        const aria = cleanText(radio.getAttribute("aria-label") || "");
        const content = cleanText(wrapper?.querySelector(".mcAnswerContent")?.innerText || "");
        const raw = aria || content;
        if (!raw) continue;
        const labelMatch = raw.match(/^([A-Z])\s*[.)]\s*/i);
        const label = labelMatch ? labelMatch[1].toUpperCase() : String.fromCharCode(65 + choices.length);
        const text = cleanText(raw.replace(/^([A-Z])\s*[.)]\s*/i, ""));
        choices.push({
          index: choices.length,
          label,
          text,
          accessibleLabel: raw.slice(0, 400),
          checked: Boolean(radio.checked || radio.getAttribute("aria-checked") === "true")
        });
      }
      if (choices.length) {
        groups.push({
          kind: "radio",
          element: group,
          label: dropdownControlLabel(group) || "Answer choices",
          choices
        });
      }
    }

    // Native HTML select menus, including visually-hidden Dojo selects whose
    // visible wrapper is .dijitSelect.
    const nativeSelects = queryAcrossRoots("select:not([multiple])", roots);
    for (const select of nativeSelects) {
      if (seen.has(select) || select.disabled || hasNavigationAncestor(select)) continue;
      const wrapper = select.closest(".dijitSelect, .dijitComboBox");
      if (!isVisible(select) && !(wrapper && isVisible(wrapper))) continue;
      const choices = [];
      Array.from(select.options || []).forEach((option, optionIndex) => {
        const labelText = cleanText(option.label || option.textContent || option.innerText || "");
        if (!labelText || option.disabled || option.parentElement?.disabled ||
            isPlaceholderDropdownOption(labelText, optionIndex)) return;
        choices.push({
          index: choices.length,
          optionIndex,
          label: String.fromCharCode(65 + choices.length),
          text: labelText.slice(0, 800),
          value: String(option.value ?? ""),
          checked: select.selectedIndex === optionIndex
        });
      });
      if (choices.length) {
        seen.add(select);
        if (wrapper) seen.add(wrapper);
        groups.push({
          kind: "native-select",
          element: select,
          trigger: wrapper || select,
          label: dropdownControlLabel(select) || dropdownControlLabel(wrapper || select),
          choices
        });
      }
    }

    // Custom select/combobox widgets. Only include a widget when its associated
    // option list can be found, avoiding unrelated buttons and navigation menus.
    const customSelector = '[role="combobox"], [aria-haspopup="listbox"], .dijitSelect, .dijitComboBox';
    for (const control of queryAcrossRoots(customSelector, roots)) {
      const widget = control.closest?.(".dijitSelect, .dijitComboBox") || control;
      if (seen.has(control) || seen.has(widget) || !isVisible(control) || hasNavigationAncestor(control)) continue;
      if (control.querySelector?.("select:not([multiple])")) continue;
      const optionNodes = getCustomDropdownOptions(control, roots);
      if (!optionNodes.length) continue;
      const choices = optionNodes.map((option, index) => {
        const text = cleanText(option.getAttribute("aria-label") || option.innerText || option.textContent || "");
        const rawLabel = cleanText(option.getAttribute("data-label") || option.getAttribute("aria-label") || "");
        const labelMatch = rawLabel.match(/^([A-Z])\s*[.)]\s*/i);
        return {
          index,
          label: labelMatch ? labelMatch[1].toUpperCase() : String.fromCharCode(65 + index),
          text: text.slice(0, 800),
          optionId: String(option.id || option.getAttribute("data-value") || option.getAttribute("data-option-value") || ""),
          checked: option.getAttribute("aria-selected") === "true" ||
            option.getAttribute("aria-checked") === "true" ||
            /\b(selected|checked|active)\b/i.test(String(option.className || ""))
        };
      }).filter((choice) => choice.text);
      if (choices.length) {
        seen.add(widget);
        groups.push({
          kind: "custom-dropdown",
          element: control,
          trigger: control,
          label: dropdownControlLabel(control) || "Dropdown answer",
          choices
        });
      }
    }

    return groups;
  }

    function findQuestionText(roots, fields, choiceGroups) {
    const pearsonPrompt = extractPearsonStep(roots);
    if (pearsonPrompt) return pearsonPrompt;
    return findFallbackQuestion(roots, fields, choiceGroups);
  }


  function fieldSignature(field) {
    const wrapper = field?.wrapper;
    const element = field?.element;
    const className = typeof wrapper?.className === "string" ? wrapper.className : "";
    return [
      field?.kind || "",
      element?.tagName || "",
      element?.getAttribute?.("type") || "",
      field?.label || "",
      field?.answerKey || "",
      field?.activePartNumber || "",
      String(field?.context || "").slice(0, 180),
      String(field?.activeSubpartText || "").slice(0, 180),
      className.slice(0, 120)
    ].join("::").slice(0, 700);
  }

  function serializeRelevantNode(node, label, limit = 14000) {
    if (!node || typeof node.cloneNode !== "function") return "";
    const clone = node.cloneNode(true);
    for (const item of clone.querySelectorAll(
      "script, style, noscript, iframe, object, embed, button, input, textarea, select, option, [contenteditable='true'], .hiddenInputContainer"
    )) item.remove();

    const elements = [clone, ...clone.querySelectorAll("*")];
    for (const element of elements) {
      for (const attribute of [...(element.attributes || [])]) {
        const name = attribute.name.toLowerCase();
        if (name.startsWith("on") ||
            ["id", "name", "value", "src", "srcset", "href", "action", "formaction", "nonce", "integrity"].includes(name) ||
            /token|secret|session|student|account|authorization|cookie|password/i.test(name)) {
          element.removeAttribute(attribute.name);
        }
      }
    }
    const html = clone.outerHTML || "";
    return `<section data-pma-fragment="${label}">${html.slice(0, limit)}</section>`;
  }

  function captureQuestionHtml(question, fields, choiceGroups, roots) {
    const fragments = [];
    const fragmentNodes = [];
    const add = (node, label) => {
      if (!node || fragmentNodes.some((existing) => existing === node || existing.contains?.(node) || node.contains?.(existing))) return;
      const html = serializeRelevantNode(node, label);
      if (html) {
        fragmentNodes.push(node);
        fragments.push(html);
      }
    };

    const questionNode = question?.element?.closest?.(".step") || question?.element;
    add(questionNode, "question-instructions");

    for (const field of fields || []) {
      const step = field.wrapper?.closest?.(".step") || field.wrapper?.parentElement;
      add(step, "active-answer-step");
    }
    for (const group of choiceGroups || []) {
      const step = group.element?.closest?.(".step") || group.element;
      add(step, "answer-choices");
    }

    const mediaNotes = [];
    const relevant = (element) => fragmentNodes.some((node) => node === element || node.contains?.(element));
    for (const element of queryAcrossRoots("img, canvas, svg, math, video", roots)) {
      if (!isVisible(element) || !relevant(element) || mediaNotes.length >= 24) continue;
      const rect = element.getBoundingClientRect();
      const tag = element.tagName.toLowerCase();
      if (tag === "img") {
        mediaNotes.push(`Image: ${cleanText(element.alt || element.getAttribute("aria-label") || element.title || "no accessible description")} (${Math.round(rect.width)}×${Math.round(rect.height)})`);
      } else if (tag === "canvas") {
        mediaNotes.push(`Canvas graphic: ${element.width}×${element.height} pixels; pixel content is not included in this HTML capture.`);
      } else if (tag === "video") {
        mediaNotes.push(`Video/media element: ${Math.round(rect.width)}×${Math.round(rect.height)}; media content is not included.`);
      }
    }

    const html = fragments.join("\n");
    return {
      html: html.slice(0, 32000),
      mediaSummary: mediaNotes.join("\n").slice(0, 5000),
      htmlTruncated: html.length > 32000
    };
  }

  function getFrameDiagnostics(roots, fields, choiceGroups, question) {
    const bodyText = cleanText(document.body?.innerText || document.body?.textContent || "");
    let canvasCount = 0;
    let imageCount = 0;
    let mathNodeCount = 0;
    let iframeCount = 0;
    const mediaSamples = [];
    const iframeSamples = [];
    for (const root of roots) {
      try {
        canvasCount += root.querySelectorAll("canvas").length;
        imageCount += root.querySelectorAll("img").length;
        mathNodeCount += root.querySelectorAll("math, mjx-container, .MathJax, [aria-label*='math' i], .equation[aria-label]").length;
        iframeCount += root.querySelectorAll("iframe").length;
        for (const img of root.querySelectorAll("img")) {
          if (!isVisible(img) || mediaSamples.length >= 5) continue;
          mediaSamples.push({
            kind: "image",
            alt: String(img.alt || img.getAttribute("aria-label") || img.title || "(no accessible description)").slice(0, 120),
            width: Math.round(img.getBoundingClientRect().width),
            height: Math.round(img.getBoundingClientRect().height)
          });
        }
        for (const frame of root.querySelectorAll("iframe")) {
          if (iframeSamples.length >= 8) break;
          iframeSamples.push({
            title: String(frame.title || frame.getAttribute("aria-label") || "(untitled)").slice(0, 80),
            srcHost: (() => { try { return new URL(frame.src, location.href).hostname || "blank"; } catch { return "blank/opaque"; } })(),
            width: Math.round(frame.getBoundingClientRect().width),
            height: Math.round(frame.getBoundingClientRect().height)
          });
        }
      } catch { /* Ignore inaccessible roots. */ }
    }
    return {
      version: PMA_VERSION,
      responded: true,
      frameUrl: String(location.href).slice(0, 180),
      frameHost: location.hostname || "blank/opaque",
      bodyTextLength: bodyText.length,
      bodyPreview: bodyText.slice(0, 280),
      shadowRootCount: Math.max(0, roots.length - 1),
      questionCandidateCount: question.candidateCount,
      questionTextLength: question.text.length,
      questionScore: question.score,
      selectedQuestionTag: question.selectedTag,
      selectedQuestionSelector: question.selectedSelector,
      questionSource: question.source,
      candidatePreviews: question.previews,
      answerFieldCount: fields.length,
      equationEditorFieldCount: fields.filter((field) => field.kind === "equation-editor").length,
      answerFieldPreviews: fields.slice(0, 8).map((field) => `${field.kind || "text"}[${field.label}${field.answerKey ? `; key=${field.answerKey}` : ""}${field.activePartNumber ? `; part=${field.activePartNumber}` : ""}]`),
      multipleChoiceGroupCount: choiceGroups.length,
      nativeDropdownCount: choiceGroups.filter((group) => group.kind === "native-select").length,
      customDropdownCount: choiceGroups.filter((group) => group.kind === "custom-dropdown").length,
      multipleChoicePreviews: choiceGroups.slice(0, 3).map((group, groupIndex) =>
        `${group.kind || "radio"} group ${groupIndex + 1}: ${group.choices.map((choice) => `${choice.label}. ${choice.text}`).join(" | ")}`.slice(0, 600)
      ),
      canvasCount,
      imageCount,
      mathNodeCount,
      nestedIframeCount: iframeCount,
      visibleMedia: mediaSamples,
      nestedFrames: iframeSamples
    };
  }

  function readEquationEditorState(wrapper) {
    const equationDocument = wrapper?.querySelector?.(".eqDocument");
    if (!equationDocument) {
      return { available: false, hasContent: false, text: "", className: "" };
    }
    const text = cleanText(equationDocument.textContent || "");
    const isEmpty = equationDocument.classList.contains("empty");
    // In Pearson's markup the focusNode input is only a keyboard-capture
    // target. The answer itself is rendered into .eqDocument; the input's
    // value can stay empty even when the equation widget has accepted text.
    const hasContent = !isEmpty && Boolean(
      text || equationDocument.querySelector(".eqSymbol, .eqVariable, .eqNumber, .eqOp, [aria-label]")
    );
    return {
      available: true,
      hasContent,
      text: text.slice(0, 180),
      className: String(equationDocument.className || "")
    };
  }

  async function setNativeValue(element, value, wrapper = element, equationEditor = false) {
    const text = String(value);
    try { wrapper?.scrollIntoView?.({ block: "center", inline: "nearest" }); } catch { /* no-op */ }
    try { wrapper?.click?.(); } catch { /* no-op */ }
    element.focus();

    if (equationEditor) {
      // Pearson's equation editor listens to incremental edits on its hidden
      // focusNode. A single bulk insertText call can update that input without
      // giving the editor's parser a chance to process each token. Insert one
      // character at a time and leave superscript mode immediately after the
      // exponent digits, before continuing with the next term.
      const compactText = text.replace(/\s+/g, "");
      const equationDocument = wrapper?.querySelector?.(".eqDocument");
      const wasNonEmpty = Boolean(equationDocument && !equationDocument.classList.contains("empty"));
      let method = "character-by-character execCommand(insertText)";
      let commandCount = 0;
      let successfulCommands = 0;

      try {
        if (typeof element.setSelectionRange === "function") {
          element.setSelectionRange(0, String(element.value || "").length);
        }
      } catch { /* The editor may manage its own selection. */ }

      // Clear prior text in the focus input when possible. If the visible
      // equation already has content, use the editor's own select/delete
      // commands before sending the replacement expression.
      if (wasNonEmpty) {
        try {
          document.execCommand("selectAll", false, null);
          document.execCommand("delete", false, null);
        } catch { /* Continue; the subsequent result verification will catch failure. */ }
        await new Promise((resolve) => setTimeout(resolve, 30));
      }

      const sendArrowRight = () => {
        const options = {
          key: "ArrowRight", code: "ArrowRight", keyCode: 39, which: 39,
          bubbles: true, composed: true, cancelable: true
        };
        element.dispatchEvent(new KeyboardEvent("keydown", options));
        element.dispatchEvent(new KeyboardEvent("keyup", options));
      };

      for (let i = 0; i < compactText.length; i += 1) {
        const character = compactText[i];
        let inserted = false;
        try {
          inserted = document.execCommand("insertText", false, character);
        } catch { inserted = false; }
        commandCount += 1;
        if (inserted) successfulCommands += 1;

        // Pearson creates the superscript slot asynchronously after receiving
        // the caret marker. Give it time to create that slot before sending the
        // exponent digit; otherwise the digit can be dropped and the editor
        // serializes an empty @Sup{} token.
        const currentStartsExponent = character === "^" && /\d/.test(compactText[i + 1] || "");
        if (currentStartsExponent) {
          await new Promise((resolve) => setTimeout(resolve, 85));
        }

        // Move out of superscript only after the complete exponent number has
        // had time to reach Pearson's internal model. Restrict this to digits
        // immediately following the latest caret marker, so later coefficients
        // and constants cannot trigger additional cursor moves.
        const exponentStart = compactText.lastIndexOf("^", i);
        const exponentDigits = exponentStart >= 0 ? compactText.slice(exponentStart + 1, i + 1) : "";
        const exponentDigitEndsHere = /\d/.test(character) && /^\d+$/.test(exponentDigits) &&
          !/\d/.test(compactText[i + 1] || "");
        const commandStart = compactText.lastIndexOf("\\", i);
        const commandText = commandStart >= 0 ? compactText.slice(commandStart, i + 1) : "";
        const commandTokenEndsHere = /^\\[a-z]+$/i.test(commandText) &&
          !/[a-z]/i.test(compactText[i + 1] || "");
        if (exponentDigitEndsHere) {
          await new Promise((resolve) => setTimeout(resolve, 85));
          sendArrowRight();
          await new Promise((resolve) => setTimeout(resolve, 45));
        } else if (commandTokenEndsHere) {
          // Give Pearson's equation parser time to convert tokens such as \inf
          // and \cup before the next delimiter is inserted.
          await new Promise((resolve) => setTimeout(resolve, 85));
        } else {
          await new Promise((resolve) => setTimeout(resolve, 18));
        }
      }

      element.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
      // Allow Pearson's component to render the MathML-like token tree.
      await new Promise((resolve) => setTimeout(resolve, 100));
      return {
        method,
        commandAccepted: successfulCommands === commandCount && commandCount > 0,
        commandCount,
        successfulCommands,
        inputValue: String(element.value || ""),
        inputValueLength: String(element.value || "").length,
        maxLength: element.maxLength,
        focused: document.activeElement === element
      };
    }

    try {
      element.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, composed: true, inputType: "insertText", data: text }));
    } catch { /* Older Firefox builds may not expose InputEvent options. */ }
    if (element.isContentEditable || element.getAttribute("contenteditable") === "true") {
      element.textContent = text;
    } else {
      const proto = element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
      if (setter) setter.call(element, text);
      else element.value = text;
    }
    try {
      element.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true, inputType: "insertText", data: text }));
    } catch {
      element.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
    element.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    return { method: "native value setter", commandAccepted: true, inputValue: String(element.value ?? element.textContent ?? "") };
  }

  function verifyFilledField(field, answer) {
    if (field.kind === "equation-editor") {
      const state = readEquationEditorState(field.wrapper);
      // Pearson's focusNode input is not the answer model. Prefer its visible
      // equation document, and only fall back to input.value if this particular
      // editor version does not expose .eqDocument.
      if (state.available) return { ok: state.hasContent, state };
    }
    const actual = String(field.element.value ?? field.element.textContent ?? "");
    return { ok: actual === String(answer), state: null };
  }

  async function selectMultipleChoice(groupIndex, choiceIndex) {
    const roots = getSearchRoots();
    const groups = getMultipleChoiceGroups(roots);
    const group = groups[Number(groupIndex)];
    const choice = group?.choices?.[Number(choiceIndex)];
    if (!group || !choice) return { ok: false, error: "That MyLab dropdown or answer choice is no longer available. Scan the question again." };

    try {
      if (group.kind === "native-select") {
        const select = group.element;
        const option = Array.from(select.options || [])[Number(choice.optionIndex)];
        if (!select || !option || option.disabled) {
          return { ok: false, error: "The requested dropdown option could not be found or is disabled." };
        }
        const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
        if (setter) setter.call(select, option.value);
        else select.value = option.value;
        select.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
        select.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
        await new Promise((resolve) => setTimeout(resolve, 40));
        const verified = select.selectedIndex === Number(choice.optionIndex) &&
          String(select.options[select.selectedIndex]?.value ?? "") === String(option.value ?? "");
        return verified
          ? { ok: true, message: \`Selected "\${choice.text}" in \${group.label}. The assignment was not submitted.\` }
          : { ok: false, error: \`MyLab did not confirm "\${choice.text}" in \${group.label}.\` };
      }

      if (group.kind === "custom-dropdown") {
        const trigger = group.trigger || group.element;
        const beforeValue = cleanText(
          trigger.getAttribute("aria-valuetext") ||
          trigger.querySelector?.(".dijitSelectLabel, .dijitButtonText")?.textContent ||
          trigger.getAttribute("aria-label") ||
          trigger.innerText ||
          trigger.textContent ||
          ""
        );
        let optionNodes = getCustomDropdownOptions(trigger, getSearchRoots());
        let option = optionNodes[Number(choiceIndex)];
        if (!option || !isVisible(option)) {
          trigger.scrollIntoView?.({ block: "center", inline: "nearest" });
          trigger.focus?.();
          trigger.click();
          await new Promise((resolve) => setTimeout(resolve, 120));
          optionNodes = getCustomDropdownOptions(trigger, getSearchRoots());
          option = optionNodes[Number(choiceIndex)] || optionNodes.find((node) =>
            cleanText(node.getAttribute("aria-label") || node.innerText || node.textContent || "") === choice.text
          );
        }
        if (!option) {
          return { ok: false, error: \`Opened \${group.label}, but could not locate the option "\${choice.text}".\` };
        }
        option.scrollIntoView?.({ block: "nearest" });
        option.click();
        await new Promise((resolve) => setTimeout(resolve, 80));
        const currentValue = cleanText(
          trigger.getAttribute("aria-valuetext") ||
          trigger.querySelector?.(".dijitSelectLabel, .dijitButtonText")?.textContent ||
          trigger.getAttribute("aria-label") ||
          trigger.innerText ||
          trigger.textContent ||
          ""
        );
        const selected = option.getAttribute("aria-selected") === "true" ||
          option.getAttribute("aria-checked") === "true" ||
          /\b(selected|checked|active)\b/i.test(String(option.className || ""));
        const valueChangedToChoice = currentValue.toLowerCase().includes(choice.text.toLowerCase()) &&
          (currentValue !== beforeValue || beforeValue.toLowerCase().includes(choice.text.toLowerCase()));
        return selected || valueChangedToChoice
          ? { ok: true, message: \`Selected "\${choice.text}" in \${group.label}. The assignment was not submitted.\` }
          : { ok: false, error: \`Clicked "\${choice.text}", but MyLab did not confirm the dropdown selection. Check the question and choose it manually if needed.\` };
      }

      // Existing Pearson radio-button multiple-choice adapter.
      const radios = Array.from(group.element.querySelectorAll('input[type="radio"], [role="radio"]'))
        .filter((radio) => !radio.disabled && radio.getAttribute("aria-disabled") !== "true");
      const radio = radios[Number(choiceIndex)];
      if (!radio) return { ok: false, error: "The selected radio option could not be found." };
      radio.focus();
      radio.click();
      let verified = Boolean(radio.checked || radio.getAttribute("aria-checked") === "true");
      if (!verified) {
        const widget = radio.closest(".dijitRadio") || radio.closest(".mcButtonArea") || radio;
        widget.click();
        verified = Boolean(radio.checked || radio.getAttribute("aria-checked") === "true");
      }
      return verified
        ? { ok: true, message: \`Selected choice \${choice.label}. The assignment was not submitted.\` }
        : { ok: false, error: \`MyLab did not confirm that choice \${choice.label} was selected.\` };
    } catch (error) {
      return { ok: false, error: \`Could not select the option: \${String(error?.message || error).slice(0, 160)}\` };
    }
  }

  browser.runtime.onMessage.addListener(async (message) => {
    if (message?.type === "PMA_SCAN_FRAME") {
      try {
        const roots = getSearchRoots();
        const fields = getAnswerFields(roots);
        const multipleChoiceGroups = getMultipleChoiceGroups(roots);
        const question = findQuestionText(roots, fields, multipleChoiceGroups);
        const questionCapture = captureQuestionHtml(question, fields, multipleChoiceGroups, roots);
        const diagnostics = getFrameDiagnostics(roots, fields, multipleChoiceGroups, question);
        return Promise.resolve({
          ok: question.text.length >= 8,
          questionText: question.text,
          questionHtml: questionCapture.html,
          mediaSummary: questionCapture.mediaSummary,
          questionHtmlTruncated: questionCapture.htmlTruncated,
          score: question.score + (fields.length ? 4 : 0) + (multipleChoiceGroups.length ? 24 : 0),
          fields: fields.map((field, index) => ({
            index,
            fieldId: `field_${index}`,
            signature: fieldSignature(field),
            label: field.label,
            tag: field.tag,
            type: field.type,
            kind: field.kind,
            answerKey: field.answerKey,
            context: field.context,
            activePartNumber: field.activePartNumber,
            activeSubpartText: field.activeSubpartText,
            partSource: field.partSource
          })),
          multipleChoiceGroups: multipleChoiceGroups.map((group) => ({
            kind: group.kind || "radio",
            label: group.label,
            choices: group.choices.map((choice) => ({
              index: choice.index,
              label: choice.label,
              text: choice.text,
              checked: Boolean(choice.checked)
            }))
          })),
          diagnostics
        });
      } catch (error) {
        const detail = String(error?.message || error).slice(0, 240);
        return Promise.resolve({ ok: false, questionText: "", fields: [], multipleChoiceGroups: [], error: detail,
          diagnostics: { version: PMA_VERSION, responded: true, scanError: detail } });
      }
    }

    if (message?.type === "PMA_FILL_FRAME") {
      try {
        const fields = getAnswerFields();
        const index = Number(message.fieldIndex);
        if (!Number.isInteger(index) || index < 0 || !fields[index]) {
          return Promise.resolve({ ok: false, error: "That answer field is no longer available. Scan the question again." });
        }
        if (typeof message.answer !== "string" || !message.answer.trim()) {
          return Promise.resolve({ ok: false, error: "There is no answer to fill." });
        }
        const field = fields[index];
        if (message.signature && message.signature !== fieldSignature(field)) {
          return Promise.resolve({ ok: false, error: "The selected Pearson field changed after scanning. Scan the question again before filling it." });
        }
        const insertion = await setNativeValue(field.element, message.answer, field.wrapper, field.kind === "equation-editor");
        const verification = verifyFilledField(field, message.answer);
        if (verification.ok) {
          return Promise.resolve({ ok: true, message: `Entered ${field.label} using ${insertion.method}. The rendered MyLab field contains an answer; review it before checking the part.` });
        }
        if (field.kind === "equation-editor" && verification.state?.available) {
          return Promise.resolve({ ok: false, error: `Pearson did not render the inserted answer. Input method: ${insertion.method}; insertText commands: ${insertion.successfulCommands ?? (insertion.commandAccepted ? 1 : 0)}/${insertion.commandCount ?? 1}; focus-input value: ${JSON.stringify(insertion.inputValue || "")}; maxLength: ${insertion.maxLength ?? "unknown"}; focusNode focused: ${insertion.focused ?? (document.activeElement === field.element)}; equation document class: ${verification.state.className || "(none)"}; rendered text: ${verification.state.text || "(empty)"}.` });
        }
        return Promise.resolve({ ok: false, error: "The answer field did not retain the entered text. Review the field and try entering it manually." });
      } catch (error) {
        return Promise.resolve({ ok: false, error: `The selected field could not be filled: ${String(error?.message || error).slice(0, 160)}` });
      }
    }

    if (message?.type === "PMA_FILL_FIELDS_FRAME") {
      try {
        const fields = getAnswerFields();
        const requests = Array.isArray(message.fills) ? message.fills.slice(0, 16) : [];
        if (!requests.length) return Promise.resolve({ ok: false, error: "No matching answer fields were provided." });
        const results = [];
        for (const request of requests) {
          const index = Number(request.fieldIndex);
          const field = Number.isInteger(index) && index >= 0 ? fields[index] : null;
          if (!field || typeof request.answer !== "string" || !request.answer.trim()) {
            results.push({ fieldIndex: request.fieldIndex, ok: false, error: "Field or answer is unavailable." });
            continue;
          }
          if (request.signature && request.signature !== fieldSignature(field)) {
            results.push({ fieldIndex: index, ok: false, error: "Field changed since the scan. Scan the question again." });
            continue;
          }
          const insertion = await setNativeValue(field.element, request.answer, field.wrapper, field.kind === "equation-editor");
          const verification = verifyFilledField(field, request.answer);
          results.push({
            fieldIndex: index, label: field.label, answerKey: field.answerKey,
            activePartNumber: field.activePartNumber, ok: verification.ok,
            method: insertion.method,
            editorState: verification.state ? {
              hasContent: verification.state.hasContent,
              className: verification.state.className,
              text: verification.state.text
            } : null
          });
        }
        const succeeded = results.filter((item) => item.ok).length;
        const firstFailure = results.find((item) => !item.ok);
        const failureDetail = firstFailure?.editorState
          ? ` Pearson editor state: ${firstFailure.editorState.className || "(no class)"}; rendered text: ${firstFailure.editorState.text || "(empty)"}.`
          : "";
        return Promise.resolve({
          ok: succeeded > 0 && succeeded === results.length,
          filledCount: succeeded,
          results,
          message: succeeded === 1 && results.length === 1
            ? `Filled 1 matching MyLab answer field. Review it before checking the part.`
            : `Filled ${succeeded} of ${results.length} matching MyLab answer fields. Review them before checking the parts.${failureDetail}`
        });
      } catch (error) {
        return Promise.resolve({ ok: false, error: `Could not fill the matching fields: ${String(error?.message || error).slice(0, 160)}` });
      }
    }

    if (message?.type === "PMA_SELECT_CHOICE_FRAME") {
      return Promise.resolve(selectMultipleChoice(message.groupIndex, message.choiceIndex));
    }

    return false;
  });
})();
