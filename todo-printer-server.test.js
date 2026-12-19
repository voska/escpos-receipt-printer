const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { after, before, test } = require("node:test");

let server;
before(async () => {
  server = spawn(process.execPath, ["todo-printer-server.js"], {
    cwd: __dirname,
    env: { ...process.env, PRINTER_NETWORK_IP: "127.0.0.1", PRINTER_NETWORK_PORT: "0" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await once(server.stdout, "readable");
  assert.match(String(server.stdout.read()), /running on http:/);
});
after(() => server.kill());

async function post(path, body) {
  const response = await fetch(`http://127.0.0.1:3000${path}`, {
    method: "POST",
    headers: body && { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return response.status;
}

for (const path of ["/print-todo", "/api/print-todo"]) {
  test(`${path} validates the title before checking the printer`, async () => {
    assert.equal(await post(path, { title: " " }), 400);
    assert.equal(await post(path), 400);
    assert.equal(await post(path, { title: "Buy milk" }), 503);
  });
}

test("shopping lists require a body", async () => {
  assert.equal(await post("/api/print-shopping-list"), 400);
});

test("shopping lists require a name for every item", async () => {
  const path = "/api/print-shopping-list";
  for (const item of [null, " ", {}, { name: 1 }, { name: "Milk", quantity: {} }]) {
    assert.equal(await post(path, { items: ["Bread", item] }), 400);
  }
  assert.equal(await post(path, { items: ["Bread", { name: "Milk", quantity: 2 }] }), 503);
});
