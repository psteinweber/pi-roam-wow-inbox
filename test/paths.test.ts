// Which words of a text name a file.
import assert from "node:assert/strict";
import { it } from "node:test";
import { fullPath, isPicture, nameOf, pathOfAddress, pathOfCode } from "../paths.ts";
import { typeOf } from "../picture-load.ts";

it("reads a path in backticks, and leaves code alone", () => {
	for (const path of [
		"/tmp/x/options.png",
		"~/shots/a.webp",
		"out/report.pdf",
		"./a.png",
		"../b/c.txt",
		"C:\\a\\b.png",
	])
		assert.equal(pathOfCode(path), path);
	assert.equal(pathOfCode("/work/app.ts:12"), "/work/app.ts");
	assert.equal(pathOfCode("file:///tmp/a%20b.png"), "/tmp/a b.png");
	for (const code of [
		"npm test",
		"a.png",
		"origin/main",
		"@scope/name",
		"https://example.com/a.png",
		"//example.com/a.png",
		"\\\\host\\share\\a.png",
		"data:image/png;base64,AA",
		"/tmp/",
		"/",
		"a/b(c).ts",
		"x = /a/",
	])
		assert.equal(pathOfCode(code), undefined, code);
});

it("takes no other machine's address for a file", () => {
	assert.equal(pathOfAddress("/tmp/a%20b.png"), "/tmp/a b.png");
	for (const address of [
		"https://example.com/a.png",
		"HTTP://example.com/a.png",
		"//example.com/a.png",
		"/%2Fexample.com/a.png",
		"\\\\host\\a.png",
		"file://host/a.png",
		"javascript:alert(1)",
		"data:image/svg+xml,x",
		"blob:x",
		"#a",
		"/a%00.png",
		"",
	])
		assert.equal(pathOfAddress(address), undefined, address);
});

it("reads a path where the conversation works", () => {
	assert.equal(fullPath("/a/../b.png", undefined, undefined), "/b.png");
	assert.equal(fullPath("out/b.png", "/work", "/home/me"), "/work/out/b.png");
	assert.equal(fullPath("out/b.png", undefined, "/home/me"), "/home/me/out/b.png");
	assert.equal(fullPath("~/b.png", "/work", "/home/me"), "/home/me/b.png");
	assert.equal(fullPath("~ann/b.png", "/work", "/home/me"), undefined);
	assert.equal(fullPath("b.png", undefined, undefined), undefined);
	assert.equal(nameOf("/tmp/x/a.png"), "a.png");
});

it("knows a picture by its name and by its bytes, and no SVG", () => {
	for (const name of ["/a.png", "/a.JPG", "/a.jpeg", "/a.gif", "/a.webp"]) assert.ok(isPicture(name), name);
	for (const name of ["/a.svg", "/a.png.html", "/.png", "/png", "/a.avif"]) assert.ok(!isPicture(name), name);
	const of = (text: string) => typeOf(Uint8Array.from(text, (char) => char.charCodeAt(0)));
	assert.equal(of("\x89PNG\r\n\x1a\nxx"), "image/png");
	assert.equal(of("\xff\xd8\xff\xe0"), "image/jpeg");
	assert.equal(of("GIF89a"), "image/gif");
	assert.equal(of("RIFF1234WEBPVP8 "), "image/webp");
	for (const text of ["", "<svg xmlns=", "<!doctype html>", "RIFF1234WAVE"]) assert.equal(of(text), undefined);
});
