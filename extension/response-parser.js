/* Validate ChatGPT output before any answer is mapped to a Pearson field. */
(function (root) {
  "use strict";

  function parseJsonObject(raw) {
    const source = String(raw || "").trim();
    if (!source) throw new Error("ChatGPT returned an empty response.");

    const candidates = [];
    const fenced = [...source.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
    for (const match of fenced) candidates.push(match[1].trim());
    candidates.push(source);

    for (const candidate of candidates) {
      try {
        const value = JSON.parse(candidate);
        if (value && typeof value === "object" && !Array.isArray(value)) return value;
      } catch { /* Try extracting a JSON object from surrounding prose. */ }
    }

    for (const candidate of candidates) {
      const start = candidate.indexOf("{");
      if (start < 0) continue;
      let depth = 0;
      let inString = false;
      let escaped = false;
      for (let i = start; i < candidate.length; i += 1) {
        const character = candidate[i];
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
            try {
              const value = JSON.parse(candidate.slice(start, i + 1));
              if (value && typeof value === "object" && !Array.isArray(value)) return value;
            } catch { /* Keep looking for a valid object. */ }
            break;
          }
        }
      }
    }
    throw new Error("ChatGPT's response did not contain valid JSON. Copy the response and inspect it before trying again.");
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
    const seenGroups = new Set();
    for (const item of (Array.isArray(payload.choices) ? payload.choices : []).slice(0, 12)) {
      const groupId = String(item?.group_id || "");
      if (!choiceMap.has(groupId)) throw new Error(`ChatGPT returned an unknown answer-choice group: ${groupId || "(empty)"}.`);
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
