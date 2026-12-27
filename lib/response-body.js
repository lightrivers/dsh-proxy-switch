/**
 * Pull one chunk at a time. Readable.toWeb can enqueue a late 'data' event after
 * cancellation closes its controller, throwing outside the request promise.
 */
export function responseBody(message) {
  const chunks = message[Symbol.asyncIterator]();
  let cancelled = false;
  async function read(controller) {
    const { value, done } = await chunks.next();
    if (cancelled) return;
    if (done) controller.close();
    else controller.enqueue(new Uint8Array(value));
  }
  return new ReadableStream({
    // Start the iterator synchronously so it observes errors before the first pull.
    start: read,
    pull: read,
    cancel() {
      cancelled = true;
      // Interrupt a pending next() before asking the iterator to finish.
      message.destroy();
      return chunks.return();
    },
  });
}
