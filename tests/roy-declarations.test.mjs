import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// Macros are standalone scripts with no exports: take the helpers out of the source.
const source = fs.readFileSync(new URL("../macros/characters/roy-declarations.js", import.meta.url), "utf8");
const pick = pattern => {
  const match = source.match(pattern);
  assert.ok(match, `not found in the macro: ${pattern}`);
  return match[0];
};
const code = [
  pick(/const MOVE = .*;/),
  pick(/const MOVE_FILLER = .*;/),
  pick(/function moveWords\(move\) \{[\s\S]*?\n\}/),
  pick(/function moveNames\(text\) \{[\s\S]*?\n\}/),
  pick(/function sameMove\(a, b\) \{[\s\S]*?\n\}/),
  pick(/function moveProblem\(move, usedMoves, restedWords\) \{[\s\S]*?\n\}/),
  pick(/function openerOf\(say\) \{[\s\S]*?\n\}/)
].join("\n");
const { moveNames, sameMove, moveProblem, openerOf } = new Function(`${code}\nreturn { moveNames, sameMove, moveProblem, openerOf };`)();

test("moveNames finds the moves he shouts", () => {
  assert.deepEqual(moveNames("Feel my faith! GRAND SLAM OF DESTINY! And then HOLY ART."), ["GRAND SLAM OF DESTINY", "HOLY ART"].filter(m => m.length >= 8));
  assert.deepEqual(moveNames("No moves here."), []);
});

test("sameMove catches a reused move in other words", () => {
  assert.ok(sameMove("GRAND SLAM OF DESTINY", "GRAND SLAM OF DESTINY"));
  assert.ok(sameMove("GRAND SLAM OF DESTINY", "DESTINY'S GRAND SLAM"));
  assert.ok(sameMove("GRAND SLAM OF DESTINY", "THE GRAND SLAM OF DESTINY"));
  assert.ok(sameMove("DIVINE MIRACLE OF THE PURE FLAME", "PURE FLAME DIVINE MIRACLE"));
  assert.ok(!sameMove("GRAND SLAM OF DESTINY", "GRAND SHIELD OF MERCY"));
  assert.ok(!sameMove("HOLY CRUSHER STRIKE", "HOLY LIGHT BARRIER"));
  assert.ok(!sameMove("OF THE", "OF THE"));
});

test("moveProblem sends back repeats and resting words, at any length", () => {
  const used = ["GRAND SLAM OF DESTINY"];
  const rested = ["ULTIMATE"];
  assert.equal(moveProblem("HALO HAMMER", used, rested), null);
  assert.match(moveProblem("DESTINY'S GRAND SLAM", used, rested), /already used/);
  assert.equal(moveProblem("STAR-CRUSHING EXECUTION OF ABSOLUTE RIGHTEOUSNESS", used, rested), null);
  assert.match(moveProblem("HAMMER OF RETRIBUTION", used, ["RETRIBUTION"]), /uses RETRIBUTION/);
  // Small words like OF and THE never rest.
  assert.equal(moveProblem("SHIELD OF THE DAWN", used, ["OF", "THE"]), null);
  assert.match(moveProblem("ULTIMATE MERCY", used, rested), /uses ULTIMATE, which he used in a move just now/);
  // Once a word has rested, it's allowed again.
  assert.equal(moveProblem("ULTIMATE MERCY", used, []), null);
});

test("openerOf takes the first two words of what he says", () => {
  assert.equal(openerOf("Let the pure light burn! HALO HAMMER!"), "let the");
  assert.equal(openerOf("“Feel, the”—holy fire!"), "feel the");
  assert.equal(openerOf(""), "");
});

const saga = new Function([
  pick(/const SAGA_VOLUMES = .*;/),
  pick(/const SAGA_CHAPTERS = .*;/),
  pick(/const NUMBER_WORDS = \[[\s\S]*?\];/),
  pick(/function sagaRefs\(text\) \{[\s\S]*?\n\}/),
  pick(/function nextSagaRef\(used, random = Math\.random\) \{[\s\S]*?\n\}/),
  "return { sagaRefs, nextSagaRef, SAGA_VOLUMES, SAGA_CHAPTERS };"
].join("\n"))();

