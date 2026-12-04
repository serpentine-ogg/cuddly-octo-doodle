/* Small, dependency-free solver for arithmetic, linear/quadratic equations, and rational-function domains through cubic denominators. */
(function (global) {
  "use strict";

  function normalizeMath(input) {
    return String(input || "")
      .replace(/[×·]/g, "*")
      .replace(/[÷]/g, "/")
      .replace(/[−–—]/g, "-")
      .replace(/[²]/g, "^2")
      .replace(/[³]/g, "^3")
      .replace(/[X]/g, "x")
      .replace(/,/g, "")
      .trim();
  }

  function tokenize(input) {
    const source = normalizeMath(input);
    const tokens = [];
    let i = 0;
    while (i < source.length) {
      if (/\s/.test(source[i])) { i++; continue; }
      const rest = source.slice(i);
      const number = rest.match(/^\d+(?:\.\d+)?/);
      if (number) { tokens.push({ type: "number", value: Number(number[0]) }); i += number[0].length; continue; }
      if (source[i] === "x") { tokens.push({ type: "x", value: "x" }); i++; continue; }
      if ("()+-*/^".includes(source[i])) { tokens.push({ type: source[i], value: source[i] }); i++; continue; }
      return null;
    }

    const expanded = [];
    for (const token of tokens) {
      const previous = expanded[expanded.length - 1];
      const endsValue = previous && ["number", "x", ")"].includes(previous.type);
      const startsValue = ["number", "x", "("].includes(token.type);
      if (endsValue && startsValue) expanded.push({ type: "*", value: "*" });
      expanded.push(token);
    }
    return expanded;
  }

  function trimPoly(poly) {
    const result = poly.slice(0, 4);
    while (result.length > 1 && Math.abs(result[result.length - 1]) < 1e-12) result.pop();
    return result;
  }

  function addPoly(a, b, sign = 1) {
    const out = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) out[i] = (a[i] || 0) + sign * (b[i] || 0);
    return trimPoly(out);
  }

  function multiplyPoly(a, b) {
    const out = Array(Math.max(1, a.length + b.length - 1)).fill(0);
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        if (i + j > 3) throw new Error("Only polynomials up to degree 3 are supported by this parser.");
        out[i + j] += a[i] * b[j];
      }
    }
    return trimPoly(out);
  }

  function parseTokens(tokens) {
    if (!tokens || !tokens.length) throw new Error("No math expression was found.");
    let position = 0;
    const peek = () => tokens[position];
    const consume = (type) => {
      if (peek()?.type !== type) throw new Error("The expression could not be parsed.");
      return tokens[position++];
    };

    function primary() {
      if (peek()?.type === "+") { consume("+"); return primary(); }
      if (peek()?.type === "-") { consume("-"); return primary().map((value) => -value); }
      if (peek()?.type === "number") return [consume("number").value];
      if (peek()?.type === "x") { consume("x"); return [0, 1]; }
      if (peek()?.type === "(") {
        consume("(");
        const value = expression();
        consume(")");
        return value;
      }
      throw new Error("Expected a number, x, or a parenthesized expression.");
    }

    function power() {
      let value = primary();
      if (peek()?.type === "^") {
        consume("^");
        const exponentToken = consume("number");
        const exponent = exponentToken.value;
        if (!Number.isInteger(exponent) || exponent < 0 || exponent > 3) {
          throw new Error("Only powers 0 through 3 are supported in this version.");
        }
        if (exponent === 0) return [1];
        const base = value;
        value = [1];
        for (let powerIndex = 0; powerIndex < exponent; powerIndex += 1) {
          value = multiplyPoly(value, base);
        }
      }
      return value;
    }

    function term() {
      let value = power();
      while (peek()?.type === "*" || peek()?.type === "/") {
        const operator = tokens[position++].type;
        const right = power();
        if (operator === "*") value = multiplyPoly(value, right);
        else {
          if (right.length !== 1 || Math.abs(right[0]) < 1e-12) throw new Error("Division by a variable or by zero is not supported.");
          value = value.map((coefficient) => coefficient / right[0]);
        }
      }
      return value;
    }

    function expression() {
      let value = term();
      while (peek()?.type === "+" || peek()?.type === "-") {
        const operator = tokens[position++].type;
        value = addPoly(value, term(), operator === "+" ? 1 : -1);
      }
      return value;
    }

    const result = expression();
    if (position !== tokens.length) throw new Error("There is extra text in the math expression.");
    return trimPoly(result);
  }

  function parseExpression(source) {
    return parseTokens(tokenize(source));
  }

  function formatNumber(number) {
    if (!Number.isFinite(number)) return String(number);
    const rounded = Math.abs(number) < 1e-11 ? 0 : Number(number.toFixed(10));
    return String(rounded);
  }

  function formatIntervalDomain(excludedValues = []) {
    const excluded = [...new Set((excludedValues || [])
      .map((value) => Math.abs(value) < 1e-10 ? 0 : Number(value.toFixed(10))))]
      .filter(Number.isFinite)
      .sort((a, b) => a - b);
    const endpoints = [-Infinity, ...excluded, Infinity];
    const intervals = [];
    for (let i = 0; i < endpoints.length - 1; i += 1) {
      const left = endpoints[i] === -Infinity ? "-∞" : formatNumber(endpoints[i]);
      const right = endpoints[i + 1] === Infinity ? "∞" : formatNumber(endpoints[i + 1]);
      intervals.push(`(${left}, ${right})`);
    }
    return intervals.join(" ∪ ");
  }

  function realPolynomialRoots(coefficients) {
    const poly = trimPoly(coefficients);
    const degree = poly.length - 1;
    const epsilon = 1e-12;
    if (degree <= 0) return [];
    if (degree === 1) return [-poly[0] / poly[1]];
    if (degree === 2) {
      const [constant, linear, quadratic] = poly;
      const discriminant = linear * linear - 4 * quadratic * constant;
      if (discriminant < -epsilon) return [];
      if (Math.abs(discriminant) <= epsilon) return [-linear / (2 * quadratic)];
      const squareRoot = Math.sqrt(discriminant);
      return [(-linear - squareRoot) / (2 * quadratic), (-linear + squareRoot) / (2 * quadratic)];
    }
    if (degree !== 3) throw new Error("Real roots are supported through degree 3.");

    // Cardano's formula for A*x^3 + B*x^2 + C*x + D = 0.
    const [D, C, B, A] = poly;
    const p = (3 * A * C - B * B) / (3 * A * A);
    const q = (2 * B * B * B - 9 * A * B * C + 27 * A * A * D) / (27 * A * A * A);
    const halfQ = q / 2;
    const thirdP = p / 3;
    const delta = halfQ * halfQ + thirdP * thirdP * thirdP;
    const deltaTolerance = epsilon * Math.max(1, Math.abs(halfQ * halfQ), Math.abs(thirdP * thirdP * thirdP));
    const shift = B / (3 * A);
    const cubeRoot = (value) => Math.sign(value) * Math.pow(Math.abs(value), 1 / 3);
    let roots;

    if (delta > deltaTolerance) {
      const squareRoot = Math.sqrt(delta);
      roots = [cubeRoot(-halfQ + squareRoot) + cubeRoot(-halfQ - squareRoot) - shift];
    } else if (delta >= -deltaTolerance) {
      const u = cubeRoot(-halfQ);
      roots = [2 * u - shift, -u - shift];
    } else {
      const radius = 2 * Math.sqrt(-p / 3);
      const cosineArgument = Math.max(-1, Math.min(1, (3 * q / (2 * p)) * Math.sqrt(-3 / p)));
      const angle = Math.acos(cosineArgument) / 3;
      roots = [0, 1, 2].map((k) => radius * Math.cos(angle - (2 * Math.PI * k) / 3) - shift);
    }

    return [...new Set(roots
      .filter(Number.isFinite)
      .map((value) => Math.abs(value) < 1e-10 ? 0 : Number(value.toFixed(10))))]
      .sort((a, b) => a - b);
  }

  function tryExtract(text) {
    const lines = String(text || "").split(/\n+/).map((line) => line.trim()).filter(Boolean).slice(0, 40);
    let best = null;

    for (const line of lines) {
      if (line.length > 350) continue;
      const normalized = normalizeMath(line);
      const equalAt = normalized.indexOf("=");
      if (equalAt >= 0 && normalized.indexOf("=", equalAt + 1) < 0) {
        for (let start = 0; start < equalAt; start++) {
          const leftText = normalized.slice(start, equalAt).trim();
          let left;
          try { left = parseExpression(leftText); } catch { continue; }
          for (let end = normalized.length; end > equalAt + 1; end--) {
            let rightText = normalized.slice(equalAt + 1, end).trim().replace(/[?.;:]$/, "").trim();
            if (!rightText) continue;
            try {
              const right = parseExpression(rightText);
              const candidate = { kind: "equation", source: `${leftText} = ${rightText}`, left, right, length: leftText.length + rightText.length };
              if (!best || candidate.length > best.length) best = candidate;
              break;
            } catch { /* test a shorter right side */ }
          }
        }
      } else {
        const startAfterColon = normalized.lastIndexOf(":") + 1;
        const source = normalized.slice(Math.max(0, startAfterColon)).trim();
        if (!source) continue;
        for (let start = 0; start < source.length; start++) {
          const expressionText = source.slice(start).replace(/[?.;:]$/, "").trim();
          if (!expressionText) continue;
          try {
            const poly = parseExpression(expressionText);
            const candidate = { kind: "expression", source: expressionText, poly, length: expressionText.length };
            if (!best || candidate.length > best.length) best = candidate;
            break;
          } catch { /* try the next start position */ }
        }
      }
    }
    return best;
  }

  function spokenMathPartToExpression(value) {
    return String(value || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/\bnegative\s+(\d+(?:\.\d+)?)/gi, "-$1")
      .replace(/\bpositive\s+(\d+(?:\.\d+)?)/gi, "+$1")
      .replace(/\b(\d+(?:\.\d+)?)\s+x\s+squared\b/gi, "$1*x^2")
      .replace(/\bx\s+squared\b/gi, "x^2")
      .replace(/\b(\d+(?:\.\d+)?)\s+x\s+cubed\b/gi, "$1*x^3")
      .replace(/\bx\s+cubed\b/gi, "x^3")
      .replace(/\b(\d+(?:\.\d+)?)\s+x\b/gi, "$1*x")
      .replace(/\bplus\b/gi, "+")
      .replace(/\bminus\b/gi, "-")
      .replace(/\btimes\b/gi, "*")
      .replace(/\bmultiplied\s+by\b/gi, "*")
      .replace(/\bdivided\s+by\b/gi, "/")
      .replace(/\s+/g, "")
      .trim();
  }

  function flattenChoices(multipleChoiceGroups) {
    return (multipleChoiceGroups || []).flatMap((group, groupIndex) =>
      (group.choices || []).map((choice, choiceIndex) => ({ ...choice, groupIndex, choiceIndex }))
    );
  }

  function findYesNoChoice(choices, expectedYes) {
    return choices.find((choice) => {
      const option = String(choice.text || choice.accessibleLabel || "")
        .replace(/[\u200b-\u200f\ufeff]/g, "")
        .trim();
      const saysYes = /^yes\b/i.test(option);
      const saysNo = /^no\b/i.test(option);
      return expectedYes ? saysYes : saysNo;
    }) || null;
  }

  function solveFunctionDefinition(text, multipleChoiceGroups = []) {
    const source = String(text || "").replace(/[\u200b-\u200f\ufeff]/g, "");
    const asksFunction = /determ(?:ine|ining)\s+whether[\s\S]{0,180}\bdefines?\s+y\s+as\s+(?:a\s+)?function\s+of\s+x\b/i.test(source) ||
      /\bdefines?\s+y\s+as\s+(?:a\s+)?function\s+of\s+x\b/i.test(source);
    if (!asksFunction) return null;

    const allChoices = flattenChoices(multipleChoiceGroups);
    const lower = source.toLowerCase();
    const hasYSquared = /\by\s*(?:\^\s*2|²|2)\b/.test(lower) || /\by\s+squared\b/.test(lower);

    if (hasYSquared) {
      const correctChoice = allChoices.find((choice) => {
        const option = String(choice.text || choice.accessibleLabel || "").replace(/[\u200b-\u200f\ufeff]/g, "").toLowerCase();
        const saysNo = /^\s*no\b/.test(option) || /does not define|not a function|is not a function/.test(option);
        const saysMultiple = /more than one|multiple values?|two possible values?|two values? for y|more than one possible value/.test(option);
        return saysNo && saysMultiple;
      });

      const result = {
        ok: true,
        type: "Function of x",
        source: "y appears squared, so isolating y requires both positive and negative square roots.",
        answer: correctChoice ? correctChoice.label : "Not a function",
        choiceLabel: correctChoice?.label || "",
        choiceText: correctChoice?.text || "",
        choiceIndex: Number.isInteger(correctChoice?.choiceIndex) ? correctChoice.choiceIndex : null,
        choiceGroupIndex: Number.isInteger(correctChoice?.groupIndex) ? correctChoice.groupIndex : 0,
        steps: [
          "Start with the given equation and isolate y².",
          "Taking square roots gives a positive and a negative branch: y = ±√(… ).",
          "For an allowed x-value where the expression under the root is positive, there are two possible y-values.",
          "Therefore, the equation does not define y as a function of x."
        ]
      };
      if (!correctChoice) result.error = "The math was analyzed, but the matching No option with the correct explanation was not identified.";
      return result;
    }

    // Pearson exposes many fractions through accessible speech text, for example:
    // "y equals StartFraction 3 Over x plus 6 EndFraction".
    // A rational expression in x gives exactly one y for every x where its
    // denominator is nonzero, so it defines y as a function of x.
    const fractionMatch = source.match(/\bstartfraction\s+(.+?)\s+\bover\b\s+(.+?)\s+\bendfraction\b/i);
    const explicitY = /\by\s*(?:equals|=)\s*=?/i.test(source);
    if (fractionMatch && explicitY && !/\by\b/i.test(fractionMatch[1] + " " + fractionMatch[2])) {
      const numeratorText = spokenMathPartToExpression(fractionMatch[1]);
      const denominatorText = spokenMathPartToExpression(fractionMatch[2]);
      let numerator;
      let denominator;
      try {
        numerator = parseExpression(numeratorText);
        denominator = parseExpression(denominatorText);
      } catch {
        return null;
      }
      const denominatorIsZero = denominator.length === 1 && Math.abs(denominator[0]) < 1e-12;
      if (denominatorIsZero) return null;

      const correctChoice = findYesNoChoice(allChoices, true);
      const sourceDisplay = `y = (${numeratorText}) / (${denominatorText})`;
      const steps = [
        `Rewrite the equation as ${sourceDisplay}.`,
        "The right-hand side is a single-valued expression in x: each permitted input x produces exactly one output y.",
      ];
      if (denominator.length === 2 && Math.abs(denominator[1]) > 1e-12) {
        const excluded = -denominator[0] / denominator[1];
        steps.push(`The denominator is zero at x = ${formatNumber(excluded)}, so that one input is excluded from the domain.`);
      } else {
        steps.push("Any x-value that makes the denominator zero is excluded from the domain.");
      }
      steps.push("Because every x-value in the domain has exactly one y-value, the equation defines y as a function of x.");

      const result = {
        ok: true,
        type: "Function of x",
        source: sourceDisplay,
        answer: correctChoice ? correctChoice.label : "Yes",
        choiceLabel: correctChoice?.label || "",
        choiceText: correctChoice?.text || "",
        choiceIndex: Number.isInteger(correctChoice?.choiceIndex) ? correctChoice.choiceIndex : null,
        choiceGroupIndex: Number.isInteger(correctChoice?.groupIndex) ? correctChoice.groupIndex : 0,
        steps
      };
      if (!correctChoice) result.error = "The equation defines a function, but the matching Yes option was not identified in the page markup.";
      return result;
    }

    return null;
  }

  function normalizeRelationSpeech(text) {
    return String(text || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/\bleft\s+parenthesis\b/gi, "(")
      .replace(/\bright\s+parenthesis\b/gi, ")")
      .replace(/\bleft\s+bracket\b/gi, "[")
      .replace(/\bright\s+bracket\b/gi, "]")
      .replace(/\bcomma\b/gi, ",")
      .replace(/\bnegative\b/gi, "-")
      .replace(/\bminus\b/gi, "-")
      .replace(/\bpositive\b/gi, "+")
      .replace(/\bStartSet\b/gi, "{")
      .replace(/\bEndSet\b/gi, "}")
      .replace(/([+-])\s+(?=\d)/g, "$1")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractOrderedPairs(text) {
    const source = normalizeRelationSpeech(text);
    const setBody = source.match(/\{([^{}]*)\}/);
    const pairSource = setBody ? setBody[1] : source;
    const pattern = /\(\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*,\s*([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*\)/g;
    const pairs = [];
    let match;
    while ((match = pattern.exec(pairSource)) !== null) {
      const x = Number(match[1]);
      const y = Number(match[2]);
      if (Number.isFinite(x) && Number.isFinite(y)) pairs.push([x, y]);
      if (pairs.length >= 100) break;
    }
    return pairs;
  }


  // Multiple-choice explanations must be checked, not just their Yes/No
  // conclusion. In particular, repeated y-values with different x-values do
  // not make a relation fail the vertical-line/function test; repeated x-values
  // with different y-values do.
  function selectRelationChoice(choices, relation) {
    const { isFunction, conflicts, pairs } = relation;
    const conflictKeys = new Set(conflicts);
    const norm = (value) => String(value || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/[−–—]/g, "-")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim();

    const scored = choices.map((choice) => {
      const option = norm(choice.text || choice.accessibleLabel);
      const saysNotFunction = /^no\b/.test(option) || /\bnot\s+(?:a\s+)?function\b|\bdoes not\s+(?:represent|define)\s+(?:a\s+)?function\b/.test(option);
      const saysFunction = !saysNotFunction && (/^yes\b/.test(option) || /\b(?:is|represents|defines)\s+(?:a\s+)?function\b/.test(option));
      let score = 0;
      if (saysNotFunction || saysFunction) {
        const conclusionMatches = isFunction ? saysFunction : saysNotFunction;
        score += conclusionMatches ? 12 : -12;
      }

      const hasSameFirstDifferentSecond = /same first element and different second elements?|same first coordinate and different second coordinates?|same x(?:-coordinate)? and different y(?:-coordinates?)?/.test(option);
      const hasSameSecondDifferentFirst = /same second element and different first elements?|same second coordinate and different first coordinates?|same y(?:-coordinate)? and different x(?:-coordinates?)?/.test(option);

      // An explicit coordinate claim, e.g. "6 as the first element and
      // different second elements", is checked against the extracted pairs.
      const explicitX = option.match(/(?:with|where)\s+(-?\d+(?:\.\d+)?)\s+as the first (?:element|coordinate)[^.;]*different second (?:elements?|coordinates?)/);
      if (explicitX) {
        const key = formatNumber(Number(explicitX[1]));
        const actual = conflictKeys.has(key);
        const negated = /\bno\s+(?:ordered\s+)?pairs?\b/.test(option);
        const assertionIsTrue = negated ? !actual : actual;
        score += assertionIsTrue ? 24 : -24;
      } else if (hasSameFirstDifferentSecond) {
        const negated = /\bno\s+(?:ordered\s+)?pairs?\b/.test(option);
        const assertionIsTrue = negated ? conflictKeys.size === 0 : conflictKeys.size > 0;
        score += assertionIsTrue ? 22 : -22;
      }

      // Repeated second coordinates are allowed in a function, so a rationale
      // based only on the same y-value paired with different x-values is not
      // evidence that the relation is (or is not) a function.
      if (hasSameSecondDifferentFirst) score -= 18;

      if (/no (?:input )?x\s+(?:is|can be) paired with more than one (?:output )?y/.test(option) ||
          /each (?:first element|input x|x(?:-coordinate)?)\s+(?:has|is paired with)\s+(?:exactly )?one (?:second element|output y|y(?:-coordinate)?)/.test(option)) {
        score += isFunction ? 18 : -18;
      }
      if (/(?:some|one) (?:input )?x\s+(?:is|can be) paired with more than one (?:output )?y/.test(option) ||
          /one (?:first element|x(?:-coordinate)?)\s+(?:has|is paired with)\s+more than one (?:second element|y(?:-coordinate)?)/.test(option)) {
        score += isFunction ? -18 : 18;
      }
      return { choice, score };
    });

    scored.sort((a, b) => b.score - a.score);
    // Require a meaningful positive match. This avoids selecting a choice
    // merely because its conclusion says "not a function" while its reason is
    // irrelevant or factually incorrect.
    return scored[0]?.score >= 20 ? scored[0].choice : null;
  }

  function solveRelationDomainRange(text, multipleChoiceGroups = []) {
    const source = String(text || "");
    if (!/\bdomain\b/i.test(source) || !/\brange\b/i.test(source) || !/\brelation\b/i.test(source)) return null;

    const pairs = extractOrderedPairs(source);
    if (!pairs.length) return null;

    const uniqueSorted = (values) => [...new Set(values.map((value) => formatNumber(value)))].sort((a, b) => Number(a) - Number(b));
    const domain = uniqueSorted(pairs.map(([x]) => x));
    const range = uniqueSorted(pairs.map(([, y]) => y));
    const outputsByInput = new Map();
    const conflicts = [];
    for (const [x, y] of pairs) {
      const key = formatNumber(x);
      const output = formatNumber(y);
      if (outputsByInput.has(key) && outputsByInput.get(key) !== output && !conflicts.includes(key)) {
        conflicts.push(key);
      } else {
        outputsByInput.set(key, output);
      }
    }
    const isFunction = conflicts.length === 0;

    const allChoices = (multipleChoiceGroups || []).flatMap((group, groupIndex) =>
      (group.choices || []).map((choice, choiceIndex) => ({ ...choice, groupIndex, choiceIndex }))
    );
    const correctChoice = selectRelationChoice(allChoices, { isFunction, conflicts, pairs });

    const domainText = `{${domain.join(", ")}}`;
    const rangeText = `{${range.join(", ")}}`;
    const answer = `Domain: ${domainText}\nRange: ${rangeText}\nFunction: ${isFunction ? "Yes" : "No"}`;
    const steps = [
      `Read each ordered pair as (x, y): ${pairs.map(([x, y]) => `(${formatNumber(x)}, ${formatNumber(y)})`).join(", ")}.`,
      `The domain is the set of first coordinates, with duplicates removed: ${domainText}.`,
      `The range is the set of second coordinates, with duplicates removed: ${rangeText}.`
    ];
    if (isFunction) {
      steps.push("Each input x is paired with only one output y, so the relation represents a function.");
    } else {
      steps.push(`The input x = ${conflicts.join(", ")} is paired with more than one output y, so the relation does not represent a function.`);
    }

    const result = {
      ok: true,
      type: "Finite relation: domain, range & function",
      source: `${pairs.length} ordered pair(s) extracted from the relation.`,
      answer,
      domain: domainText,
      range: rangeText,
      isFunction,
      // MyLab often wraps the response in set braces and asks for comma-separated
      // entries inside the editor. Keep these field values brace-free.
      fieldAnswers: {
        domain: domain.join(", "),
        range: range.join(", "),
        function: isFunction ? "Yes" : "No"
      },
      pairs,
      steps
    };
    if (correctChoice) {
      result.choiceLabel = correctChoice.label;
      result.choiceText = correctChoice.text;
      result.choiceIndex = correctChoice.choiceIndex;
      result.choiceGroupIndex = correctChoice.groupIndex;
    }
    return result;
  }

  // Pearson often presents function exercises as a list of subparts such as
  // f(0), f(-x), -f(x), f(x+1), f(4x), and f(x+h). The page's accessible
  // speech text can duplicate numbers/operators alongside its visual math
  // text, so this parser normalizes those common paired representations.
  function cleanFunctionArgument(raw) {
    let value = String(raw || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/[−–—]/g, "-")
      .replace(/\bnegative\b/gi, "-")
      .replace(/\bpositive\b/gi, "+")
      .replace(/\bplus\b/gi, "+")
      .replace(/\bminus\b/gi, "-")
      .replace(/\btimes\b/gi, "*")
      .replace(/\s+/g, " ")
      .trim();

    // In Pearson's flattened accessible text, a spoken item and its visual
    // duplicate can appear as "4 4x" or "1 1".
    value = value.replace(/\b(\d+(?:\.\d+)?)\s+\1(?=\s*x\b)/gi, "$1");
    value = value.replace(/\b(\d+(?:\.\d+)?)\s+\1\b/g, "$1");
    value = value.replace(/\s+/g, "");
    value = value.replace(/\+\+/g, "+").replace(/--/g, "+").replace(/-\+/g, "-").replace(/\+-/g, "-");
    value = value.replace(/\*/g, "");
    return value;
  }

  function parseLinearFunctionArgument(raw) {
    const compact = cleanFunctionArgument(raw);
    if (!compact) throw new Error("The function input could not be read.");
    const terms = compact.match(/[+-]?[^+-]+/g) || [];
    const result = { x: 0, h: 0, c: 0 };
    for (let term of terms) {
      if (!term) continue;
      let sign = 1;
      if (term[0] === "-") { sign = -1; term = term.slice(1); }
      else if (term[0] === "+") term = term.slice(1);
      if (!term) continue;
      const variable = term.match(/^(?:(\d+(?:\.\d+)?))?(x|h)$/i);
      if (variable) {
        const coefficient = variable[1] ? Number(variable[1]) : 1;
        const key = variable[2].toLowerCase();
        result[key] += sign * coefficient;
        continue;
      }
      if (/^\d+(?:\.\d+)?$/.test(term)) {
        result.c += sign * Number(term);
        continue;
      }
      throw new Error(`Unsupported function input: ${raw}`);
    }
    return result;
  }

  function symbolicAdd(a, b, scale = 1) {
    const out = new Map(a);
    for (const [key, coefficient] of b) out.set(key, (out.get(key) || 0) + scale * coefficient);
    for (const [key, coefficient] of out) if (Math.abs(coefficient) < 1e-12) out.delete(key);
    return out;
  }

  function symbolicMultiply(a, b) {
    const out = new Map();
    for (const [keyA, coefficientA] of a) {
      const [ax, ah] = keyA.split(",").map(Number);
      for (const [keyB, coefficientB] of b) {
        const [bx, bh] = keyB.split(",").map(Number);
        const xPower = ax + bx;
        const hPower = ah + bh;
        if (xPower + hPower > 2) throw new Error("This function exercise requires polynomial expansion beyond degree 2.");
        const key = `${xPower},${hPower}`;
        out.set(key, (out.get(key) || 0) + coefficientA * coefficientB);
      }
    }
    for (const [key, coefficient] of out) if (Math.abs(coefficient) < 1e-12) out.delete(key);
    return out;
  }

  function symbolicScale(poly, scale) {
    const out = new Map();
    for (const [key, coefficient] of poly) {
      const value = coefficient * scale;
      if (Math.abs(value) >= 1e-12) out.set(key, value);
    }
    return out;
  }

  function formatSymbolicPolynomial(poly) {
    const entries = [...poly.entries()]
      .map(([key, coefficient]) => {
        const [xPower, hPower] = key.split(",").map(Number);
        return { xPower, hPower, coefficient };
      })
      .filter((term) => Math.abs(term.coefficient) >= 1e-12)
      .sort((a, b) => (b.xPower + b.hPower) - (a.xPower + a.hPower) || b.xPower - a.xPower || b.hPower - a.hPower);

    if (!entries.length) return "0";
    let result = "";
    for (const term of entries) {
      const negative = term.coefficient < 0;
      const magnitude = Math.abs(term.coefficient);
      let variables = "";
      if (term.xPower) variables += term.xPower === 1 ? "x" : `x^${term.xPower}`;
      if (term.hPower) variables += term.hPower === 1 ? "h" : `h^${term.hPower}`;
      const coefficientText = variables && Math.abs(magnitude - 1) < 1e-12 ? "" : formatNumber(magnitude);
      const body = `${coefficientText}${variables}` || formatNumber(magnitude);
      if (!result) result = `${negative ? "-" : ""}${body}`;
      else result += `${negative ? " - " : " + "}${body}`;
    }
    return result.replace(/x\^2/g, "x²").replace(/h\^2/g, "h²");
  }

  function evaluateQuadraticFunction(coefficients, argument, negate = false) {
    const linear = parseLinearFunctionArgument(argument);
    const input = new Map();
    if (Math.abs(linear.c) > 1e-12) input.set("0,0", linear.c);
    if (Math.abs(linear.x) > 1e-12) input.set("1,0", linear.x);
    if (Math.abs(linear.h) > 1e-12) input.set("0,1", linear.h);
    const square = symbolicMultiply(input, input);
    const [constant, linearCoefficient, quadraticCoefficient] = coefficients;
    let result = new Map([["0,0", constant || 0]]);
    result = symbolicAdd(result, symbolicScale(input, linearCoefficient || 0));
    result = symbolicAdd(result, symbolicScale(square, quadraticCoefficient || 0));
    if (negate) result = symbolicScale(result, -1);
    return formatSymbolicPolynomial(result);
  }

  function parseFunctionDefinition(source) {
    const spoken = String(source || "").match(/\bf\s+left\s+parenthesis\s+x\s+right\s+parenthesis\s+equals\s+([\s\S]*?)(?=\s+f\s*\(\s*x\s*\)\s*=)/i);
    if (spoken?.[1]) {
      const expression = spokenMathPartToExpression(spoken[1]);
      try {
        const coefficients = parseExpression(expression);
        if (coefficients.length <= 3) return { expression, coefficients };
      } catch { /* Try another function-definition representation. */ }
    }

    const simple = String(source || "").match(/\bf\s*\(\s*x\s*\)\s*(?:equals|=)\s*([0-9xX^²+*/().\s-]+?)(?=\s+\([a-h]\)|$)/i);
    if (simple?.[1]) {
      const expression = spokenMathPartToExpression(simple[1]);
      try {
        const coefficients = parseExpression(expression);
        if (coefficients.length <= 3) return { expression, coefficients };
      } catch { /* Not a supported polynomial. */ }
    }
    return null;
  }

  function extractFunctionSubparts(source) {
    const markers = [...String(source || "").matchAll(/\(([a-h])\)/gi)];
    const collected = new Map();
    for (let i = 0; i < markers.length; i++) {
      const label = markers[i][1].toLowerCase();
      const start = markers[i].index + markers[i][0].length;
      const end = i + 1 < markers.length ? markers[i + 1].index : String(source || "").length;
      const segment = String(source || "").slice(start, end);
      const matches = [...segment.matchAll(/f\s*\(\s*([^)]*?)\s*\)/gi)];
      if (!matches.length) continue;
      const match = matches[matches.length - 1];
      const argument = cleanFunctionArgument(match[1]);
      const negate = /^\s*(?:negative\b|[-−])\s*f\b/i.test(segment);
      const candidate = { label, argument, negate, segment: segment.slice(0, 160) };
      try {
        parseLinearFunctionArgument(argument);
        const list = collected.get(label) || [];
        list.push(candidate);
        collected.set(label, list);
      } catch { /* Ignore fragments that are not an input expression. */ }
    }
    const parts = [];
    for (const label of "abcdefgh") {
      const candidates = collected.get(label) || [];
      if (!candidates.length) continue;
      // Prefer a canonical-looking argument, and keep the earliest duplicate
      // only when all representations normalize to the same expression.
      const candidate = candidates.find((item) => !/\s/.test(item.argument)) || candidates[0];
      parts.push({ label, argument: candidate.argument, negate: candidate.negate });
    }
    return parts;
  }

  function solveFunctionEvaluations(text) {
    const source = String(text || "").replace(/[\u200b-\u200f\ufeff]/g, "");
    if (!/find\s+the\s+following\s+for\s+the\s+function/i.test(source)) return null;
    const definition = parseFunctionDefinition(source);
    if (!definition) return null;
    const parts = extractFunctionSubparts(source);
    if (parts.length < 2) return null;

    const results = [];
    for (const part of parts) {
      try {
        const value = evaluateQuadraticFunction(definition.coefficients, part.argument, part.negate);
        const inputLabel = part.negate ? `-f(x)` : `f(${part.argument})`;
        results.push({ label: part.label, input: inputLabel, answer: value });
      } catch {
        return null;
      }
    }
    if (results.length < 2) return null;
    const answer = results.map((item) => `(${item.label}) ${item.input} = ${item.answer}`).join("\n");
    const steps = [
      `Given f(x) = ${definition.expression}.`,
      "For each part, substitute the requested input everywhere x appears in the formula.",
      ...results.map((item) => `(${item.label}) ${item.input} = ${item.answer}`)
    ];
    return {
      ok: true,
      type: "Function evaluation and transformation",
      source: `f(x) = ${definition.expression}`,
      answer,
      steps,
      functionParts: results,
      fieldAnswers: Object.fromEntries(results.map((item) => [item.label, item.answer]))
    };
  }

  function solveSquareRootFunctionDomain(text) {
    const source = String(text || "").replace(/[\u200b-\u200f\ufeff]/g, " ");
    if (!/\b(?:find|determine|state|give)\s+(?:the\s+)?domain\b/i.test(source)) return null;

    // Pearson's accessible text expresses a radical as
    // "StartRoot 5 x minus 15 EndRoot". For a real-valued square root,
    // its radicand must be nonnegative. This version handles linear radicands.
    const rootMatch = source.match(/\bstartroot\s+([\s\S]*?)\s+\bendroot\b/i);
    if (!rootMatch) return null;

    const radicandText = spokenMathPartToExpression(rootMatch[1]);
    let radicand;
    try {
      radicand = parseExpression(radicandText);
    } catch {
      return {
        ok: false,
        type: "Square-root function domain",
        source: `f(x) = √(${radicandText})`,
        error: "The square root was detected, but its radicand could not be parsed."
      };
    }

    const constant = radicand[0] || 0;
    const linear = radicand[1] || 0;
    const higherDegree = radicand.slice(2).some((coefficient) => Math.abs(coefficient) > 1e-12);
    if (higherDegree) {
      return {
        ok: false,
        type: "Square-root function domain",
        source: `f(x) = √(${radicandText})`,
        error: "The square-root domain solver currently supports linear radicands only."
      };
    }

    let answer;
    let condition;
    let steps;
    if (Math.abs(linear) < 1e-12) {
      if (constant >= -1e-12) {
        answer = "(-∞, ∞)";
        condition = `${formatNumber(constant)} ≥ 0, which is always true.`;
      } else {
        answer = "∅";
        condition = `${formatNumber(constant)} < 0, so the square root is not real for any x.`;
      }
      steps = [
        "For a real square root, the radicand must be greater than or equal to zero.",
        `Check the radicand: ${condition}`,
        `Domain: ${answer}.`
      ];
    } else {
      const boundary = -constant / linear;
      if (!Number.isFinite(boundary)) {
        return {
          ok: false,
          type: "Square-root function domain",
          source: `f(x) = √(${radicandText})`,
          error: "The boundary value could not be calculated reliably."
        };
      }
      const boundaryText = formatNumber(boundary);
      const sign = linear > 0 ? "≥" : "≤";
      answer = linear > 0 ? `[${boundaryText}, ∞)` : `(-∞, ${boundaryText}]`;
      condition = `${radicandText} ≥ 0`;
      steps = [
        "For a real square root, the expression under the radical must be greater than or equal to zero.",
        `Set the radicand greater than or equal to zero: ${condition}.`,
        `Solve the inequality to get x ${sign} ${boundaryText}.`,
        `Write the endpoint with a bracket because the square root is defined when the radicand equals zero: ${answer}.`
      ];
    }

    return {
      ok: true,
      type: "Square-root function domain",
      source: `f(x) = √(${radicandText})`,
      answer,
      domain: answer,
      fieldAnswers: { domain: answer },
      steps
    };
  }

  function solveRationalFunctionDomain(text) {
    const source = String(text || "").replace(/[\u200b-\u200f\ufeff]/g, " ");
    if (!/\b(?:find|determine|state|give)\s+(?:the\s+)?domain\b/i.test(source)) return null;

    // Pearson's accessible text represents a fraction as:
    // "StartFraction x Over x squared minus 400 EndFraction".
    // Keep the numerator and denominator separate: domain restrictions come
    // from zeros of the original denominator, even if factors could cancel.
    const fractionMatch = source.match(/\bstartfraction\s+(.+?)\s+\bover\b\s+(.+?)\s+\bendfraction\b/i);
    if (!fractionMatch) return null;

    const numeratorText = spokenMathPartToExpression(fractionMatch[1]);
    const denominatorText = spokenMathPartToExpression(fractionMatch[2]);
    let numerator;
    let denominator;
    try {
      numerator = parseExpression(numeratorText);
      denominator = parseExpression(denominatorText);
    } catch {
      return {
        ok: false,
        type: "Rational-function domain",
        source: `(${numeratorText}) / (${denominatorText})`,
        error: "The fraction was detected, but its denominator could not be parsed. Check the polynomial notation; this version supports denominators through degree 3."
      };
    }

    if (denominator.length === 1 && Math.abs(denominator[0]) < 1e-12) {
      return {
        ok: false,
        type: "Rational-function domain",
        source: `(${numeratorText}) / (${denominatorText})`,
        error: "The denominator is zero for every x-value, so this is not defined anywhere."
      };
    }

    // Coefficients are stored in ascending order: [constant, x, x^2, x^3].
    let excluded = [];
    try {
      excluded = realPolynomialRoots(denominator);
    } catch {
      return {
        ok: false,
        type: "Rational-function domain",
        source: `(${numeratorText}) / (${denominatorText})`,
        error: "The denominator was parsed, but its real zeros could not be determined reliably. This version supports polynomial denominators through degree 3."
      };
    }
    excluded = [...new Set(excluded.map((value) => Math.abs(value) < 1e-10 ? 0 : Number(value.toFixed(10))))]
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    const intervalParts = [];
    const endpoints = [-Infinity, ...excluded, Infinity];
    for (let i = 0; i < endpoints.length - 1; i += 1) {
      const left = endpoints[i] === -Infinity ? "-∞" : formatNumber(endpoints[i]);
      const right = endpoints[i + 1] === Infinity ? "∞" : formatNumber(endpoints[i + 1]);
      intervalParts.push(`(${left}, ${right})`);
    }
    const answer = intervalParts.join(" ∪ ");
    const excludedText = excluded.length ? excluded.map((value) => `x = ${formatNumber(value)}`).join(", ") : "none";
    const sourceDisplay = `g(x) = (${numeratorText}) / (${denominatorText})`;
    const steps = [
      `Identify the denominator: ${denominatorText}.`,
      "The function is undefined wherever its denominator equals zero.",
      ...(excluded.length
        ? [`Solve ${denominatorText} = 0 to get ${excludedText}.`, `Exclude those values from the real numbers: ${answer}.`]
        : ["The denominator has no real zeros, so there are no real inputs to exclude.", `The domain is all real numbers: ${answer}.`])
    ];

    return {
      ok: true,
      type: "Rational-function domain",
      source: sourceDisplay,
      answer,
      domain: answer,
      excludedValues: excluded,
      fieldAnswers: { domain: answer },
      steps
    };
  }

  function parseNamedFunctionDefinition(source, name) {
    const escapedName = name;
    const nextDefinition = "(?=\\s+\\b[fg]\\s+left\\s+parenthesis\\s+x\\s+right\\s+parenthesis\\s+equals|\\s+\\b[fg]\\s*\\(\\s*x\\s*\\)\\s*(?:equals|=)|$)";
    const spokenPattern = new RegExp(
      "\\b" + escapedName + "\\s+left\\s+parenthesis\\s+x\\s+right\\s+parenthesis\\s+equals\\s+([\\s\\S]*?)" + nextDefinition,
      "i"
    );
    let match = String(source || "").match(spokenPattern);
    if (match?.[1]) {
      const expression = spokenMathPartToExpression(match[1]);
      try {
        const coefficients = trimPoly(parseExpression(expression));
        if (coefficients.length <= 4) return { expression, coefficients };
      } catch { /* Try a plain f(x)=... representation below. */ }
    }

    const simplePattern = new RegExp(
      "\\b" + escapedName + "\\s*\\(\\s*x\\s*\\)\\s*(?:equals|=)\\s*([^;\\n]+)",
      "i"
    );
    match = String(source || "").match(simplePattern);
    if (match?.[1]) {
      const raw = match[1].trim();
      // Avoid misreading a flattened accessibility fallback such as "8x2"
      // as 16x. Prefer the spoken "8 x squared" representation when available.
      if (!/x\s*\d+\b/i.test(raw)) {
        const expression = spokenMathPartToExpression(raw);
        try {
          const coefficients = trimPoly(parseExpression(expression));
          if (coefficients.length <= 4) return { expression, coefficients };
        } catch { /* Not a supported polynomial definition. */ }
      }
    }
    return null;
  }

  function normalizeFunctionOperationText(source) {
    return String(source || "")
      .replace(/[\u200b-\u200f\ufeff]/g, "")
      .replace(/\bstartfraction\b|\bendfraction\b/gi, " ")
      .replace(/\bleft\s+parenthesis\b/gi, "(")
      .replace(/\bright\s+parenthesis\b/gi, ")")
      .replace(/\bplus\b/gi, "+")
      .replace(/\bminus\b/gi, "-")
      .replace(/\b(?:times|multiplied\s+by|dot)\b/gi, "*")
      .replace(/\b(?:divided\s+by|over)\b/gi, "/")
      .replace(/[×·⋅•]/g, "*")
      .replace(/[−–—]/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }

  function findRequestedFunctionOperation(source) {
    const normalized = normalizeFunctionOperationText(source);
    let match = normalized.match(/\(\s*([fg])\s*([+\-*/])\s*([fg])\s*\)\s*\(\s*([^)]*?)\s*\)/i);
    if (!match) {
      match = normalized.match(/\b([fg])\s*([+\-*/])\s*([fg])\s*\(\s*([^)]*?)\s*\)/i);
    }
    if (!match) {
      match = normalized.match(/\b([fg])\s*([+\-*/])\s*([fg])\b/i);
    }
    if (!match) return null;
    return {
      numeratorName: match[1].toLowerCase(),
      operator: match[2],
      denominatorName: match[3].toLowerCase(),
      argument: typeof match[4] === "string" ? match[4].trim() : ""
    };
  }

  function formatPolynomialExpression(coefficients) {
    const poly = trimPoly(coefficients || [0]);
    const terms = [];
    for (let power = poly.length - 1; power >= 0; power -= 1) {
      const coefficient = poly[power] || 0;
      if (Math.abs(coefficient) < 1e-12) continue;
      const magnitude = Math.abs(coefficient);
      let body;
      if (power === 0) {
        body = formatNumber(magnitude);
      } else {
        const coefficientText = Math.abs(magnitude - 1) < 1e-12 ? "" : formatNumber(magnitude);
        body = `${coefficientText}x${power >= 2 ? `^${power}` : ""}`;
      }
      if (!terms.length) terms.push(coefficient < 0 ? `-${body}` : body);
      else terms.push(coefficient < 0 ? `- ${body}` : `+ ${body}`);
    }
    return terms.join(" ") || "0";
  }

  function evaluatePolynomial(coefficients, x) {
    let value = 0;
    for (let i = coefficients.length - 1; i >= 0; i -= 1) value = value * x + coefficients[i];
    return value;
  }

  function parseOperationArgument(argument) {
    const cleaned = String(argument || "").trim();
    if (!cleaned || /^x$/i.test(cleaned)) return { isVariable: true, value: null };
    const parsed = parseExpression(spokenMathPartToExpression(cleaned));
    if (parsed.length !== 1 || !Number.isFinite(parsed[0])) {
      throw new Error(`The requested input value "${cleaned}" is not a supported number.`);
    }
    return { isVariable: false, value: parsed[0] };
  }

  function solveFunctionOperations(text, scanContext = {}) {
    const source = String(text || "").replace(/[\u200b-\u200f\ufeff]/g, "");
    if (!/for\s+the\s+given\s+functions?\s+f\s+and\s+g/i.test(source) ||
        !/complete\s+parts?\s*\(?\s*a\s*\)?\s*[-–]\s*\(?\s*h\s*\)?/i.test(source)) return null;

    const f = parseNamedFunctionDefinition(source, "f");
    const g = parseNamedFunctionDefinition(source, "g");
    if (!f || !g) {
      return {
        ok: false,
        type: "Function operations",
        error: "The scanner recognized a two-function exercise, but could not parse both function definitions. The accessible function text may be incomplete."
      };
    }

    const activeSubpartText = String(scanContext.activeSubpartText || "");
    let requested = findRequestedFunctionOperation(activeSubpartText) || findRequestedFunctionOperation(source);
    const activePartNumber = Number.isInteger(scanContext.activePartNumber) ? scanContext.activePartNumber : null;
    const partLetters = "abcdefgh";
    const partKey = activePartNumber && activePartNumber >= 1 && activePartNumber <= 8
      ? partLetters[activePartNumber - 1]
      : "";

    if (!requested && activePartNumber && activePartNumber <= 4) {
      const defaults = [
        { numeratorName: "f", operator: "+", denominatorName: "g", argument: "x" },
        { numeratorName: "f", operator: "-", denominatorName: "g", argument: "x" },
        { numeratorName: "f", operator: "*", denominatorName: "g", argument: "x" },
        { numeratorName: "f", operator: "/", denominatorName: "g", argument: "x" }
      ];
      requested = defaults[activePartNumber - 1];
    }

    if (!requested) {
      return {
        ok: false,
        type: "Function operations",
        error: "I found f(x) and g(x), but the active subpart instruction was not detected. The scanner needs the current part prompt, such as (f+g)(x), before it can choose an operation safely."
      };
    }

    const first = requested.numeratorName === "f" ? f : g;
    const second = requested.denominatorName === "f" ? f : g;
    const operationName = { "+": "sum", "-": "difference", "*": "product", "/": "quotient" }[requested.operator];
    if (!operationName) return null;

    const domainRequested = Boolean(activeSubpartText) &&
      /\b(?:what\s+is|find|determine)\s+(?:the\s+)?domain\b/i.test(activeSubpartText) &&
      /\b[fg]\s*[+\-*/]\s*[fg]\b/i.test(normalizeFunctionOperationText(activeSubpartText));
    const argument = parseOperationArgument(requested.argument);
    let expression;
    let answer;
    let domain = "(-∞, ∞)";
    const steps = [
      `Given f(x) = ${f.expression} and g(x) = ${g.expression}.`,
      `Requested operation: (${requested.numeratorName} ${requested.operator} ${requested.denominatorName})(${argument.isVariable ? "x" : formatNumber(argument.value)}).`
    ];

    if (requested.operator === "+") {
      const result = addPoly(first.coefficients, second.coefficients);
      expression = formatPolynomialExpression(result);
    } else if (requested.operator === "-") {
      const result = addPoly(first.coefficients, second.coefficients, -1);
      expression = formatPolynomialExpression(result);
    } else if (requested.operator === "*") {
      try {
        expression = formatPolynomialExpression(multiplyPoly(first.coefficients, second.coefficients));
      } catch (error) {
        return { ok: false, type: "Function operations", error: String(error?.message || error) };
      }
    } else {
      if (trimPoly(second.coefficients).length === 1 && Math.abs(second.coefficients[0]) < 1e-12) {
        domain = "∅";
      } else {
        const denominatorRoots = realPolynomialRoots(second.coefficients);
        domain = formatIntervalDomain(denominatorRoots);
      }
      expression = `(${formatPolynomialExpression(first.coefficients)})/(${formatPolynomialExpression(second.coefficients)})`;
    }

    if (argument.isVariable) {
      answer = expression;
      steps.push(`Simplified expression: ${answer}.`);
      if (requested.operator === "/") steps.push(`Domain restriction: ${domain}.`);
      else steps.push(`Both input functions are polynomials, so the domain is all real numbers: ${domain}.`);
    } else {
      const firstValue = evaluatePolynomial(first.coefficients, argument.value);
      const secondValue = evaluatePolynomial(second.coefficients, argument.value);
      let value;
      if (requested.operator === "+") value = firstValue + secondValue;
      else if (requested.operator === "-") value = firstValue - secondValue;
      else if (requested.operator === "*") value = firstValue * secondValue;
      else {
        if (Math.abs(secondValue) < 1e-12) {
          return { ok: false, type: "Function operations", error: `The denominator is zero at x = ${formatNumber(argument.value)}, so this quotient is undefined there.` };
        }
        value = firstValue / secondValue;
      }
      answer = formatNumber(value);
      steps.push(`f(${formatNumber(argument.value)}) = ${formatNumber(firstValue)}.`);
      steps.push(`g(${formatNumber(argument.value)}) = ${formatNumber(secondValue)}.`);
      steps.push(`Result: ${answer}.`);
    }

    const result = {
      ok: true,
      type: "Function operations",
      source: `(${requested.numeratorName} ${requested.operator} ${requested.denominatorName})(${argument.isVariable ? "x" : formatNumber(argument.value)})`,
      answer,
      domain,
      steps
    };
    if (domainRequested) {
      result.answer = domain;
      result.domain = domain;
      result.fieldAnswers = { domain };
    } else if (partKey) {
      result.fieldAnswers = { [partKey]: answer, domain };
    }
    return result;
  }

  function solveText(text, multipleChoiceGroups = [], scanContext = {}) {
    const functionEvaluationResult = solveFunctionEvaluations(text);
    if (functionEvaluationResult) return functionEvaluationResult;
    const functionOperationsResult = solveFunctionOperations(text, scanContext);
    if (functionOperationsResult) return functionOperationsResult;
    const relationResult = solveRelationDomainRange(text, multipleChoiceGroups);
    if (relationResult) return relationResult;
    const functionResult = solveFunctionDefinition(text, multipleChoiceGroups);
    if (functionResult) return functionResult;
    const squareRootDomainResult = solveSquareRootFunctionDomain(text);
    if (squareRootDomainResult) return squareRootDomainResult;
    const rationalDomainResult = solveRationalFunctionDomain(text);
    if (rationalDomainResult) return rationalDomainResult;

    const candidate = tryExtract(text);
    if (!candidate) {
      return { ok: false, type: "Unsupported", error: "I couldn't identify a supported arithmetic expression or single-variable equation. This version supports arithmetic, linear equations, and real-root quadratic equations in x." };
    }

    if (candidate.kind === "expression") {
      if (candidate.poly.length > 1) {
        return { ok: false, type: "Unsupported", error: "This looks like an expression containing x, not a numeric expression or equation to solve." };
      }
      const answer = formatNumber(candidate.poly[0] || 0);
      return {
        ok: true, type: "Arithmetic", source: candidate.source, answer,
        steps: [`Expression identified: ${candidate.source}`, "Apply order of operations (parentheses, exponents, multiplication/division, then addition/subtraction).", `Result: ${answer}`]
      };
    }

    const difference = addPoly(candidate.left, candidate.right, -1);
    if (Math.abs(difference[3] || 0) > 1e-12) {
      return { ok: false, type: "Unsupported", source: candidate.source, error: "Cubic expressions can be parsed for domain questions, but solving cubic equations is not yet supported." };
    }
    const c = difference[0] || 0;
    const b = difference[1] || 0;
    const a = difference[2] || 0;

    if (Math.abs(a) < 1e-12 && Math.abs(b) < 1e-12) {
      return { ok: false, type: "Equation", source: candidate.source, error: Math.abs(c) < 1e-12 ? "This equation has infinitely many solutions." : "This equation has no solution." };
    }

    if (Math.abs(a) < 1e-12) {
      const answer = formatNumber(-c / b);
      const simplified = `${formatNumber(b)}x ${c < 0 ? "-" : "+"} ${formatNumber(Math.abs(c))} = 0`;
      return {
        ok: true, type: "Linear equation", source: candidate.source, answer,
        steps: [`Start with: ${candidate.source}`, `Move everything to one side: ${simplified}`, `Subtract ${formatNumber(c)} from both sides, then divide by ${formatNumber(b)}.`, `x = ${answer}`]
      };
    }

    const discriminant = b * b - 4 * a * c;
    if (discriminant < -1e-12) {
      return { ok: false, type: "Quadratic equation", source: candidate.source, error: "This quadratic has no real solutions. Complex-number answers are not supported yet." };
    }
    const root = Math.sqrt(Math.max(0, discriminant));
    const roots = Math.abs(root) < 1e-12 ? [-b / (2 * a)] : [(-b - root) / (2 * a), (-b + root) / (2 * a)];
    const answers = roots.map(formatNumber);
    const answer = answers.join(", ");
    return {
      ok: true, type: "Quadratic equation", source: candidate.source, answer,
      steps: [
        `Start with: ${candidate.source}`,
        `Write in standard form: ${formatNumber(a)}x² + ${formatNumber(b)}x + ${formatNumber(c)} = 0`,
        `Use the quadratic formula: x = (−b ± √(b² − 4ac)) / (2a).`,
        `Discriminant: ${formatNumber(discriminant)}.`,
        `Real solution${roots.length > 1 ? "s" : ""}: ${answers.map((value) => `x = ${value}`).join("; ")}.`
      ]
    };
  }

  global.PearsonMathSolver = { solveText };
})(globalThis);
