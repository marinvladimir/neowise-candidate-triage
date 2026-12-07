import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { parseRequest, triage } from "./triage.mjs";

const load = (name) => readFile(new URL(name, import.meta.url));

const pages = {
  "/": { type: "text/html; charset=utf-8", body: await load("./index.html") },
  "/view.mjs": { type: "text/javascript; charset=utf-8", body: await load("./view.mjs") },
};

function json(response, status, body) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(body));
}

async function handleTriage(request, response, options) {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const text = parseRequest(Buffer.concat(chunks).toString("utf8"));
  if (text === null) return json(response, 400, { status: "invalid_input" });
  return json(response, 200, await triage(text, options));
}

/** Builds the HTTP server without starting it, so tests can plug in their own model and port. */
export function createApp(options) {
  return createServer(async (request, response) => {
    if (request.method === "GET" && Object.hasOwn(pages, request.url)) {
      const { type, body } = pages[request.url];
      response.writeHead(200, { "Content-Type": type });
      response.end(body);
      return;
    }
    if (request.method !== "POST" || request.url !== "/api/triage") {
      return json(response, 404, { status: "not_found" });
    }
    try {
      await handleTriage(request, response, options);
    } catch {
      json(response, 500, { status: "server_error" });
    }
  });
}
