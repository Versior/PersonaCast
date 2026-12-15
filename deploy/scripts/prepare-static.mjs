#!/usr/bin/env node

import { promises as fs } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(scriptDirectory, "..", "..");
const sourceDirectory = path.join(repositoryRoot, "stage-web", "dist");
const targetDirectory = path.join(repositoryRoot, "backend", "static");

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

async function writeCompatibilityIndex(target) {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=/console">
  <title>PersonaCast</title>
  <script>location.replace("/console");</script>
</head>
<body></body>
</html>
`;
  await fs.writeFile(path.join(target, "index.html"), html, "utf8");
}

async function main() {
  if (!(await isDirectory(sourceDirectory))) {
    throw new Error(`缺少前端构建目录：${sourceDirectory}`);
  }

  const indexPath = path.join(sourceDirectory, "index.html");
  const consolePath = path.join(sourceDirectory, "console.html");
  const stagePath = path.join(sourceDirectory, "stage.html");
  const hasIndex = await isFile(indexPath);
  const hasContractEntrypoints =
    (await isFile(consolePath)) && (await isFile(stagePath));

  if (!hasIndex && !hasContractEntrypoints) {
    throw new Error(
      `前端构建产物不完整：${sourceDirectory} 需要 index.html，或契约要求的 console.html 与 stage.html。`,
    );
  }

  await fs.rm(targetDirectory, { recursive: true, force: true });
  await fs.mkdir(targetDirectory, { recursive: true });
  await fs.cp(sourceDirectory, targetDirectory, {
    recursive: true,
    force: true,
  });

  let generatedIndex = false;
  if (!(await isFile(path.join(targetDirectory, "index.html")))) {
    await writeCompatibilityIndex(targetDirectory);
    generatedIndex = true;
  }

  const fileCount = await countFiles(targetDirectory);
  const indexNote = generatedIndex ? "（已生成兼容入口 index.html）" : "";
  console.log(
    `Prepared backend/static: ${fileCount} files${indexNote} -> ${targetDirectory}`,
  );
}

main().catch((error) => {
  console.error(`prepare-static failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
