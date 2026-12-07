import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { createApp } from "../app.mjs";
import { classify as mockClassify } from "../mock-ai.mjs";

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };
const DRAFT = "Спасибо за обращение. Уточним детали заявки.";

async function startApp(t, options = {}) {
  const server = createApp({ classify: mockClassify, log: () => {}, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });

  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    async send(body) {
      const reply = await fetch(`${origin}/api/triage`, { method: "POST", body });
      return { code: reply.status, body: await reply.json() };
    },
    sendText(text) {
      return this.send(JSON.stringify({ text }));
    },
  };
}

test("returns the topic and the draft when the model answers correctly", async (t) => {
  const app = await startApp(t);
  const cases = [
    ["Когда будет доставка?", "delivery"],
    ["Какая цена?", "pricing"],
    ["Здравствуйте!", "other"],
  ];
  for (const [text, topic] of cases) {
    assert.deepEqual(await app.sendText(text), {
      code: 200,
      body: { status: "ready", topic, draft: DRAFT },
    });
  }
});

test("rejects invalid input with 400 and does not call the model", async (t) => {
  let calls = 0;
  const app = await startApp(t, {
    classify: (...args) => {
      calls += 1;
      return mockClassify(...args);
    },
  });
  const bodies = [
    "", "{", "null", "[]", '"text"', "{}",
    '{"text":""}', '{"text":" \\n\\t "}', '{"text":null}', '{"text":5}', '{"text":["a"]}', '{"text":{}}',
  ];
  for (const body of bodies) {
    assert.deepEqual(
      await app.send(body),
      { code: 400, body: { status: "invalid_input" } },
      `body: ${body}`,
    );
  }
  assert.equal(calls, 0);
});

test("falls back to manual review on every failure of the supplied mock", async (t) => {
  const app = await startApp(t);
  for (const marker of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
    assert.deepEqual(
      await app.sendText(`Вопрос о доставке ${marker}`),
      { code: 200, body: MANUAL_REVIEW },
      marker,
    );
  }
});

test("falls back to manual review on any malformed model answer", async (t) => {
  let answer;
  const app = await startApp(t, { classify: async () => answer });
  const answers = [
    undefined, null, "", "null", "[]", "42", "{}",
    { topic: "other", draft: "not serialized" },
    '{"topic":"other"}', '{"draft":"text"}', '{"topic":"other","draft":7}',
    '{"topic":["other"],"draft":"text"}', '{"topic":"Other","draft":"text"}',
  ];
  for (answer of answers) {
    assert.deepEqual(await app.sendText("Заявка"), { code: 200, body: MANUAL_REVIEW }, String(answer));
  }
});

test("does not let the model override the status or add fields", async (t) => {
  const app = await startApp(t, {
    classify: async () => '{"status":"sent","topic":"other","draft":"Ответ","extra":1}',
  });
  assert.deepEqual(await app.sendText("Заявка"), {
    code: 200,
    body: { status: "ready", topic: "other", draft: "Ответ" },
  });
});

test("stops waiting for the model after about 300 ms", async (t) => {
  const app = await startApp(t);
  const startedAt = performance.now();
  assert.deepEqual((await app.sendText("[timeout]")).body, MANUAL_REVIEW);
  const elapsed = performance.now() - startedAt;
  // The mock takes 1200 ms; the upper bound leaves room for slow CI machines.
  assert.ok(elapsed >= 280 && elapsed < 900, `took ${Math.round(elapsed)} ms`);
});

test("times out even if the model ignores the abort signal", async (t) => {
  let signal;
  const app = await startApp(t, {
    timeoutMs: 20,
    classify: (_text, options) => {
      signal = options.signal;
      return new Promise(() => {});
    },
  });
  assert.deepEqual((await app.sendText("Заявка")).body, MANUAL_REVIEW);
  assert.equal(signal.aborted, true);
});

test("keeps working after the model fails late or throws synchronously", async (t) => {
  let classify = async () => {
    await delay(40);
    throw new Error("late failure");
  };
  const app = await startApp(t, { timeoutMs: 10, classify: (...args) => classify(...args) });
  assert.deepEqual((await app.sendText("Заявка")).body, MANUAL_REVIEW);
  await delay(60);

  classify = () => {
    throw new Error("sync failure");
  };
  assert.deepEqual((await app.sendText("Заявка")).body, MANUAL_REVIEW);

  classify = mockClassify;
  assert.equal((await app.sendText("Заявка")).body.status, "ready");
});

test("logs the reason for manual review without the request text", async (t) => {
  const lines = [];
  const app = await startApp(t, { log: (line) => lines.push(line) });
  for (const marker of ["[timeout]", "[error]", "[bad-json]"]) {
    await app.sendText(`Иван, +7 700 000 00 00 ${marker}`);
  }
  assert.deepEqual(lines, [
    "manual_review: timeout",
    "manual_review: model_error",
    "manual_review: invalid_answer",
  ]);
});

test("serves the page and its script", async (t) => {
  const { origin } = await startApp(t);
  const page = await fetch(`${origin}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type"), /^text\/html/);

  const script = await fetch(`${origin}/view.mjs`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type"), /^text\/javascript/);

  assert.equal((await fetch(`${origin}/server.mjs`)).status, 404);
});
