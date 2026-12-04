const scanButton = document.getElementById("scanButton");
const copyAllButton = document.getElementById("copyAllButton");
const fillButton = document.getElementById("fillButton");
const fillAllButton = document.getElementById("fillAllButton");
const statusNode = document.getElementById("status");
const questionSection = document.getElementById("questionSection");
const questionTextNode = document.getElementById("questionText");
const solutionSection = document.getElementById("solutionSection");
const typeBadge = document.getElementById("typeBadge");
const answerText = document.getElementById("answerText");
const stepsList = document.getElementById("stepsList");
const fillSection = document.getElementById("fillSection");
const choiceSection = document.getElementById("choiceSection");
const choiceTextNode = document.getElementById("choiceText");
const selectChoiceButton = document.getElementById("selectChoiceButton");
const fieldSelect = document.getElementById("fieldSelect");
const fillPreview = document.getElementById("fillPreview");
const diagnosticsSection = document.getElementById("diagnosticsSection");
const diagnosticsText = document.getElementById("diagnosticsText");
const exportReportButton = document.getElementById("exportReportButton");
const copyReportForChatGPTButton = document.getElementById("copyReportForChatGPTButton");
const includeQuestionContext = document.getElementById("includeQuestionContext");
const reportStatus = document.getElementById("reportStatus");

const PEARSON_ORIGINS = [
  "https://mylab.pearson.com/*",
  "https://tdx.acs.pearson.com/*"
];

let currentScan = null;
let currentSolution = null;
let latestDiagnostics = null;
const sessionEvents = [];

function recordEvent(action, outcome, details = {}) {
  sessionEvents.push({
    at: new Date().toISOString(),
    action,
    outcome,
    ...details
  });
  if (sessionEvents.length > 40) sessionEvents.shift();
}

