#!/usr/bin/env node
import { startDemo, demoPort } from "./runtime.mjs";
import { openGateway } from "./gateway.mjs";

const args = process.argv.slice(2);
if (args[0] === "--help") {
  console.log(
    "Usage: bkash-demo [--port <0–65535>] [--api-version <v1.2.0-beta|v2>]",
  );
} else {
  try {
    const versionIndex = args.indexOf("--api-version");
    const apiVersion =
      versionIndex === -1 ? "v1.2.0-beta" : args.splice(versionIndex, 2)[1];
    if (!["v1.2.0-beta", "v2"].includes(apiVersion))
      throw new Error("Select v1.2.0-beta or v2");
    await startDemo({
      provider: "bKash",
      port: demoPort(args, 8787),
      openGateway: (origin) => openGateway(origin, apiVersion),
    });
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
