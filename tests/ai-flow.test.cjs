const assert = require("node:assert/strict");

const { buildPrompt } = require("../extension/prompt-builder.js");
const { parseResponse, parseJsonObject } = require("../extension/response-parser.js");
const dropdownUtils = require("../extension/dropdown-utils.js");

const scan = {
  questionText: "Find (f-g)(x) and its domain.",
  questionHtml: "<section><math><mi>f</mi></math><p>Find the difference.</p></section>",
  mediaSummary: "No visible images or canvases.",
  fields: [
    {
      index: 0,
      fieldId: "field_0",
      label: "Part b answer",
      tag: "input",
      type: "equation editor",
      kind: "equation-editor",
      answerKey: "b",
      activePartNumber: 2,
      context: "Part 2",
      activeSubpartText: "(f-g)(x)",
      partSource: "active MyLab part"
    },
    {
      index: 1,
      fieldId: "field_1",
      label: "Domain",
      tag: "input",
      type: "equation editor",
      kind: "equation-editor",
      answerKey: "domain",
      activePartNumber: 2,
      context: "Find the domain",
      activeSubpartText: "(f-g)(x)",
      partSource: "active MyLab part"
    }
  ],
  multipleChoiceGroups: [{
    label: "Select one",
    choices: [{ index: 0, label: "A", text: "Yes" }, { index: 1, label: "B", text: "No" }]
  }]
};

const prompt = buildPrompt(scan);
assert.match(prompt, /sanitized_relevant_html/);
assert.match(prompt, /field_0/);
assert.match(prompt, /choice_group_0/);
assert.match(prompt, /Return ONLY one valid JSON object/);
assert.match(prompt, /missing_context/);
assert.match(prompt, /The JSON object must contain keys status, summary, answers, choices, and missing_context/);
assert.match(prompt, /Allowed status values: solved, needs_more_context, unsupported/);
assert.match(prompt, /actual mathematical result computed for this question/);
assert.match(prompt, /intentionally contains no sample answer values/);
assert.doesNotMatch(prompt, /exact text to enter/);
assert.doesNotMatch(prompt, /optional part label/);
assert.doesNotMatch(prompt, /optional answer format/);

const responseText = [
  "```json",
  JSON.stringify({
    status: "solved",
    summary: "Subtracted the two functions.",
    answers: [
      { field_id: "field_0", answer: "-8x^2 + x - 5", part: "b", format: "expression" },
      { field_id: "field_1", answer: "(-∞, ∞)", format: "interval" }
    ],
    choices: [{ group_id: "choice_group_0", choice_index: 1 }],
    missing_context: null
  }, null, 2),
  "```"
].join("\n");
const response = parseResponse(responseText, scan.fields, scan.multipleChoiceGroups);

assert.equal(response.ok, true);
assert.equal(response.answers.length, 2);
assert.equal(response.answers[0].fieldIndex, 0);
assert.equal(response.answers[1].fieldIndex, 1);
assert.equal(response.choices[0].choiceIndex, 1);
assert.equal(parseJsonObject('Some text {"status":"solved"} after it').status, "solved");

const fence = String.fromCharCode(96).repeat(3);
assert.equal(
  parseJsonObject("Here is the result: " + fence + "JSON\n{\"status\":\"solved\",\"answers\":[]}\n" + fence).status,
  "solved"
);
assert.equal(
  parseJsonObject('Context {"example":1}; actual answer {"status":"solved","answers":[{"field_id":"field_0","answer":"7"}]}').status,
  "solved"
);
assert.equal(
  parseJsonObject('{"status":"solved","summary":"Contains a brace } and escaped quote \\" safely","answers":[]}').status,
  "solved"
);
assert.throws(
  () => parseJsonObject("I could not provide JSON because the question was unclear."),
  /complete JSON object/
);


assert.throws(
  () => parseResponse('{"status":"solved","answers":[{"field_id":"field_9","answer":"42"}]}', scan.fields, []),
  /unknown answer-field ID/
);
assert.throws(
  () => parseResponse('{"status":"solved","answers":[{"field_id":"field_0","answer":"1"},{"field_id":"field_0","answer":"2"}]}', scan.fields, []),
  /more than one answer/
);
assert.throws(
  () => parseResponse('{"status":"solved","answers":[{"field_id":"field_0","answer":"**exact text to enter**"}]}', scan.fields, []),
  /placeholder text instead of a solved answer/
);
assert.throws(
  () => parseResponse('{"status":"solved","answers":[{"field_id":"field_0","answer":"<answer>"}]}', scan.fields, []),
  /placeholder text instead of a solved answer/
);
const missing = parseResponse('{"status":"needs_more_context","summary":"Need the graph."}', scan.fields, []);
assert.equal(missing.ok, false);
assert.equal(missing.status, "needs_more_context");

