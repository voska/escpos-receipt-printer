const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { createInterface } = require("node:readline");
const { text } = require("node:stream/consumers");
const { test } = require("node:test");

async function startServer(t, port) {
  const server = spawn(process.execPath, ["-e", `
    require("node:test").mock.timers.enable({
      apis: ["Date"], now: new Date(2026, 11, 31, 23, 30)
    });
    require("./todo-printer-server.js");
  `], {
    cwd: __dirname,
    env: { ...process.env, PRINTER_NETWORK_IP: "127.0.0.1", PRINTER_NETWORK_PORT: String(port) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(async () => {
    if (server.kill()) await once(server, "exit");
  });
  const lines = createInterface({ input: server.stdout });
  let output = "";
  for await (const line of lines) {
    output += line;
    if (line.includes("Printer status:")) {
      assert.match(output, /running on http:/);
      return;
    }
  }
  assert.fail("Printer did not report its status");
}

async function post(path, body) {
  const response = await fetch(`http://127.0.0.1:3000${path}`, {
    method: "POST",
    headers: body && { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.status;
}

test("disconnected printer", async (t) => {
  await startServer(t, 0);

  for (const path of ["/print-todo", "/api/print-todo"]) {
    await t.test(`${path} validates the title before checking the printer`, async () => {
      assert.equal(await post(path, { title: " " }), 400);
      assert.equal(await post(path), 400);
      assert.equal(await post(path, { title: "Buy milk" }), 503);
    });
  }

  await t.test("shopping lists require a body", async () => {
    assert.equal(await post("/api/print-shopping-list"), 400);
  });

  await t.test("shopping lists require a name for every item", async () => {
    const path = "/api/print-shopping-list";
    for (const item of [null, " ", {}, { name: 1 }, { name: "Milk", quantity: {} }]) {
      assert.equal(await post(path, { items: ["Bread", item] }), 400);
    }
    assert.equal(await post(path, { items: ["Bread", { name: "Milk", quantity: 2 }] }), 503);
  });
});

test("both receipts round 23:30 to midnight on the next day", async (t) => {
  const jobs = [];
  const printer = createServer((socket) => jobs.push(text(socket)));
  printer.listen(0, "127.0.0.1");
  await once(printer, "listening");
  t.after(() => printer.close());
  await startServer(t, printer.address().port);

  assert.equal(await post("/print-todo", { title: "Buy milk" }), 200);
  assert.equal(await post("/api/print-shopping-list", { items: ["Milk"] }), 200);

  const receipts = (await Promise.all(jobs)).filter(Boolean);
  assert.equal(receipts.length, 2);
  assert.match(receipts[0], / TODO .*Buy milk/s);
  assert.match(receipts[1], / SHOPPING .*Shopping List.*\[ \] Milk.*Total Items: 1/s);
  for (const receipt of receipts) assert.match(receipt, /12a Fri - Jan 1/);
});