test("sagaRefs reads Victor's Saga citations in words or digits", () => {
  assert.deepEqual(saga.sagaRefs("As Victor Belmont recorded in Volume Seven, Chapter Two, the true hunter never retreats!"), ["7:2"]);
  assert.deepEqual(saga.sagaRefs("volume 20 chapter 19, and Volume Three: Ch. Eleven"), ["20:19", "3:11"]);
  assert.deepEqual(saga.sagaRefs("No scripture here, nor a Volume of anything."), []);
});

test("nextSagaRef never repeats until all 380 are used", () => {
  assert.equal(saga.SAGA_VOLUMES * saga.SAGA_CHAPTERS, 380);
  const used = [];
  for (let i = 0; i < 380; i++) {
    const ref = saga.nextSagaRef(used);
    const key = `${ref.volume}:${ref.chapter}`;
    assert.ok(!used.includes(key), `repeated ${key}`);
    assert.ok(ref.volume >= 1 && ref.volume <= 20 && ref.chapter >= 1 && ref.chapter <= 19);
    used.push(key);
  }
  assert.equal(saga.nextSagaRef(used), null);
});

const extra = new Function([
  pick(/function joinSpoken\(typed, spoken\) \{[\s\S]*?\n\}/),
  pick(/function speechError\(code\) \{[\s\S]*?\n\}/),
  pick(/const ROLL_PAGES = .*;/),
  pick(/function rollPages\(rolls, layout\) \{[\s\S]*?\n\}/),
  "return { joinSpoken, speechError, rollPages, ROLL_PAGES };"
].join("\n"))();

test("joinSpoken adds spoken words after what was typed", () => {
  assert.equal(extra.joinSpoken("", "holding the bridge against an ogre"), "Holding the bridge against an ogre");
  assert.equal(extra.joinSpoken("Ogre on the bridge,", " Maeve is casting "), "Ogre on the bridge, Maeve is casting");
  assert.equal(extra.joinSpoken("Typed", ""), "Typed");
});

test("speechError explains a blocked microphone and unknown errors", () => {
  assert.match(extra.speechError("not-allowed"), /blocked for this site/);
  assert.match(extra.speechError("no-speech"), /Didn't hear anything/);
  assert.equal(extra.speechError("weird"), "Listening stopped (weird).");
});

test("rollPages lays the rolls out on three pages", () => {
  const rolls = [
    ...Array.from({ length: 18 }, (_, i) => ({ group: "Class checks", label: `K${i}` })),
    { group: "Combat", label: "Mace" },
    { group: "Checks", label: "Fortitude" },
    { group: "Features", label: "Cover I", feature: true },
    { group: "Spells & items", label: "Banish" }
  ];
  const pages = extra.rollPages(rolls, extra.ROLL_PAGES);
  assert.deepEqual(pages.map(p => `${p.title}: ${p.groups.map(g => g.rolls.length).join("+")}`), ["Combat, Checks & Features: 1+1+1", "Spells & items: 1", "Class checks: 18"]);
  // An empty group drops out of its page's title; a page with nothing drops out.
  assert.deepEqual(extra.rollPages([{ group: "Checks", label: "Fortitude" }], extra.ROLL_PAGES).map(p => p.title), ["Checks"]);
  assert.deepEqual(extra.rollPages([], extra.ROLL_PAGES), []);
});

test("WRIST spots a wrist grip in a stage direction", () => {
  const WRIST = new Function(`${pick(/const WRIST = .*;/)}\nreturn WRIST;`)();
  assert.ok(WRIST.test("Grips his right wrist and grins."));
  assert.ok(WRIST.test("Both wrists crossed in an X."));
  assert.ok(!WRIST.test("Twists his torso, fingers splayed over his face."));
});

test("POSE_STYLES gives Roy many poses", () => {
  const poses = new Function(`${pick(/const POSE_STYLES = \[[\s\S]*?\];/)}\nreturn POSE_STYLES;`)();
  assert.ok(poses.length >= 10);
  assert.ok(poses.every(pose => !/wrist|flail/i.test(pose)));
});

test("PARENTS spots his mother and father but not his grandfather", () => {
  const PARENTS = new Function(`${pick(/const PARENTS = .*;/)}\nreturn PARENTS;`)();
  for (const line of ["My pa always said so!", "Mother would weep!", "My folks think this is nonsense.", "As Dad taught me"]) assert.ok(PARENTS.test(line), line);
  for (const line of ["As Grandfather Victor recorded", "My grandmother's stew!", "The papal guard", "Mama's"]) assert.equal(PARENTS.test(line), line === "Mama's", line);
});
