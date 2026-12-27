import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";

import { responseBody } from "../lib/response-body.js";
import { bindCloseToBody } from "../lib/provider-contract.js";

test("a chunk arriving in the same tick as cancellation cannot crash the host", async () => {
  const message = new PassThrough();
  const response = new Response(responseBody(message));
  const cancelled = response.body.cancel();
  assert.doesNotThrow(() => message.emit("data", Buffer.from("late")));
  await cancelled;
  assert.equal(message.destroyed, true);
});

test("cancelling a pending provider read releases the channel once", async () => {
  const message = new PassThrough();
  let closed = 0;
  const response = bindCloseToBody({
    response: new Response(responseBody(message)),
    close() { closed += 1; },
  });
  const reader = response.body.getReader();
  const pending = reader.read();
  await new Promise((resolve) => setImmediate(resolve));
  const cancelled = reader.cancel();
  assert.doesNotThrow(() => message.emit("data", Buffer.from("late")));
  await cancelled;
  assert.equal((await pending).done, true);
  assert.equal(message.destroyed, true);
  assert.equal(closed, 1);
});

test("the response preserves binary data and ends normally", async () => {
  const message = new PassThrough();
  const response = new Response(responseBody(message));
  message.write(Buffer.from([0, 255]));
  message.end(Buffer.from([128, 1]));
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), Uint8Array.of(0, 255, 128, 1));
});

test("a size limit can cancel the rest of a partially read body", async () => {
  const message = new PassThrough();
  const reader = responseBody(message).getReader();
  message.write(Buffer.from("part"));
  const { value } = await reader.read();
  assert.equal(new TextDecoder().decode(value), "part");
  await reader.cancel("size limit");
  assert.equal(message.destroyed, true);
  assert.equal((await reader.read()).done, true);
});

test("an upstream close before EOF rejects instead of returning a truncated body", async () => {
  const message = new PassThrough();
  const response = new Response(responseBody(message));
  const result = response.arrayBuffer();
  message.write(Buffer.from("partial"));
  await new Promise((resolve) => setImmediate(resolve));
  message.destroy();
  await assert.rejects(result, { code: "ERR_STREAM_PREMATURE_CLOSE" });
});

test("an upstream error before the first pull rejects the body", async () => {
  const result = new Promise((resolve) => {
    process.nextTick(() => {
      const message = new PassThrough();
      resolve(new Response(responseBody(message)).arrayBuffer());
      message.destroy(new Error("upstream failed"));
    });
  });
  await assert.rejects(result, /upstream failed/);
});
