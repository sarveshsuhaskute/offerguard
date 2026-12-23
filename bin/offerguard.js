#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
// Starts the command line tool. Node runs the TypeScript files directly.
import { main } from "../src/cli/main.ts";

const exitCode = await main(process.argv.slice(2));

// Z3's worker threads would keep the process alive for about a second, so we exit at once.
// The empty write makes sure that everything before it has been printed.
process.stdout.write("", () => process.exit(exitCode));