function safeNumber(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function safeFrameHost(host) {
  if (host === "mylab.pearson.com" || host === "tdx.acs.pearson.com") return host;
  if (!host || /blank|opaque/i.test(host)) return "blank/opaque";
  return "other (host omitted)";
}

function classifyScanFailure(message) {
  const value = String(message || "").toLowerCase();
  if (value.includes("open mylab math")) return "wrong_active_tab";
  if (value.includes("permission") || value.includes("access was not granted")) return "permission_missing";
  if (value.includes("embedded-frame registration failed")) return "embedded_frame_registration_failed";
  if (value.includes("refresh the mylab page") || value.includes("reopen the question")) return "embedded_frame_refresh_required";
  if (value.includes("visible text looks like navigation")) return "question_prompt_not_detected";
  return "unspecified_scan_failure";
}

function sanitizeDiagnostics(diagnostics) {
  if (!diagnostics) return null;
  const permissions = diagnostics.permissions || {};
  const registration = diagnostics.embeddedFrameRegistration || {};
  return {
    scannerVersion: String(diagnostics.version || "unknown"),
    activeTabHost: safeFrameHost(diagnostics.tabHost),
    frameCount: safeNumber(diagnostics.frameCount),
    respondingFrameCount: safeNumber(diagnostics.respondingFrameCount),
    blankOrOpaqueFrameCount: safeNumber(diagnostics.blankFrameCount),
    permissions: {
      mylab: Boolean(permissions.mylab),
      tdx: Boolean(permissions.tdx)
    },
    embeddedFrameScanner: {
      registered: Boolean(registration.ok),
      newlyRegistered: Boolean(registration.newlyRegistered)
    },
    frames: (diagnostics.frames || []).slice(0, 40).map((frame) => {
      const candidatePreviews = Array.isArray(frame.candidatePreviews) ? frame.candidatePreviews : [];
      const nestedFrames = Array.isArray(frame.nestedFrames) ? frame.nestedFrames : [];
      return {
        frameId: safeNumber(frame.frameId),
        parentFrameId: Number.isFinite(Number(frame.parentFrameId)) ? Number(frame.parentFrameId) : -1,
        host: safeFrameHost(frame.host),
        eligible: Boolean(frame.eligible),
        injected: Boolean(frame.injected),
        responded: Boolean(frame.responded),
        injectionFailed: Boolean(frame.injectionError),
        skippedAsBlankOrOpaque: Boolean(frame.skipReason && /blank|opaque/i.test(frame.skipReason)),
        scanErrorPresent: Boolean(frame.scanError),
        bodyTextLength: safeNumber(frame.bodyTextLength),
        questionCandidateCount: safeNumber(frame.questionCandidateCount),
        detectedQuestionLength: safeNumber(frame.questionTextLength),
        selectedQuestionTag: String(frame.selectedQuestionTag || "none").slice(0, 40),
        questionSource: String(frame.questionSource || "unknown").slice(0, 60),
        answerFieldCount: safeNumber(frame.answerFieldCount),
        equationEditorFieldCount: safeNumber(frame.equationEditorFieldCount),
        multipleChoiceGroupCount: safeNumber(frame.multipleChoiceGroupCount),
        openShadowRootCount: safeNumber(frame.shadowRootCount),
        mathNodeCount: safeNumber(frame.mathNodeCount),
        canvasCount: safeNumber(frame.canvasCount),
        imageCount: safeNumber(frame.imageCount),
        nestedIframeCount: safeNumber(frame.nestedIframeCount),
        candidateScores: candidatePreviews.slice(0, 5).map((candidate) => ({
          score: safeNumber(candidate.score),
          tag: String(candidate.tag || "unknown").slice(0, 40),
          hasAnswerField: Boolean(candidate.hasAnswerField)
        })),
        nestedFrameHosts: nestedFrames.slice(0, 8).map((nested) => safeFrameHost(nested.srcHost)),
        visibleMediaCount: Array.isArray(frame.visibleMedia) ? frame.visibleMedia.length : 0
      };
    })
  };
}

function buildDebugReport() {
  const includeContext = Boolean(includeQuestionContext.checked);
  const report = {
    reportFormat: "pearson-math-assistant-debug-report",
    reportSchemaVersion: 1,
    createdAt: new Date().toISOString(),
    extension: { name: "Pearson Math Assistant", version: "0.1.24" },
    privacy: {
      generatedLocally: true,
      uploadedAutomatically: false,
      questionAndSolutionTextIncluded: includeContext,
      excludedByDefault: [
        "full page HTML and screenshots",
        "full page and frame URLs or query parameters",
        "separately collected student names, account identifiers, course names, grades, and assignment scores",
        "cookies, passwords, authentication tokens, and browser storage",
        "raw page-text previews, answer-choice previews, and image descriptions",
        "question and solution text unless the optional inclusion box is checked"
      ],
      optionalTextWarning: includeContext
        ? "Included question/choice/solution text can itself contain personal, course, or assignment information; review it before sharing."
        : null
    },
    scan: {
      attempted: sessionEvents.some((event) => event.action === "scan"),
      succeeded: Boolean(currentScan),
      selectedFrameHost: currentScan ? safeFrameHost(currentScan.frameHost) : null,
      detectedQuestionLength: currentScan?.questionText ? currentScan.questionText.length : 0,
      solutionType: currentSolution?.type || null,
      solutionSucceeded: Boolean(currentSolution?.ok),
      failureCode: ([...sessionEvents].reverse().find((event) => event.action === "scan") || {}).failureCode || null,
      detectedFieldCount: Array.isArray(currentScan?.fields) ? currentScan.fields.length : 0,
      multipleChoiceGroupCount: Array.isArray(currentScan?.multipleChoiceGroups) ? currentScan.multipleChoiceGroups.length : 0
    },
    diagnostics: sanitizeDiagnostics(latestDiagnostics),
    recentActions: sessionEvents.slice(-40)
  };

  if (includeContext) {
    report.includedQuestionContext = {
      questionText: String(currentScan?.questionText || questionTextNode.textContent || ""),
      multipleChoiceGroups: (currentScan?.multipleChoiceGroups || []).map((group) => ({
        label: String(group.label || ""),
        choices: (group.choices || []).map((choice) => ({
          index: safeNumber(choice.index),
          label: String(choice.label || ""),
          text: String(choice.text || ""),
          checked: Boolean(choice.checked)
        }))
      })),
      answerFields: (currentScan?.fields || []).map((field) => ({
        index: safeNumber(field.index),
        tag: String(field.tag || ""),
        type: String(field.type || ""),
        kind: String(field.kind || ""),
        answerKey: String(field.answerKey || ""),
        activePartNumber: Number.isInteger(field.activePartNumber) ? field.activePartNumber : null,
        activeSubpartText: String(field.activeSubpartText || ""),
        partSource: String(field.partSource || "")
      })),
      solution: currentSolution ? {
        type: String(currentSolution.type || ""),
        succeeded: Boolean(currentSolution.ok),
        answer: String(currentSolution.answer || ""),
        steps: Array.isArray(currentSolution.steps) ? currentSolution.steps.map(String) : [],
        fieldAnswers: currentSolution.fieldAnswers || null,
        selectedChoiceIndex: Number.isFinite(Number(currentSolution.choiceIndex)) ? Number(currentSolution.choiceIndex) : null,
        selectedChoiceLabel: String(currentSolution.choiceLabel || ""),
        selectedChoiceText: String(currentSolution.choiceText || "")
      } : null
    };
  }
  return report;
}

function makeReportFilename(date = new Date()) {
  const stamp = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0"), "-", String(date.getHours()).padStart(2, "0"), String(date.getMinutes()).padStart(2, "0"), String(date.getSeconds()).padStart(2, "0")].join("");
  return `pearson-math-debug-${stamp}.json`;
}

function setStatus(message, isError = false) {
  statusNode.textContent = message;
  statusNode.classList.toggle("error", isError);
}

function resetPanels() {
  questionSection.classList.add("hidden");
  solutionSection.classList.add("hidden");
  fillSection.classList.add("hidden");
  choiceSection.classList.add("hidden");
  questionTextNode.textContent = "";
  typeBadge.textContent = "";
  answerText.textContent = "";
  stepsList.replaceChildren();
  choiceTextNode.textContent = "";
  includeQuestionContext.checked = false;
  currentScan = null;
  currentSolution = null;
  fieldSelect.replaceChildren();
  fillPreview.textContent = "";
  fillButton.disabled = true;
  fillAllButton.disabled = true;
  fillAllButton.textContent = "Fill all matching fields";
  diagnosticsSection.classList.add("hidden");
  diagnosticsText.textContent = "";
  latestDiagnostics = null;
  copyAllButton.disabled = true;
  exportReportButton.disabled = true;
  copyReportForChatGPTButton.disabled = true;
  reportStatus.textContent = "Scan once to create a report.";
}

function renderDiagnostics(diagnostics) {
  if (!diagnostics) return;
  latestDiagnostics = diagnostics;
  exportReportButton.disabled = false;
  copyReportForChatGPTButton.disabled = false;
  reportStatus.textContent = "Ready. Review the optional text setting, then copy or download the report.";
  const lines = [
    `Active tab host: ${diagnostics.tabHost || "unknown"}`,
    `Frames found: ${diagnostics.frameCount ?? 0}`,
    `Frames responding to the extension: ${diagnostics.respondingFrameCount ?? 0}`,
    `Permissions: MyLab ${diagnostics.permissions?.mylab ? "granted" : "not granted"}, TDX ${diagnostics.permissions?.tdx ? "granted" : "not granted"}`,
    `Blank / opaque frames: ${diagnostics.blankFrameCount ?? 0}`,
    `Embedded-frame scanner: ${diagnostics.embeddedFrameRegistration?.ok ? "registered" : "not registered"}${diagnostics.embeddedFrameRegistration?.detail ? ` (${diagnostics.embeddedFrameRegistration.detail})` : ""}`
  ];
  for (const frame of (diagnostics.frames || [])) {
    const state = frame.responded ? "script responded" : "no script response";
    lines.push(`\nFrame ${frame.frameId} (${frame.host}): ${state}`);
    if (frame.parentFrameId !== undefined) lines.push(`  Parent frame: ${frame.parentFrameId}`);
    if (frame.eligible) lines.push(`  Injection: ${frame.injected ? "succeeded" : "failed"}`);
    if (frame.injectionError) lines.push(`  Injection detail: ${frame.injectionError}`);
    if (frame.skipReason) lines.push(`  Skipped: ${frame.skipReason}`);
    if (frame.responded) {
      lines.push(`  Text length: ${frame.bodyTextLength ?? 0}`);
      lines.push(`  Page text preview: ${frame.bodyPreview || "(empty)"}`);
      lines.push(`  Question candidates: ${frame.questionCandidateCount ?? 0}`);
      lines.push(`  Detected question length: ${frame.questionTextLength ?? 0}`);
      lines.push(`  Selected question tag / score: ${frame.selectedQuestionTag || "none"} / ${frame.questionScore ?? 0}`);
      if (frame.selectedQuestionSelector) lines.push(`  Question selector: ${frame.selectedQuestionSelector}`);
      if (frame.questionSource) lines.push(`  Question source: ${frame.questionSource}`);
      lines.push(`  Possible answer fields: ${frame.answerFieldCount ?? 0}`);
      lines.push(`  Equation-editor fields: ${frame.equationEditorFieldCount ?? 0}`);
      if (frame.answerFieldPreviews?.length) lines.push(`  Field samples: ${frame.answerFieldPreviews.join(", ")}`);
      lines.push(`  Multiple-choice groups: ${frame.multipleChoiceGroupCount ?? 0}`);
      if (frame.multipleChoicePreviews?.length) {
        for (const group of frame.multipleChoicePreviews) lines.push(`  Choices: ${group}`);
      }
      lines.push(`  Open shadow roots: ${frame.shadowRootCount ?? 0}`);
      lines.push(`  Math nodes / canvases / images: ${frame.mathNodeCount ?? 0} / ${frame.canvasCount ?? 0} / ${frame.imageCount ?? 0}`);
      if (frame.visibleMedia?.length) {
        for (const media of frame.visibleMedia) lines.push(`  ${media.kind}: ${media.alt} (${media.width}×${media.height})`);
      }
      if (frame.candidatePreviews?.length) {
        lines.push("  Best candidate previews:");
        for (const candidate of frame.candidatePreviews.slice(0, 5)) {
          lines.push(`    [${candidate.score}${candidate.hasAnswerField ? ", has answer field" : ""}] <${candidate.tag}> ${candidate.preview}`);
        }
      }
      if (frame.nestedFrames?.length) {
        lines.push("  Nested iframe samples:");
        for (const nested of frame.nestedFrames.slice(0, 5)) {
          lines.push(`    ${nested.srcHost} — ${nested.title} (${nested.width}×${nested.height})`);
        }
      }
    } else if (!frame.skipReason) {
      lines.push("  No content-script response. Check Firefox extension errors and frame permissions.");
    }
  }
  diagnosticsText.textContent = lines.join("\n");
  diagnosticsSection.classList.remove("hidden");
  copyAllButton.disabled = false;
}


function buildCopyAllText() {
  const diagnostics = diagnosticsText.textContent.trim() || "No scanner diagnostics available.";
  const question = questionTextNode.textContent.trim() || "No question detected.";
  const solutionLines = [];
  if (typeBadge.textContent.trim()) solutionLines.push(`Type: ${typeBadge.textContent.trim()}`);
  if (answerText.textContent.trim()) solutionLines.push(`Answer: ${answerText.textContent.trim()}`);
  const steps = [...stepsList.querySelectorAll("li")].map((item, index) => `${index + 1}. ${item.textContent.trim()}`);
  if (steps.length) solutionLines.push("Steps:", ...steps);
  if (!choiceSection.classList.contains("hidden") && choiceTextNode.textContent.trim()) {
    solutionLines.push("Multiple-choice answer:", choiceTextNode.textContent.trim());
  }
  if (!fillSection.classList.contains("hidden") && fillPreview.textContent.trim()) {
    solutionLines.push("Fill answer field:", fillPreview.textContent.trim());
  }
  return [
    "SCANNER DIAGNOSTICS",
    diagnostics,
    "",
    "DETECTED QUESTION",
    question,
    "",
    "SOLUTION",
    solutionLines.join("\n") || "No solution available."
  ].join("\n");
}

async function copyTextToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return;
  } catch (clipboardError) {
    // Fallback for Firefox builds where Clipboard API access is unavailable
    // from the extension popup despite a clipboardWrite permission.
    const temporary = document.createElement("textarea");
    temporary.value = text;
    temporary.setAttribute("readonly", "");
    temporary.style.position = "fixed";
    temporary.style.left = "-9999px";
    document.body.appendChild(temporary);
    temporary.select();
    const copied = document.execCommand("copy");
    temporary.remove();
    if (!copied) throw clipboardError;
  }
}

