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
const askChatGPTButton = document.getElementById("askChatGPTButton");
const copyAiPromptButton = document.getElementById("copyAiPromptButton");
const parseManualAiResponseButton = document.getElementById("parseManualAiResponseButton");
const manualAiResponse = document.getElementById("manualAiResponse");
const aiSection = document.getElementById("aiSection");
const aiStatus = document.getElementById("aiStatus");
const aiAnswerSection = document.getElementById("aiAnswerSection");
const aiSummary = document.getElementById("aiSummary");
const aiAnswers = document.getElementById("aiAnswers");
const fillAiAnswersButton = document.getElementById("fillAiAnswersButton");
const openWorkspaceButton = document.getElementById("openWorkspaceButton");
const clearWorkspaceButton = document.getElementById("clearWorkspaceButton");
const includeQuestionContext = document.getElementById("includeQuestionContext");
const reportStatus = document.getElementById("reportStatus");

const PEARSON_ORIGINS = [
  "https://mylab.pearson.com/*",
  "https://tdx.acs.pearson.com/*"
];
const CHATGPT_ORIGINS = ["https://chatgpt.com/*"];
const WORKSPACE_STATE_KEY = "pmaWorkspaceState";
const AI_JOB_STORAGE_KEY = "pmaAiJob";

let currentScan = null;
let currentSolution = null;
let currentAiResponse = null;
let currentAiPrompt = "";
let currentAiJobId = "";
let handledAiJobId = "";
let latestDiagnostics = null;
let latestAiJobStatus = null;
let latestAiJobStage = null;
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
        nativeDropdownCount: safeNumber(frame.nativeDropdownCount),
        customDropdownCount: safeNumber(frame.customDropdownCount),
        fillinDropdownTriggerCount: safeNumber(frame.fillinDropdownTriggerCount),
        fillinMenuOptionCount: safeNumber(frame.fillinMenuOptionCount),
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
    extension: { name: "Pearson Math Assistant", version: "0.2.6" },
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
    aiHandoff: {
      bridgeProtocolVersion: 3,
      parserVersion: 2,
      jobStatus: latestAiJobStatus,
      jobStage: latestAiJobStage,
      waitingMessageVisible: /waiting/i.test(String(aiStatus.textContent || ""))
    },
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

async function saveWorkspaceState() {
  try {
    await browser.storage.session.set({
      [WORKSPACE_STATE_KEY]: {
        version: 1,
        updatedAt: Date.now(),
        currentScan,
        currentSolution,
        currentAiResponse,
        currentAiPrompt,
        currentAiJobId,
        latestDiagnostics,
        manualAiResponse: manualAiResponse.value,
        selectedFieldIndex: fieldSelect.value,
        mainStatus: statusNode.textContent,
        aiStatus: aiStatus.textContent
      }
    });
  } catch (error) {
    console.warn("Pearson Math Assistant could not save workspace state:", error);
  }
}

function populateFieldOptions(scan) {
  fieldSelect.replaceChildren();
  for (const field of (scan?.fields || [])) {
    const option = document.createElement("option");
    option.value = String(field.index);
    const mappedKey = effectiveAnswerKey(field);
    const partLabel = mappedKey ? ` · Part ${field.activePartNumber || "?"} (${mappedKey})` : "";
    option.textContent = `${field.label}${partLabel} (${field.type || field.tag})`;
    fieldSelect.appendChild(option);
  }
  if (scan?.fields?.length && currentSolution?.ok) {
    fillSection.classList.toggle("hidden", Number.isInteger(currentSolution.choiceIndex));
    updateFillPreview();
  } else {
    fillSection.classList.add("hidden");
  }
}

function applyAiJobState(job) {
  if (!job) return;
  latestAiJobStatus = String(job.status || "");
  latestAiJobStage = String(job.stage || "");
  if (!currentScan) return;
  if (Number(job.pearsonTabId) !== Number(currentScan.tabId) ||
      Number(job.frameId) !== Number(currentScan.frameId)) return;

  currentAiJobId = String(job.jobId || currentAiJobId);
  if (job.detail) aiStatus.textContent = String(job.detail);
  if (job.status === "running") {
    setStatus(job.detail || "ChatGPT is working. You can close and reopen the sidebar without losing this job.");
  } else if (job.status === "failed") {
    aiStatus.textContent = job.detail || "ChatGPT communication failed. Use the manual prompt/response fallback.";
    setStatus(aiStatus.textContent, true);
  } else if (job.status === "complete" && job.responseText) {
    aiStatus.textContent = "ChatGPT response received. Validating its answer-to-field mapping…";
    if (currentAiJobId && handledAiJobId !== currentAiJobId) {
      handledAiJobId = currentAiJobId;
      parseAndShowAiResponse(job.responseText, currentAiJobId);
    }
  }
  void saveWorkspaceState();
}

