# Pearson Math Assistant v0.1.25

Firefox extension for MyLab Math question detection, local calculation, and user-triggered answer entry.

## New in v0.1.25

- Formats function-operation domains in interval notation, including the full real line as `(-∞, ∞)` and quotient domains as intervals split around excluded denominator zeros.
- Keeps the interval-form domain in the answer-field mapping so MyLab receives the required format when a domain field is selected.

## Retained from v0.1.24

- Adds a square-root function domain solver for Pearson `StartRoot … EndRoot` notation when the radicand is linear. It solves the nonnegative-radicand inequality, returns interval notation, and maps the result to fields identified as `domain`.

## Retained in v0.1.21

- Adds a local sanitized debug-report export in JSON format. No report is uploaded or sent to a server.
- Excludes raw page previews, full URLs, personal/course details, HTML, screenshots, credentials, and answer values by default.
- Optionally includes the detected question, answer choices, field metadata, and solution text only when the user checks the inclusion box.
- Records a short local session action history with outcome/count metadata, without recording answer contents.

## Retained features from v0.1.20

- Extends polynomial parsing through degree 3, including Pearson's spoken notation `x cubed` and superscript `x³`.
- Solves real roots of cubic denominator polynomials with Cardano's formula and uses those roots to build rational-function domains.
- Keeps cubic equation solving outside the supported scope; cubic parsing is used by the rational-domain solver.

- Converts interval infinity to Pearson input command `\\inf` and set union to `\\cup` when filling equation-editor fields. The displayed solution remains in normal mathematical notation.
- Pauses after completed backslash commands so the Pearson editor can process `\\inf` and `\\cup` before the following delimiter.
- Retains rational-function domain solving for Pearson's `StartFraction … Over … EndFraction` accessibility text.
- Solves linear, quadratic, and cubic denominator equations, excludes real denominator zeros, and formats the result in interval notation.
- Maps the result to answer fields identified as `domain`.
- Retains the working incremental equation-editor insertion, including the wait before exponent digits and the Right Arrow transition out of superscript mode.

## Install / update

1. Extract this ZIP.
2. Open `about:debugging#/runtime/this-firefox` in Firefox.
3. Remove the previous temporary Pearson Math Assistant build.
4. Choose **Load Temporary Add-on** and select this folder's `manifest.json`.
5. Refresh MyLab Math and open the question.
6. Click **Read current question**, then use **Fill selected field** or **Fill all matching fields**.
7. Confirm the answer visibly rendered in the MyLab equation editor before checking the part.

## Safety and limitations

- Filling is initiated only by clicking a fill button. The extension does not check, submit, or advance an assignment.
- It fills only visible answer widgets that can be matched to a calculated result.
- Rational-domain solving supports polynomial denominators through degree 3. Square-root domain solving supports linear radicands; higher-degree radicands are reported as unsupported rather than guessed.
- Pearson may change its editor implementation. Insertion still requires live testing on your MyLab page.
- Calculations run locally. Host access is limited to `mylab.pearson.com` and `tdx.acs.pearson.com`.


## Exporting a debug report

1. Open the extension popup and click **Read current question**.
2. Review the scanner diagnostics and detected question.
3. Leave **Include detected question, choices, and solution text** unchecked for a metadata-only report. Check it only after reviewing the text that will be included.
4. Click **Download sanitized debug report (.json)**.
5. Attach the downloaded JSON file to the ChatGPT conversation. The extension does not transmit it anywhere.

The exported report omits MyLab page URLs, page-text previews, page HTML, screenshots, account data, cookies, and authentication details. Student/course/assignment information is not separately collected by the report; however, the optional question and solution text can itself contain such information, so review it before sharing.