function effectiveAnswerKey(field) {
  if (!field || !currentSolution?.fieldAnswers) return "";
  if (field.answerKey && Object.hasOwn(currentSolution.fieldAnswers, field.answerKey)) {
    return field.answerKey;
  }
  // Function-evaluation questions label the visible editor as Part 1, Part 2,
  // etc. The solver labels the results (a), (b), ...; map those schemes here.
  if (currentSolution.functionParts?.length && Number.isInteger(field.activePartNumber)) {
    const partKey = "abcdefghijklmnopqrstuvwxyz"[field.activePartNumber - 1] || "";
    if (partKey && Object.hasOwn(currentSolution.fieldAnswers, partKey)) return partKey;
  }
  return "";
}

function formatAnswerForField(answer, field) {
  const text = String(answer);
  if (field?.kind !== "equation-editor") return text;

  // Pearson equation editors commonly accept typed exponent notation (x^2),
  // but may not parse Unicode superscript glyphs (x²) when text is inserted.
  // Keep the solver's readable display unchanged; normalize only the text sent
  // to the MyLab equation-editor input.
  const superscriptDigits = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9" };
  return text
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (digit) => `^${superscriptDigits[digit]}`)
    // Pearson's equation editor expects command tokens for interval notation,
    // not the Unicode display glyphs used by the solver. These are the same
    // sequences a student types manually into the editor.
    .replace(/∞/g, "\\inf")
    .replace(/∪/g, "\\cup")
    .replace(/\s+/g, "");
}

