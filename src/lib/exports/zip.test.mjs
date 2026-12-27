import test from "node:test";
import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import { createZip } from "./zip.ts";

test("creates a readable ZIP archive with UTF-8 filenames and contents", () => {
  const archive = createZip([
    { path: "README.md", content: "# Project handoff" },
    { path: "docs/AGENT_INSTRUCTIONS.md", content: "Use approved scope only." },
  ]);
  assert.equal(archive.readUInt32LE(0), 0x04034b50);
  assert.equal(archive.readUInt16LE(6), 0x0800);
  assert.equal(archive.readUInt16LE(8), 8);
  const nameLength = archive.readUInt16LE(26);
  const extraLength = archive.readUInt16LE(28);
  const compressedSize = archive.readUInt32LE(18);
  const name = archive.toString("utf8", 30, 30 + nameLength);
  const compressedStart = 30 + nameLength + extraLength;
  assert.equal(name, "README.md");
  assert.equal(inflateRawSync(archive.subarray(compressedStart, compressedStart + compressedSize)).toString("utf8"), "# Project handoff");
  assert.equal(archive.readUInt32LE(archive.length - 22), 0x06054b50);
  assert.equal(archive.readUInt16LE(archive.length - 12), 2);
});

test("rejects unsafe and duplicate archive paths", () => {
  assert.throws(() => createZip([{ path: "../secrets.txt", content: "x" }]));
  assert.throws(() => createZip([{ path: "README.md", content: "a" }, { path: "README.md", content: "b" }]));
});

test("rejects an empty archive", () => {
  assert.throws(() => createZip([]));
});