async function restoreWorkspaceState() {
  try {
    const saved = await browser.storage.session.get([WORKSPACE_STATE_KEY, AI_JOB_STORAGE_KEY]);
    const state = saved[WORKSPACE_STATE_KEY];
    if (state?.currentScan) {
      currentScan = state.currentScan;
      currentSolution = state.currentSolution || null;
      currentAiResponse = state.currentAiResponse || null;
      currentAiPrompt = String(state.currentAiPrompt || "");
      currentAiJobId = String(state.currentAiJobId || "");
      handledAiJobId = currentAiResponse ? currentAiJobId : "";
      latestDiagnostics = state.latestDiagnostics || currentScan.diagnostics || null;
      manualAiResponse.value = String(state.manualAiResponse || "");

      questionTextNode.textContent = currentScan.questionText || "No readable question text was found.";
      questionSection.classList.remove("hidden");
      aiSection.classList.remove("hidden");
      askChatGPTButton.disabled = !(currentScan.questionText || currentScan.questionHtml);
      if (latestDiagnostics) renderDiagnostics(latestDiagnostics);
      if (currentSolution) renderSolution(currentSolution);
      populateFieldOptions(currentScan);
      if (state.selectedFieldIndex && currentScan.fields?.some((field) => String(field.index) === String(state.selectedFieldIndex))) {
        fieldSelect.value = String(state.selectedFieldIndex);
        updateFillPreview();
      }
      if (currentAiResponse) renderAiResponse(currentAiResponse);
      aiStatus.textContent = String(state.aiStatus || "Restored the previous question from this browser session.");
      if (state.mainStatus) setStatus(String(state.mainStatus));
      recordEvent("workspace", "restored", {
        detectedFieldCount: Array.isArray(currentScan.fields) ? currentScan.fields.length : 0
      });
    }

    const job = saved[AI_JOB_STORAGE_KEY];
    if (job) applyAiJobState(job);
  } catch (error) {
    console.warn("Pearson Math Assistant could not restore workspace state:", error);
  }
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
  currentAiResponse = null;
  currentAiPrompt = "";
  currentAiJobId = "";
  handledAiJobId = "";
  aiSection.classList.add("hidden");
  aiAnswerSection.classList.add("hidden");
  aiStatus.textContent = "Scan a question to prepare its prompt.";
  manualAiResponse.value = "";
  aiAnswers.replaceChildren();
  askChatGPTButton.disabled = true;
  fillAiAnswersButton.disabled = true;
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
      lines.push(`  Fill-in dropdown triggers / menu options: ${frame.fillinDropdownTriggerCount ?? 0} / ${frame.fillinMenuOptionCount ?? 0}`);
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

function renderAiResponse(parsed) {
  currentAiResponse = parsed;
  aiAnswerSection.classList.remove("hidden");
  aiSummary.textContent = [
    parsed.summary || parsed.message || "ChatGPT returned answer suggestions.",
    ...(parsed.warnings || [])
  ].filter(Boolean).join("\n");
  aiAnswers.replaceChildren();

  for (const answer of parsed.answers || []) {
    const field = currentScan?.fields?.find((item) => item.index === answer.fieldIndex);
    const card = document.createElement("div");
    card.className = "ai-answer";
    const label = document.createElement("span");
    label.textContent = `${field?.label || answer.fieldId}${answer.part ? ` · Part ${answer.part}` : ""}`;
    const value = document.createElement("strong");
    value.textContent = answer.answer;
    const meta = document.createElement("small");
    meta.textContent = `${answer.fieldId} · ${answer.format || field?.type || "answer"}`;
    card.append(label, value, meta);
    aiAnswers.appendChild(card);
  }

  for (const choice of parsed.choices || []) {
    const card = document.createElement("div");
    card.className = "ai-answer";
    const label = document.createElement("span");
    label.textContent = choice.kind === "native-select" || choice.kind === "custom-dropdown"
      ? (choice.groupLabel || `Dropdown ${choice.groupIndex + 1}`)
      : `Multiple-choice group ${choice.groupIndex + 1}`;
    const value = document.createElement("strong");
    value.textContent = `${choice.label || `Choice ${choice.choiceIndex + 1}`}. ${choice.text}`;
    card.append(label, value);
    aiAnswers.appendChild(card);
  }

  if (!parsed.answers?.length && !parsed.choices?.length) {
    const empty = document.createElement("p");
    empty.className = "small-note";
    empty.textContent = parsed.message || "No field-matched answers were returned.";
    aiAnswers.appendChild(empty);
  }
  fillAiAnswersButton.disabled = !parsed.ok;
}

function parseAndShowAiResponse(rawText, jobId = "") {
  try {
    if (jobId) {
      currentAiJobId = String(jobId);
      handledAiJobId = String(jobId);
    }
    const parsed = PearsonAIResponseParser.parseResponse(
      rawText,
      currentScan?.fields || [],
      currentScan?.multipleChoiceGroups || []
    );
    renderAiResponse(parsed);
    if (!parsed.ok) {
      aiStatus.textContent = parsed.message || "ChatGPT could not provide fillable answers.";
      setStatus(parsed.message || "ChatGPT needs more context.", true);
      recordEvent("ai_response_parse", parsed.status);
      return false;
    }
    aiStatus.textContent = `Validated ${parsed.answers.length} field answer(s) and ${parsed.choices.length} choice selection(s).`;
    setStatus("ChatGPT's response was validated. Review each proposed answer before filling.");
    void saveWorkspaceState();
    recordEvent("ai_response_parse", "succeeded", {
      answerCount: parsed.answers.length,
      choiceCount: parsed.choices.length
    });
    return true;
  } catch (error) {
    currentAiResponse = null;
    const capturedText = String(rawText || "").slice(0, 30000);
    if (capturedText) manualAiResponse.value = capturedText;
    aiAnswerSection.classList.remove("hidden");
    aiSummary.textContent = String(error?.message || error) +
      (capturedText ? "\nThe captured response was placed in the manual response box below for inspection or retry." : "");
    aiAnswers.replaceChildren();
    fillAiAnswersButton.disabled = true;
    aiStatus.textContent = capturedText
      ? "The response could not be parsed. Its captured text is available in the manual response box."
      : "The response could not be validated.";
    setStatus(String(error?.message || error), true);
    void saveWorkspaceState();
    recordEvent("ai_response_parse", "failed", {
      errorName: String(error?.name || "Error").slice(0, 50),
      responseCharacters: capturedText.length
    });
    return false;
  }
}


browser.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "session" || !changes[AI_JOB_STORAGE_KEY]?.newValue) return;
  applyAiJobState(changes[AI_JOB_STORAGE_KEY].newValue);
});

