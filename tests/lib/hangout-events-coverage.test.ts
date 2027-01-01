import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The timeline only works if every hangout action writes to it. This reads the action files and
// fails for any exported action that never reaches the log, so a new action cannot slip through.

const FILES = ["hangouts", "carpools", "costs", "hangout-transit"];
/** Calls that reach the log: the helpers, plus functions that log on the action's behalf. */
const LOGGING = [
  "logHangoutEvent(",
  "logAvailabilitySave(",
  "saveHangoutCover(",
  "applyAttendance(",
  "commitEventEdit(",
];
/** Deliberately not on a hangout's timeline. */
const EXEMPT: Record<string, string> = {
  recomputeRoutesAction: "changes nothing anyone chose",
};

function actions(file: string) {
  const source = readFileSync(join(__dirname, "../../src/app/actions", `${file}.ts`), "utf8");
  return source
    .split(/^export async function /m)
    .slice(1)
    .map((chunk) => ({ name: chunk.slice(0, chunk.indexOf("(")), body: chunk }))
    .filter(({ name }) => name.endsWith("Action"));
}

describe("hangout timeline coverage", () => {
  it("finds the actions it is meant to check", () => {
    const names = FILES.flatMap(actions).map((a) => a.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "createHangoutAction",
        "offerCarAction",
        "addCostAction",
        "setTransitAction",
      ])
    );
    expect(names.length).toBeGreaterThan(20);
  });

  for (const file of FILES) {
    for (const { name, body } of actions(file)) {
      it(`${name} writes a timeline entry`, () => {
        if (EXEMPT[name]) return;
        expect(LOGGING.some((call) => body.includes(call))).toBe(true);
      });
    }
  }
});
