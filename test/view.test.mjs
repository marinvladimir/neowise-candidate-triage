import assert from "node:assert/strict";
import { test } from "node:test";
import { pendingView, viewFor } from "../view.mjs";

test("shows the topic and the draft on success", () => {
  const view = viewFor({ status: "ready", topic: "delivery", draft: "Ответ клиенту" });
  assert.equal(view.kind, "ready");
  assert.equal(view.topic, "Доставка");
  assert.equal(view.draft, "Ответ клиенту");
});

test("clears the previous draft and asks for manual review on failure", () => {
  const replies = [
    { status: "manual_review", topic: null, draft: null },
    { status: "server_error" },
    { status: "manual_review", topic: "other", draft: "must not be shown" },
    {},
    null,
  ];
  for (const reply of replies) {
    const view = viewFor(reply);
    assert.equal(view.kind, "manual");
    assert.match(view.notice, /вручную/);
    assert.equal(view.topic, "");
    assert.equal(view.draft, "");
  }
});

test("clears the previous draft on invalid input and while a request is pending", () => {
  const invalidView = viewFor({ status: "invalid_input" });
  assert.equal(invalidView.kind, "invalid");
  for (const view of [invalidView, pendingView]) {
    assert.notEqual(view.notice, "");
    assert.equal(view.topic, "");
    assert.equal(view.draft, "");
  }
});