function buildCurrentAiPrompt() {
  if (!currentScan) throw new Error("Read the current Pearson question first.");
  currentAiPrompt = PearsonPromptBuilder.buildPrompt(currentScan);
  void saveWorkspaceState();
  return currentAiPrompt;
}

copyAiPromptButton.addEventListener("click", async () => {
  copyAiPromptButton.disabled = true;
  try {
    const prompt = buildCurrentAiPrompt();
    await copyTextToClipboard(prompt);
    aiStatus.textContent = "Prompt copied. Paste it into ChatGPT, then paste the JSON response below.";
    setStatus("Copied the question prompt. It has not been sent automatically.");
    await saveWorkspaceState();
  } catch (error) {
    setStatus(String(error?.message || error), true);
  } finally {
    copyAiPromptButton.disabled = false;
  }
});

parseManualAiResponseButton.addEventListener("click", () => {
  if (!currentScan) {
    setStatus("Read the Pearson question before parsing a ChatGPT response.", true);
    return;
  }
  if (!manualAiResponse.value.trim()) {
    setStatus("Paste ChatGPT's JSON response into the response box first.", true);
    return;
  }
  parseAndShowAiResponse(manualAiResponse.value);
});

askChatGPTButton.addEventListener("click", async () => {
  if (!currentScan) return;
  // Firefox requires optional host permission requests to start directly in
  // the user gesture. Start the request before any awaited state persistence.
  const permissionRequest = browser.permissions.request({ origins: CHATGPT_ORIGINS })
    .then((granted) => ({ granted }), (error) => ({ error }));
  askChatGPTButton.disabled = true;
  currentAiResponse = null;
  currentAiJobId = "";
  handledAiJobId = "";
  aiAnswerSection.classList.add("hidden");
  aiStatus.textContent = "Preparing the question and checking ChatGPT site access…";
  setStatus("Preparing the question for ChatGPT…");
  await saveWorkspaceState();
  try {
    const permissionResult = await permissionRequest;
    if (permissionResult.error) throw permissionResult.error;
    const granted = permissionResult.granted;
    if (!granted) {
      aiStatus.textContent = "ChatGPT permission was not granted. Use Copy prompt instead to continue manually.";
      setStatus("ChatGPT site access was not granted. The manual prompt option is still available.", true);
      recordEvent("ai_chatgpt_handoff", "permission_denied");
      return;
    }

    const prompt = buildCurrentAiPrompt();
    aiStatus.textContent = "Sending the sanitized question to the open ChatGPT tab and waiting for its response…";
    setStatus("ChatGPT is working. The job status is saved in this browser session, so you can close and reopen the sidebar.");
    await saveWorkspaceState();
    recordEvent("ai_chatgpt_handoff", "started", { promptCharacters: prompt.length });
    const result = await browser.runtime.sendMessage({
      fromPopup: true,
      type: "PMA_AI_SOLVE_ACTIVE_TAB",
      pearsonTabId: currentScan.tabId,
      frameId: currentScan.frameId,
      prompt
    });
    if (!result?.ok) {
      aiStatus.textContent = result?.error || "Automatic ChatGPT communication failed. Copy the prompt and use the manual response box.";
      setStatus(result?.error || "ChatGPT did not return a usable response.", true);
      recordEvent("ai_chatgpt_handoff", "failed");
      await saveWorkspaceState();
      return;
    }

    currentAiJobId = String(result.jobId || "");
    aiStatus.textContent = "The question was sent to ChatGPT. Waiting for its response; progress is saved in this browser session.";
    setStatus("ChatGPT is working. You can switch tabs or hide the sidebar; the response will appear here when received.");
    await saveWorkspaceState();
    recordEvent("ai_chatgpt_handoff", "accepted", {
      jobIdPresent: Boolean(currentAiJobId)
    });
  } catch (error) {
    aiStatus.textContent = "Automatic communication failed. Use Copy prompt instead and paste the response below.";
    setStatus(`Couldn't complete the ChatGPT request: ${String(error?.message || error).slice(0, 180)}`, true);
    recordEvent("ai_chatgpt_handoff", "error");
    await saveWorkspaceState();
  } finally {
    askChatGPTButton.disabled = false;
  }
});

