#!/usr/bin/env node

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..", "..");
const sourceDirectory = path.join(repositoryRoot, "stage-web", "dist");
const targetDirectory = path.join(repositoryRoot, "backend", "static");
const canonicalEntrypoints = ["stage.html", "console.html"];

async function isFile(filePath) {
  try {
    return (await fs.stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function isDirectory(directoryPath) {
  try {
    return (await fs.stat(directoryPath)).isDirectory();
  } catch {
    return false;
  }
}

async function assertCanonicalEntrypoints(directory) {
  const missing = [];
  for (const entrypoint of canonicalEntrypoints) {
    if (!(await isFile(path.join(directory, entrypoint)))) {
      missing.push(entrypoint);
    }
  }
  if (missing.length > 0) {
    throw new Error(
      `Missing canonical multi-page entrypoints in ${directory}: ${missing.join(", ")}. Both stage.html and console.html are required.`,
    );
  }
}

async function countFiles(directoryPath) {
  let count = 0;
  const entries = await fs.readdir(directoryPath, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      count += await countFiles(entryPath);
    } else if (entry.isFile()) {
      count += 1;
    }
  }
  return count;
}

async function main() {
  if (!(await isDirectory(sourceDirectory))) {
    throw new Error(
      `Missing frontend build directory: ${sourceDirectory}. Run the Vite multi-page build first.`,
    );
  }

  await assertCanonicalEntrypoints(sourceDirectory);

  await fs.rm(targetDirectory, { recursive: true, force: true });
  await fs.mkdir(targetDirectory, { recursive: true });
  await fs.cp(sourceDirectory, targetDirectory, {
    recursive: true,
    force: true,
  });

  await assertCanonicalEntrypoints(targetDirectory);

  const fileCount = await countFiles(targetDirectory);
  console.log(`Prepared backend/static: ${fileCount} files -> ${targetDirectory}`);
}

main().catch((error) => {
  console.error(`prepare-static failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
