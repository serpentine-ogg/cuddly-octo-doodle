/* Small, testable adapters for Pearson/Dojo dropdown option labels. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.PMA_DROPDOWN_UTILS = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeText(value) {
    return String(value || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/\u00a0/g, " ")
      .replace(/[\t\r ]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }

  function findById(root, id) {
    try {
      if (root?.getElementById) return root.getElementById(id);
      return [...(root?.querySelectorAll?.("[id]") || [])].find((node) => node.id === id) || null;
    } catch {
      return null;
    }
  }

  function readOptionText(option, roots = []) {
    if (!option) return "";
    const labelNode = option.querySelector?.(
      ".dijitMenuItemLabel, .xlFillinOptionLabel, [data-dojo-attach-point~='containerNode']"
    );
    const visibleLabel = normalizeText(labelNode?.innerText) || normalizeText(labelNode?.textContent);
    if (visibleLabel) return visibleLabel;

    const labelledBy = String(option.getAttribute?.("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    for (const id of labelledBy) {
      for (const root of roots) {
        const node = findById(root, id);
        const text = normalizeText(node?.innerText) || normalizeText(node?.textContent);
        if (text) return text;
      }
    }

    const accessibleLabel = normalizeText(option.getAttribute?.("aria-label"));
    if (accessibleLabel) return accessibleLabel;
    return normalizeText(option.innerText) || normalizeText(option.textContent);
  }

  function isPlaceholderOption(value, optionIndex) {
    if (optionIndex !== 0) return false;
    return /^(?:empty\s+selection|select|choose|pick)(?:\s+(?:one|an?\s+option))?(?:\s*\.{0,3})?$/
      .test(normalizeText(value).toLowerCase());
  }

  function buildChoices(optionNodes, roots = []) {
    const choices = [];
    Array.from(optionNodes || []).forEach((option, optionIndex) => {
      const text = readOptionText(option, roots);
      if (!text || isPlaceholderOption(text, optionIndex)) return;
      const rawLabel = normalizeText(option.getAttribute?.("data-label")) ||
        normalizeText(option.getAttribute?.("aria-label"));
      const labelMatch = rawLabel.match(/^([A-Z])\s*[.)]\s*/i);
      choices.push({
        index: choices.length,
        optionIndex,
        label: labelMatch ? labelMatch[1].toUpperCase() : String.fromCharCode(65 + choices.length),
        text: text.slice(0, 800),
        optionId: String(option.id || option.getAttribute?.("data-value") || option.getAttribute?.("data-option-value") || ""),
        checked: option.getAttribute?.("aria-selected") === "true" ||
          option.getAttribute?.("aria-checked") === "true" ||
          /\b(selected|checked)\b/i.test(String(option.className || ""))
      });
    });
    return choices;
  }

  return Object.freeze({ normalizeText, readOptionText, isPlaceholderOption, buildChoices });
});