function answerForField(field) {
  if (!field || !currentSolution?.ok) return "";
  const answerKey = effectiveAnswerKey(field);
  if (answerKey && currentSolution.fieldAnswers && Object.hasOwn(currentSolution.fieldAnswers, answerKey)) {
    return formatAnswerForField(currentSolution.fieldAnswers[answerKey], field);
  }
  // A multi-part solution must never be pasted wholesale into an arbitrary field.
  if (currentSolution.fieldAnswers) return "";
  return formatAnswerForField(currentSolution.answer || "", field);
}

function getMatchingFillRequests() {
  return (currentScan?.fields || [])
    .map((field) => ({ fieldIndex: field.index, answer: answerForField(field), answerKey: effectiveAnswerKey(field), label: field.label, activePartNumber: field.activePartNumber }))
    .filter((item) => item.answer);
}

function updateFillPreview() {
  const field = currentScan?.fields?.[Number(fieldSelect.value)];
  const answer = answerForField(field);
  const effectiveKey = effectiveAnswerKey(field);
  const keyLabel = effectiveKey && /^[a-z]$/.test(effectiveKey) ? `(${effectiveKey}) ` : "";
  fillPreview.textContent = answer
    ? `Will enter ${keyLabel}${answer}`
    : "This field could not be matched safely to one part of the solution, so automatic filling is disabled for it.";
  fillButton.disabled = !answer;

  const matched = getMatchingFillRequests();
  fillAllButton.disabled = matched.length === 0;
  fillAllButton.textContent = matched.length
    ? `Fill all ${matched.length} matching field${matched.length === 1 ? "" : "s"}`
    : "Fill all matching fields";
  if (currentSolution?.functionParts?.length && currentScan?.fields?.length) {
    const currentPart = currentScan.fields.find((item) => effectiveAnswerKey(item));
    if (currentPart) {
      const key = effectiveAnswerKey(currentPart);
      const visibleCount = matched.length;
      fillPreview.textContent = `Detected MyLab Part ${currentPart.activePartNumber || "?"} → subpart (${key}). Will enter: ${answerForField(currentPart)}. ${visibleCount} matching field${visibleCount === 1 ? "" : "s"} currently visible.`;
    } else if (!matched.length) {
      fillPreview.textContent = "The active MyLab subpart could not be identified. No answer will be entered until its part label is detected.";
    }
  }
}

