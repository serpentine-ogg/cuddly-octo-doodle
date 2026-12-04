const assert = require("node:assert/strict");

require("../extension/solver.js");
const solver = globalThis.PearsonMathSolver;

const stem = [
  "For the given functions f and g, complete parts (a)-(h). For parts (a)-(d), also find the domain.",
  "f left parenthesis x right parenthesis equals x minus 5",
  "f(x)=x−5;",
  "g left parenthesis x right parenthesis equals 8 x squared",
  "g(x)=8x2"
].join("\n");

function solve(activePrompt, activePartNumber) {
  return solver.solveText(
    `${stem}\n${activePrompt}`,
    [],
    { activePartNumber, activeSubpartText: activePrompt }
  );
}

assert.equal(solve("Find (f+g)(x).", 1).answer, "8x^2 + x - 5");
assert.equal(solve("Find (f+g)(x).", 1).domain, "(-∞, ∞)");
assert.equal(solve("Find (f-g)(x).", 2).answer, "-8x^2 + x - 5");
assert.equal(solve("Find (f-g)(x).", 2).domain, "(-∞, ∞)");
assert.equal(solve("Find (f·g)(x).", 3).answer, "8x^3 - 40x^2");
assert.equal(solve("Find (f/g)(x).", 4).answer, "(x - 5)/(8x^2)");
assert.equal(solve("What is the domain of f/g?", 4).answer, "(-∞, 0) ∪ (0, ∞)");
assert.equal(solve("What is the domain of f/g?", 4).fieldAnswers.domain, "(-∞, 0) ∪ (0, ∞)");

const reportScenario = solver.solveText(stem, [], {
  activePartNumber: 2,
  activeSubpartText: ""
});
assert.equal(reportScenario.fieldAnswers.b, "-8x^2 + x - 5");
assert.equal(reportScenario.fieldAnswers.domain, "(-∞, ∞)");
assert.equal(solve("Find (f+g)(4).", 5).answer, "127");
assert.equal(solve("Find (f-g)(3).", 6).answer, "-74");
assert.equal(solve("Find (f·g)(2).", 7).answer, "-96");
assert.equal(solve("Find (f/g)(1).", 8).answer, "-0.5");

const missingPart = solver.solveText(stem, [], {});
assert.equal(missingPart.ok, false);
assert.equal(missingPart.type, "Function operations");

process.stdout.write("Function operations regression tests passed.\n");
