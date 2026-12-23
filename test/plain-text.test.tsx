// Markdown's characters go; what only looks like Markdown stays.
import assert from "node:assert/strict";
import { it } from "node:test";
import { plainText } from "../rich-text.tsx";

it("takes Markdown's characters out", () => {
	assert.equal(plainText("**Bold** and `code` in [a link](https://example.com)"), "Bold and code in a link");
	assert.equal(plainText("## Title\n```sh\nnpm test\n```"), "Title\n\nnpm test");
	for (const kept of ["2 * 3 * 4", "snake_case_name", "a * b", "Urgent: x"]) assert.equal(plainText(kept), kept);
});