function renderSolution(solution) {
  currentSolution = solution;
  solutionSection.classList.remove("hidden");
  typeBadge.textContent = solution.type || "Unsupported";
  if (!solution.ok) {
    answerText.textContent = solution.error || "Unable to solve this question.";
    stepsList.replaceChildren();
    fillSection.classList.add("hidden");
    return;
  }
  answerText.textContent = solution.answer;
  stepsList.replaceChildren();
  for (const step of (solution.steps || [])) {
    const li = document.createElement("li");
    li.textContent = step;
    stepsList.appendChild(li);
  }
  fillSection.classList.toggle("hidden", !(currentScan?.fields?.length));
  const hasChoiceTarget = Number.isInteger(solution.choiceIndex) && solution.choiceIndex >= 0;
  choiceSection.classList.toggle("hidden", !hasChoiceTarget);
  if (hasChoiceTarget) {
    choiceTextNode.textContent = `${solution.choiceLabel || "Choice"}. ${solution.choiceText || ""}`;
  }
}

copyReportForChatGPTButton.addEventListener("click", async () => {
  copyReportForChatGPTButton.disabled = true;
  try {
    const report = buildDebugReport();
    const json = JSON.stringify(report, null, 2);
    await copyTextToClipboard(json);
    recordEvent("debug_report_handoff", "copied_to_clipboard", {
      includedQuestionContext: Boolean(includeQuestionContext.checked),
      reportBytes: new Blob([json]).size
    });

    let openedChatGPT = false;
    try {
      await browser.tabs.create({ url: "https://chatgpt.com/" });
      openedChatGPT = true;
    } catch {
      // The report is already copied; the user can open ChatGPT manually.
    }

    reportStatus.textContent = openedChatGPT
      ? "Copied. ChatGPT opened in a new tab; paste the report into this conversation."
      : "Copied. Open ChatGPT and paste the report into this conversation.";
    setStatus("Sanitized report copied. You must paste and send it; nothing was uploaded automatically.");
  } catch (error) {
    reportStatus.textContent = "Couldn't copy the report. Use the download button instead.";
    setStatus(`Couldn't copy the debug report: ${String(error?.message || error).slice(0, 140)}`, true);
  } finally {
    copyReportForChatGPTButton.disabled = false;
  }
});

