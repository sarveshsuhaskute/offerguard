// A small web server for the OfferGuard page. It runs only on this computer.
//
// Z3 runs here, in Node, and not in the browser. The page only sends the program text and
// shows the answer.
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import type { CheckRequest, SampleProgram } from "./api.ts";
import { checkProgram } from "./check.ts";

const PROJECT = new URL("../../", import.meta.url);
const WEB_FILES = new URL("dist/web/", PROJECT);
const MAX_REQUEST_CHARACTERS = 200_000;
const MAX_TIME_LIMIT_SECONDS = 300;

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
};

/** Thrown when a request is wrong. The message is sent to the page. */
class RequestError extends Error {}

export function createWebServer(): Server {
  return createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const isRequestError = error instanceof RequestError;
      if (!isRequestError) console.error(error);
      sendJson(response, isRequestError ? 400 : 500, {
        error: isRequestError ? error.message : "Internal error. See the server's terminal.",
      });
    });
  });
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  if (request.method === "GET" && pathname === "/api/programs") {
    sendJson(response, 200, readSamplePrograms());
  } else if (request.method === "POST" && pathname === "/api/check") {
    const checkRequest = readCheckRequest(await readBody(request));
    sendJson(response, 200, await inTurn(() => checkProgram(checkRequest)));
  } else if (request.method === "GET") {
    await sendFile(response, pathname === "/" ? "index.html" : pathname.slice(1));
  } else {
    sendJson(response, 404, { error: "Not found" });
  }
}

let lastJob: Promise<unknown> = Promise.resolve();

/** Z3 can do only one check at a time, so each request waits for the one before it. */
function inTurn<Result>(job: () => Promise<Result>): Promise<Result> {
  const result = lastJob.then(job);
  lastJob = result.catch(() => {});
  return result;
}

async function readBody(request: IncomingMessage): Promise<string> {
  let body = "";
  request.setEncoding("utf8");
  for await (const part of request) {
    body += part;
    if (body.length > MAX_REQUEST_CHARACTERS) throw new RequestError("The program is too long");
  }
  return body;
}

function readCheckRequest(body: string): CheckRequest {
  let data: Partial<CheckRequest> | null;
  try {
    data = JSON.parse(body);
  } catch {
    throw new RequestError("The request is not valid JSON");
  }
  const { source, timeLimitSeconds } = data ?? {};
  if (typeof source !== "string") throw new RequestError("The program text is missing");
  if (
    typeof timeLimitSeconds !== "number" ||
    !(timeLimitSeconds > 0 && timeLimitSeconds <= MAX_TIME_LIMIT_SECONDS)
  ) {
    throw new RequestError(`The time limit must be from 0 to ${MAX_TIME_LIMIT_SECONDS} seconds`);
  }
  return { source, timeLimitSeconds };
}

function readSamplePrograms(): SampleProgram[] {
  const groups: [string, string][] = [
    ["Examples", "examples/"],
    ["Large (0.1 s gives UNKNOWN)", "examples/large/"],
    ["Evaluation programs", "evaluation/programs/"],
  ];
  return groups.flatMap(([group, path]) => {
    const folder = new URL(path, PROJECT);
    return readdirSync(folder)
      .filter((file) => file.endsWith(".offer"))
      .sort()
      .map((file) => ({
        group,
        name: file.replace(".offer", ""),
        source: readFileSync(new URL(file, folder), "utf8"),
      }));
  });
}

async function sendFile(response: ServerResponse, path: string): Promise<void> {
  const url = new URL(path, WEB_FILES);
  const contentType = CONTENT_TYPES[extname(url.pathname)];
  // Only files inside dist/web can be read.
  if (contentType !== undefined && url.href.startsWith(WEB_FILES.href)) {
    try {
      const content = await readFile(fileURLToPath(url));
      response.writeHead(200, { "Content-Type": contentType }).end(content);
      return;
    } catch {
      // The file does not exist, so we continue to "Not found".
    }
  }
  sendJson(response, 404, { error: "Not found" });
}

function sendJson(response: ServerResponse, status: number, data: unknown): void {
  response
    .writeHead(status, { "Content-Type": "application/json; charset=utf-8" })
    .end(JSON.stringify(data));
}