const noChoiceScan = {
  questionText: "Find the difference of two functions.",
  questionHtml: "<p>Find (f-g)(x).</p>",
  fields: [{ index: 0, fieldId: "field_0", label: "Answer", type: "equation editor" }],
  multipleChoiceGroups: []
};
const noChoicePrompt = buildPrompt(noChoiceScan);
assert.match(noChoicePrompt, /MUST return an empty choices array/);
assert.match(noChoicePrompt, /"choices": \[\]/);
assert.doesNotMatch(noChoicePrompt, /choice_group_0/);
const responseWithInventedChoice = parseResponse(JSON.stringify({
  status: "solved",
  summary: "Computed the requested expression.",
  answers: [{ field_id: "field_0", answer: "3x + 2" }],
  choices: [{ group_id: "choice_group_0", choice_index: 0 }],
  missing_context: null
}), noChoiceScan.fields, noChoiceScan.multipleChoiceGroups);
assert.equal(responseWithInventedChoice.ok, true);
assert.equal(responseWithInventedChoice.answers.length, 1);
assert.equal(responseWithInventedChoice.choices.length, 0);
assert.equal(responseWithInventedChoice.warnings.length, 1);
assert.throws(
  () => parseResponse('{"status":"solved","answers":[{"field_id":"field_0","answer":"3"}],"choices":[{"group_id":"choice_group_9","choice_index":0}]}', noChoiceScan.fields, [{ choices: [{ label: "A", text: "A" }] }]),
  /unknown answer-choice group/
);



const dropdownScan = {
  questionText: "Choose the correct value from each dropdown.",
  questionHtml: "<p>Choose each value.</p>",
  fields: [],
  multipleChoiceGroups: [{
    kind: "native-select",
    label: "First dropdown",
    choices: [
      { index: 0, label: "A", text: "2" },
      { index: 1, label: "B", text: "4" }
    ]
  }]
};
const dropdownPrompt = buildPrompt(dropdownScan);
assert.match(dropdownPrompt, /"kind": "native-select"/);
assert.match(dropdownPrompt, /"text": "2"/);
const dropdownResponse = parseResponse(JSON.stringify({
  status: "solved",
  summary: "Selected the matching dropdown value.",
  answers: [],
  choices: [{ group_id: "choice_group_0", choice_index: 1 }],
  missing_context: null
}), [], dropdownScan.multipleChoiceGroups);
assert.equal(dropdownResponse.ok, true);
assert.equal(dropdownResponse.choices[0].kind, "native-select");
assert.equal(dropdownResponse.choices[0].groupLabel, "First dropdown");
assert.equal(dropdownResponse.choices[0].choiceIndex, 1);

// Pearson xlFillin/Dijit options expose whitespace-only aria-label attributes;
// their visible answer text is stored in the nested .dijitMenuItemLabel cell.
function menuOption(id, ariaLabel, labelText) {
  return {
    id,
    className: "dijitReset dijitMenuItem",
    innerText: labelText,
    textContent: labelText,
    disabled: false,
    getAttribute(name) {
      if (name === "aria-label") return ariaLabel;
      if (name === "aria-selected" || name === "aria-checked" || name === "aria-labelledby" ||
          name === "data-label" || name === "data-value" || name === "data-option-value") return null;
      return null;
    },
    querySelector(selector) {
      return selector.includes(".dijitMenuItemLabel")
        ? { innerText: labelText, textContent: labelText }
        : null;
    }
  };
}
const xlFillinOptions = [
  menuOption("FL1_blank", "empty selection", " "),
  menuOption("FL1-0", " ", "miles per hour."),
  menuOption("FL1-1", " ", "feet."),
  menuOption("FL1-2", " ", "miles.")
];
const xlFillinChoices = dropdownUtils.buildChoices(xlFillinOptions, []);
assert.deepEqual(
  xlFillinChoices.map((choice) => ({ index: choice.index, optionIndex: choice.optionIndex, text: choice.text })),
  [
    { index: 0, optionIndex: 1, text: "miles per hour." },
    { index: 1, optionIndex: 2, text: "feet." },
    { index: 2, optionIndex: 3, text: "miles." }
  ],
  "Pearson xlFillin option text must fall back from blank aria-label to .dijitMenuItemLabel while preserving the DOM option index."
);
assert.equal(dropdownUtils.readOptionText(menuOption("test", " ", "units"), []), "units");
assert.equal(dropdownUtils.isPlaceholderOption("empty selection", 0), true);

process.stdout.write("AI prompt, response validation, and Pearson dropdown utility tests passed.\n");
