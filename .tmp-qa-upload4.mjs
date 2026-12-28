export default async function run(page) {
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"), { timeout: 20000 });
  await page.reload();
  await page.waitForFunction(() => Boolean(window.puter), { timeout: 20000 });

  await page.evaluate(async () => {
    const entry = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .find((n) => n.includes("@heyputer_puter__js.js"));
    const mod = await import(/* @vite-ignore */ entry);
    const p = mod.puter ?? mod.default;

    const store = new Map();
    window.__kvStore = store;

    p.auth.isSignedIn = () => true;
    p.auth.getUser = async () => ({ username: "tester", uuid: "user-123", app_name: "roomify" });
    p.auth.signOut = () => { };
    p.kv.get = async (key) => (store.has(key) ? store.get(key) : null);
    p.kv.set = async (key, value) => {
      store.set(key, value);
      return true;
    };
    window.history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1200);

  const input = page.locator('#upload input[type="file"]');
  const count = await input.count();

  // 1) wrong file type
  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("nope") });
  await page.waitForTimeout(150);
  const wrongTypeError = await page.evaluate(() => document.querySelector('#upload [role="alert"]')?.innerText ?? null);

  // 2) oversized PNG
  const big = Buffer.alloc(10 * 1024 * 1024 + 1, 0);
  await input.setInputFiles({ name: "huge.png", mimeType: "image/png", buffer: big });
  await page.waitForTimeout(150);
  const largeError = await page.evaluate(() => document.querySelector('#upload [role="alert"]')?.innerText ?? null);

  // 3) valid 1x1 PNG — wait for navigation with a generous timeout
  const png1x1 = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  );
  await input.setInputFiles({ name: "my_floor_plan.png", mimeType: "image/png", buffer: png1x1 });

  // Poll for visualizer route
  await page.waitForURL(/\/visualizer\//, { timeout: 15000 });
  await page.waitForTimeout(600);

  const result = await page.evaluate(() => ({
    url: location.pathname,
    kvDesigns: window.__kvStore?.get("roomify_designs") ?? null,
    body: document.body.innerText.replace(/\n+/g, " | ").slice(0, 320),
  }));

  return { count, wrongTypeError, largeError, result };
}
