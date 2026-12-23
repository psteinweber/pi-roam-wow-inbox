// Only the exact prefix at the start marks a question as urgent.
import assert from "node:assert/strict";
import { it } from "node:test";
import { besideLabel, isUrgent } from "../urgent.ts";

it("takes the exact prefix only", () => {
	assert.equal(isUrgent("Urgent: Payments stopped."), true);
	for (const why of ["", "urgent: x", "Urgent:x", " Urgent: x", "Not Urgent: x"])
		assert.equal(isUrgent(why), false, why);
});

it("leaves out the prefix beside the label, once and nothing else", () => {
	assert.equal(besideLabel("Urgent: Urgent: Payments stopped."), "Urgent: Payments stopped.");
	for (const why of ["", "It can wait.", "Not Urgent: x"]) assert.equal(besideLabel(why), why);
});