exportReportButton.addEventListener("click", () => {
  exportReportButton.disabled = true;
  try {
    const report = buildDebugReport();
    const json = JSON.stringify(report, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = makeReportFilename();
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 30000);
    recordEvent("debug_report_export", "download_requested", {
      includedQuestionContext: Boolean(includeQuestionContext.checked),
      reportBytes: new Blob([json]).size
    });
    reportStatus.textContent = `Download started: ${anchor.download}`;
    setStatus("Created a local debug report. Nothing was uploaded.");
  } catch (error) {
    reportStatus.textContent = "The report could not be created. Try copying the diagnostics instead.";
    setStatus("Couldn't export the debug report.", true);
  } finally {
    exportReportButton.disabled = false;
  }
});

copyAllButton.addEventListener("click", async () => {
  const text = buildCopyAllText();
  copyAllButton.disabled = true;
  try {
    await copyTextToClipboard(text);
    setStatus("Copied scanner diagnostics, detected question, and solution.");
  } catch (error) {
    setStatus(`Couldn't copy the results: ${String(error?.message || error).slice(0, 140)}`, true);
  } finally {
    copyAllButton.disabled = false;
  }
});

scanButton.addEventListener("click", async () => {
  resetPanels();
  recordEvent("scan", "started");
  exportReportButton.disabled = false;
  copyReportForChatGPTButton.disabled = false;
  reportStatus.textContent = "A scan attempt is in progress; a report will be available when it finishes.";
  scanButton.disabled = true;
  setStatus("Reading the active MyLab page…");
  try {
    // Call permissions.request immediately from this click handler. It resolves
    // silently when already granted and prompts only when Pearson access is missing.
    setStatus("Checking access to the Pearson pages used by MyLab…");
    const granted = await browser.permissions.request({ origins: PEARSON_ORIGINS });
    if (!granted) {
      recordEvent("scan", "permission_denied", { failureCode: "permission_missing" });
      setStatus("Pearson access was not granted. Approve the Firefox prompt, then scan again.", true);
      reportStatus.textContent = "A report with the permission result is available.";
      return;
    }
    const result = await browser.runtime.sendMessage({ fromPopup: true, type: "PMA_SCAN_ACTIVE_TAB" });
    if (!result?.ok) {
      renderDiagnostics(result?.diagnostics);
      recordEvent("scan", "failed", {
        failureCode: classifyScanFailure(result?.error),
        frameCount: safeNumber(result?.diagnostics?.frameCount),
        respondingFrameCount: safeNumber(result?.diagnostics?.respondingFrameCount)
      });
      setStatus(result?.error || "Could not read this page.", true);
      return;
    }
    renderDiagnostics(result.diagnostics);
    recordEvent("scan", "succeeded", {
      frameCount: safeNumber(result.diagnostics?.frameCount),
      respondingFrameCount: safeNumber(result.diagnostics?.respondingFrameCount),
      questionLength: String(result.questionText || "").length,
      answerFieldCount: Array.isArray(result.fields) ? result.fields.length : 0,
      multipleChoiceGroupCount: Array.isArray(result.multipleChoiceGroups) ? result.multipleChoiceGroups.length : 0
    });
    currentScan = result;
    questionTextNode.textContent = result.questionText || "No readable question text was found.";
    questionSection.classList.remove("hidden");

    const activeField = result.fields?.length === 1 ? result.fields[0] : null;
    const solverInput = [
      result.questionText || "",
      ...(result.fields || []).map((field) => String(field.activeSubpartText || "")).filter(Boolean)
    ].filter(Boolean).join("\n");
    const solution = PearsonMathSolver.solveText(
      solverInput,
      result.multipleChoiceGroups || [],
      {
        activePartNumber: Number.isInteger(activeField?.activePartNumber) ? activeField.activePartNumber : null,
        activeSubpartText: String(activeField?.activeSubpartText || "")
      }
    );
    renderSolution(solution);

    if (result.fields?.length) {
      result.fields.forEach((field) => {
        const option = document.createElement("option");
        option.value = String(field.index);
        const mappedKey = effectiveAnswerKey(field);
        const partLabel = mappedKey ? ` · Part ${field.activePartNumber || "?"} (${mappedKey})` : "";
        option.textContent = `${field.label}${partLabel} (${field.type || field.tag})`;
        fieldSelect.appendChild(option);
      });
      fillSection.classList.toggle("hidden", !solution.ok || Number.isInteger(solution.choiceIndex));
      updateFillPreview();
    } else {
      fillSection.classList.add("hidden");
    }
    const groupCount = (result.multipleChoiceGroups || []).reduce((count, group) => count + (group.choices?.length || 0), 0);
    const matchedFields = getMatchingFillRequests();
    const activePart = matchedFields.find((field) => field.answerKey)?.answerKey;
    setStatus(groupCount
      ? `Found the active prompt and ${groupCount} multiple-choice option(s).`
      : matchedFields.length
        ? activePart
          ? `Found ${matchedFields.length} matching answer field(s) for active subpart (${activePart}).`
          : `Found ${matchedFields.length} matching answer field(s).`
        : result.fields?.length
          ? `Found ${result.fields.length} answer field(s), but could not match them safely to the solution.`
          : "Found a question prompt, but no supported answer field or multiple-choice group.");
  } catch (error) {
    recordEvent("scan", "error", { failureCode: "scan_runtime_error", errorName: String(error?.name || "Error").slice(0, 40) });
    reportStatus.textContent = "A report with the scan attempt and error category is available.";
    setStatus(`The extension couldn't scan this page: ${String(error?.message || error).slice(0, 160)}`, true);
  } finally {
    scanButton.disabled = false;
  }
});

