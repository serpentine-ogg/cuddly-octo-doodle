/* Validate ChatGPT output before any answer is mapped to a Pearson field. */
(function (root) {
  "use strict";

  function collectJsonObjects(source) {
    const found = [];
    for (let start = 0; start < source.length; start += 1) {
      if (source[start] !== "{") continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let index = start; index < source.length; index += 1) {
        const character = source[index];
        if (inString) {
          if (escaped) escaped = false;
          else if (character === "\\") escaped = true;
          else if (character === '"') inString = false;
          continue;
        }
        if (character === '"') inString = true;
        else if (character === "{") depth += 1;
        else if (character === "}") {
          depth -= 1;
          if (depth === 0) {
            const snippet = source.slice(start, index + 1);
            try {
              const value = JSON.parse(snippet);
              if (value && typeof value === "object" && !Array.isArray(value)) found.push(value);
            } catch { /* Continue searching after malformed or incomplete objects. */ }
            start = index;
            break;
          }
        }
      }
    }
    return found;
  }

  function parseJsonObject(raw) {
    const source = String(raw || "").replace(/^\uFEFF/, "").trim();
    if (!source) throw new Error("ChatGPT returned an empty response.");

    const candidates = [];
    // Accept fenced blocks with any language label, or with no label.
    const fenced = [...source.matchAll(/\x60{3}[^\r\n\x60]*\r?\n([\s\S]*?)\x60{3}/g)];
    for (const match of fenced) candidates.push(match[1].trim());
    candidates.push(source);

    const parsedObjects = [];
    for (const candidate of candidates) {
      try {
        const value = JSON.parse(candidate);
        if (value && typeof value === "object" && !Array.isArray(value)) parsedObjects.push(value);
      } catch { /* Search for JSON embedded in prose or Markdown. */ }
      parsedObjects.push(...collectJsonObjects(candidate));
    }

    if (!parsedObjects.length) {
      throw new Error(
        "ChatGPT's response did not contain a complete JSON object. " +
        "The captured text may be plain text, truncated, or wrapped in unsupported formatting."
      );
    }

    // Prefer the object most like the expected answer schema over incidental JSON.
    const score = (value) =>
      (Object.prototype.hasOwnProperty.call(value, "status") ? 4 : 0) +
      (Object.prototype.hasOwnProperty.call(value, "answers") ? 2 : 0) +
      (Object.prototype.hasOwnProperty.call(value, "choices") ? 2 : 0) +
      (Object.prototype.hasOwnProperty.call(value, "missing_context") ? 1 : 0);
    parsedObjects.sort((a, b) => score(b) - score(a));
    return parsedObjects[0];
  }

  function isPlaceholderAnswer(value) {
    const normalized = String(value || "")
      .trim()
      .replace(/^[*_\x60]+|[*_\x60]+$/g, "")
      .trim()
      .replace(/[.!?]+$/, "")
      .trim()
      .toLowerCase();
    const knownPlaceholders = new Set([
      "exact text to enter",
      "answer goes here",
      "enter answer here",
      "your answer here",
      "insert answer here",
      "replace with answer",
      "actual answer goes here",
      "optional part label",
      "optional answer format",
      "placeholder answer",
      "sample answer",
      "tbd",
      "todo"
    ]);
    return knownPlaceholders.has(normalized) ||
      /^<\s*(?:answer|value|expression|result)\s*>$/i.test(normalized) ||
      /^\[(?:answer|value|expression|result)(?: placeholder)?\]$/i.test(normalized);
  }

  function parseResponse(raw, fields = [], choiceGroups = []) {
    const payload = parseJsonObject(raw);
    const status = String(payload.status || "").toLowerCase();
    if (!["solved", "needs_more_context", "unsupported"].includes(status)) {
      throw new Error("ChatGPT's JSON response has an unrecognized status.");
    }

    const fieldMap = new Map((Array.isArray(fields) ? fields : []).map((field, index) => [
      String(field.fieldId || `field_${Number.isInteger(field.index) ? field.index : index}`),
      Number.isInteger(field.index) ? field.index : index
    ]));
    const choiceMap = new Map((Array.isArray(choiceGroups) ? choiceGroups : []).map((group, index) => [
      `choice_group_${index}`,
      group
    ]));

    const answers = [];
    const seenFields = new Set();
    for (const item of (Array.isArray(payload.answers) ? payload.answers : []).slice(0, 32)) {
      const fieldId = String(item?.field_id || "");
      if (!fieldMap.has(fieldId)) throw new Error(`ChatGPT returned an unknown answer-field ID: ${fieldId || "(empty)"}.`);
      if (seenFields.has(fieldId)) throw new Error(`ChatGPT returned more than one answer for ${fieldId}.`);
      const answer = typeof item.answer === "string" ? item.answer.trim()
        : typeof item.answer === "number" ? String(item.answer) : "";
      if (!answer || answer.length > 2000) throw new Error(`The answer for ${fieldId} is empty or too long.`);
      if (isPlaceholderAnswer(answer)) {
        throw new Error(`ChatGPT returned placeholder text instead of a solved answer for ${fieldId}. No answer was filled. Generate a real mathematical result or request more context.`);
      }
      seenFields.add(fieldId);
      answers.push({
        fieldId,
        fieldIndex: fieldMap.get(fieldId),
        answer,
        part: String(item.part || "").slice(0, 40),
        format: String(item.format || "").slice(0, 40)
      });
    }

    const choices = [];
    const warnings = [];
    const seenGroups = new Set();
    const rawChoices = (Array.isArray(payload.choices) ? payload.choices : []).slice(0, 12);
    for (const item of rawChoices) {
      const groupId = String(item?.group_id || "");
      if (!choiceMap.has(groupId)) {
        if (choiceMap.size === 0) {
          warnings.push("Ignored ChatGPT's multiple-choice selection because Pearson did not detect any multiple-choice groups.");
          continue;
        }
        throw new Error(`ChatGPT returned an unknown answer-choice group: ${groupId || "(empty)"}.`);
      }
      if (seenGroups.has(groupId)) throw new Error(`ChatGPT returned multiple selections for ${groupId}.`);
      const choiceIndex = Number(item.choice_index);
      const options = choiceMap.get(groupId)?.choices || [];
      if (!Number.isInteger(choiceIndex) || choiceIndex < 0 || choiceIndex >= options.length) {
        throw new Error(`ChatGPT returned an invalid choice index for ${groupId}.`);
      }
      seenGroups.add(groupId);
      choices.push({
        groupId,
        groupIndex: Number(groupId.replace("choice_group_", "")),
        kind: String(choiceMap.get(groupId)?.kind || "radio"),
        groupLabel: String(choiceMap.get(groupId)?.label || "Answer choices").slice(0, 120),
        choiceIndex,
        label: String(options[choiceIndex]?.label || "").slice(0, 12),
        text: String(options[choiceIndex]?.text || "").slice(0, 800)
      });
    }

    const result = {
      ok: status === "solved" && (answers.length > 0 || choices.length > 0),
      status,
      summary: String(payload.summary || "").slice(0, 4000),
      missingContext: String(payload.missing_context || "").slice(0, 1600),
      answers,
      choices,
      warnings,
      raw: String(raw || "").slice(0, 30000)
    };
    if (status === "needs_more_context") result.message = result.missingContext || result.summary || "ChatGPT needs more information.";
    else if (status === "unsupported") result.message = result.summary || "ChatGPT could not solve this question.";
    else if (!result.ok) result.message = "ChatGPT returned no answers that can be matched to the visible Pearson fields.";
    return result;
  }

  const api = { parseJsonObject, parseResponse };
  root.PearsonAIResponseParser = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(globalThis);