fillAiAnswersButton.addEventListener("click", async () => {
  if (!currentScan || !currentAiResponse?.ok) return;
  fillAiAnswersButton.disabled = true;
  setStatus("Checking the scanned fields and entering the reviewed ChatGPT answers…");
  const fills = currentAiResponse.answers.map((answer) => {
    const field = currentScan.fields?.find((item) => item.index === answer.fieldIndex);
    return field ? {
      fieldIndex: answer.fieldIndex,
      signature: field.signature,
      answer: formatAnswerForField(answer.answer, field)
    } : null;
  }).filter(Boolean);

  let filledCount = 0;
  const failures = [];
  try {
    for (const choice of currentAiResponse.choices || []) {
      const result = await browser.runtime.sendMessage({
        fromPopup: true,
        type: "PMA_SELECT_CHOICE_ACTIVE_TAB",
        tabId: currentScan.tabId,
        frameId: currentScan.frameId,
        groupIndex: choice.groupIndex,
        choiceIndex: choice.choiceIndex
      });
      if (result?.ok) filledCount += 1;
      else failures.push(result?.error || "A multiple-choice selection failed.");
    }

    if (fills.length) {
      const result = await browser.runtime.sendMessage({
        fromPopup: true,
        type: "PMA_FILL_FIELDS_ACTIVE_TAB",
        tabId: currentScan.tabId,
        frameId: currentScan.frameId,
        fills
      });
      filledCount += safeNumber(result?.filledCount);
      if (!result?.ok) failures.push(result?.error || `Filled ${result?.filledCount || 0} of ${fills.length} fields.`);
    }

    recordEvent("ai_fill_answers", failures.length ? "partially_succeeded" : "succeeded", {
      requestedFieldCount: fills.length,
      filledOrSelectedCount: filledCount
    });
    if (failures.length) setStatus(`Completed with ${filledCount} successful entry/selection(s). ${failures[0]} Review the fields manually.`, true);
    else setStatus(`Entered/selected ${filledCount} reviewed answer(s). Check the visible MyLab fields; nothing was submitted.`);
    await saveWorkspaceState();
  } catch (error) {
    recordEvent("ai_fill_answers", "error");
    setStatus(`Couldn't fill the ChatGPT answers: ${String(error?.message || error).slice(0, 160)}`, true);
  } finally {
    fillAiAnswersButton.disabled = false;
  }
});