selectChoiceButton.addEventListener("click", async () => {
  if (!currentScan || !Number.isInteger(currentSolution?.choiceIndex)) return;
  selectChoiceButton.disabled = true;
  setStatus("Selecting the matching MyLab option…");
  try {
    const result = await browser.runtime.sendMessage({
      fromPopup: true,
      type: "PMA_SELECT_CHOICE_ACTIVE_TAB",
      frameId: currentScan.frameId,
      groupIndex: currentSolution.choiceGroupIndex || 0,
      choiceIndex: currentSolution.choiceIndex
    });
    if (result?.ok) {
      recordEvent("select_multiple_choice", "succeeded");
      setStatus(result.message || "The option was selected.");
    } else {
      recordEvent("select_multiple_choice", "failed");
      setStatus(result?.error || "The answer choice could not be selected.", true);
    }
  } catch (error) {
    recordEvent("select_multiple_choice", "error", { errorName: String(error?.name || "Error").slice(0, 40) });
    setStatus(`Couldn't select the answer choice: ${String(error?.message || error).slice(0, 140)}`, true);
  } finally {
    selectChoiceButton.disabled = false;
  }
});

fieldSelect.addEventListener("change", updateFillPreview);

fillAllButton.addEventListener("click", async () => {
  if (!currentScan || !currentSolution?.ok) return;
  const fills = getMatchingFillRequests().map(({ fieldIndex, answer }) => ({ fieldIndex, answer }));
  if (!fills.length) {
    setStatus("No visible answer fields could be matched to solution parts.", true);
    return;
  }
  fillAllButton.disabled = true;
  setStatus(`Entering ${fills.length} matching answer field${fills.length === 1 ? "" : "s"}…`);
  try {
    const result = await browser.runtime.sendMessage({
      fromPopup: true,
      type: "PMA_FILL_FIELDS_ACTIVE_TAB",
      frameId: currentScan.frameId,
      fills
    });
    if (result?.ok) {
      recordEvent("fill_all_matching_fields", "succeeded", { requestedFieldCount: fills.length, filledFieldCount: safeNumber(result.filledCount) });
      setStatus(result.message || `Filled ${result.filledCount || 0} answer field(s).`);
    } else if (result?.filledCount > 0) {
      recordEvent("fill_all_matching_fields", "partially_succeeded", { requestedFieldCount: fills.length, filledFieldCount: safeNumber(result.filledCount) });
      setStatus(`Filled ${result.filledCount} of ${fills.length} fields. Review the results and check the diagnostics.`, true);
    } else {
      recordEvent("fill_all_matching_fields", "failed", { requestedFieldCount: fills.length, filledFieldCount: 0 });
      setStatus(result?.error || "The matching answer fields could not be filled.", true);
    }
  } catch (error) {
    recordEvent("fill_all_matching_fields", "error", { requestedFieldCount: fills.length, errorName: String(error?.name || "Error").slice(0, 40) });
    setStatus(`Couldn't fill the matching fields: ${String(error?.message || error).slice(0, 140)}`, true);
  } finally {
    fillAllButton.disabled = getMatchingFillRequests().length === 0;
  }
});

