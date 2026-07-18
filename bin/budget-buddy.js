#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const packageJsonPath = path.join(packageRoot, "package.json");

function readPackageJson() {
  return JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
}

function dependencyPath(dependencyName) {
  return path.join(packageRoot, "node_modules", ...dependencyName.split("/"));
}

function missingDependencies(packageJson) {
  const dependencies = Object.keys(packageJson.dependencies || {});
  if (dependencies.length === 0) {
    return [];
  }

  if (!fs.existsSync(path.join(packageRoot, "node_modules"))) {
    return dependencies;
  }

  return dependencies.filter((dependencyName) => !fs.existsSync(dependencyPath(dependencyName)));
}

function installDependencies(missing) {
  const useCi = fs.existsSync(path.join(packageRoot, "package-lock.json"));
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const args = [useCi ? "ci" : "install"];

  console.log(
    `[Budget Buddy] Missing dependencies (${missing.join(", ")}). Running npm ${args[0]}...`,
  );

  const result = spawnSync(npmCommand, args, {
    cwd: packageRoot,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function main() {
  let packageJson = readPackageJson();
  let missing = missingDependencies(packageJson);

  if (missing.length > 0) {
    installDependencies(missing);
    packageJson = readPackageJson();
    missing = missingDependencies(packageJson);
  }

  if (missing.length > 0) {
    throw new Error(`Dependencies are still missing after install: ${missing.join(", ")}`);
  }

  process.chdir(packageRoot);

  const serverModuleUrl = pathToFileURL(path.join(packageRoot, "src", "server.js")).href;
  const { startServer } = await import(serverModuleUrl);
  await startServer();
}

main().catch((error) => {
  console.error(`[Budget Buddy] ${error.message}`);
  process.exitCode = 1;
});