openWorkspaceButton?.addEventListener("click", async () => {
  try {
    await browser.sidebarAction.open();
    setStatus("Persistent workspace opened in Firefox's sidebar.");
  } catch (error) {
    setStatus(`Couldn't open the persistent sidebar: ${String(error?.message || error).slice(0, 140)}`, true);
  }
});

clearWorkspaceButton?.addEventListener("click", async () => {
  const oldTabId = currentScan?.tabId;
  const keys = [WORKSPACE_STATE_KEY, AI_JOB_STORAGE_KEY];
  if (Number.isInteger(oldTabId)) keys.push(`pmaVerifiedFrames_${oldTabId}`);
  try { await browser.storage.session.remove(keys); } catch { /* Clear the UI even if storage is unavailable. */ }
  resetPanels();
  setStatus("Cleared the saved Pearson question and ChatGPT response from this browser session.");
  aiStatus.textContent = "Session cleared.";
});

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
  // Start the permission request synchronously in the click handler, before
  // storage cleanup or any other await can consume Firefox's user activation.
  const permissionRequest = browser.permissions.request({ origins: PEARSON_ORIGINS })
    .then((granted) => ({ granted }), (error) => ({ error }));
  resetPanels();
  try { await browser.storage.session.remove([WORKSPACE_STATE_KEY, AI_JOB_STORAGE_KEY]); } catch { /* Continue with a fresh scan. */ }
  recordEvent("scan", "started");
  exportReportButton.disabled = false;
  copyReportForChatGPTButton.disabled = false;
  reportStatus.textContent = "A scan attempt is in progress; a report will be available when it finishes.";
  scanButton.disabled = true;
  setStatus("Reading the active MyLab page…");
  try {
    setStatus("Checking access to the Pearson pages used by MyLab…");
    const permissionResult = await permissionRequest;
    if (permissionResult.error) throw permissionResult.error;
    const granted = permissionResult.granted;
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
    aiSection.classList.remove("hidden");
    aiAnswerSection.classList.add("hidden");
    askChatGPTButton.disabled = !(result.questionText || result.questionHtml);
    aiStatus.textContent = result.questionHtmlTruncated
      ? "Question captured; the HTML excerpt was shortened to stay within prompt-size limits."
      : result.mediaSummary
        ? "Question and answer fields captured. Some visual media may need additional context."
        : "Question HTML and answer-field metadata are ready to send to ChatGPT.";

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
    await saveWorkspaceState();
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
      tabId: currentScan.tabId,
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

fieldSelect.addEventListener("change", () => {
  updateFillPreview();
  void saveWorkspaceState();
});
manualAiResponse.addEventListener("input", () => void saveWorkspaceState());

fillAllButton.addEventListener("click", async () => {
  if (!currentScan || !currentSolution?.ok) return;
  const fills = getMatchingFillRequests().map(({ fieldIndex, answer }) => {
    const field = currentScan.fields?.find((item) => item.index === fieldIndex);
    return { fieldIndex, answer, signature: field?.signature };
  });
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
      tabId: currentScan.tabId,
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
      tabId: currentScan.tabId,
      frameId: currentScan.frameId,
      fieldIndex: Number(fieldSelect.value),
      signature: field.signature,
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


// Restore the most recent scan and AI job when the popup/sidebar is reopened.
void restoreWorkspaceState();