fillButton.addEventListener("click", async () => {
  if (!currentScan || !currentSolution?.ok) return;
  const field = currentScan.fields?.[Number(fieldSelect.value)];
  const fieldAnswer = answerForField(field);
  if (!fieldAnswer) {
    setStatus("This field cannot be safely matched to a specific part of the solution.", true);
    return;
  }
  fillButton.disabled = true;
  setStatus("Entering the answer in the selected MyLab field…");
  try {
    const result = await browser.runtime.sendMessage({
      fromPopup: true,
      type: "PMA_FILL_ACTIVE_TAB",
      frameId: currentScan.frameId,
      fieldIndex: Number(fieldSelect.value),
      answer: fieldAnswer
    });
    if (result?.ok) {
      recordEvent("fill_selected_field", "succeeded", { fieldIndex: safeNumber(field.index) });
      setStatus(result.message || "Answer filled.");
    } else {
      recordEvent("fill_selected_field", "failed", { fieldIndex: safeNumber(field.index) });
      setStatus(result?.error || "The answer field could not be filled.", true);
    }
  } catch (error) {
    recordEvent("fill_selected_field", "error", { fieldIndex: safeNumber(field.index), errorName: String(error?.name || "Error").slice(0, 40) });
    setStatus("Couldn't fill the field. Scan the question again.", true);
  } finally {
    fillButton.disabled = false;
  }
});
