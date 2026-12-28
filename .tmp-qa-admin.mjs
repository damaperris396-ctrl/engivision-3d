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
    window.history.pushState({}, "", "/admin");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1200);

  await page.getByRole("button", { name: /Claim Admin Access/i }).click();
  await page.waitForTimeout(1500);

  // Fill settings
  await page.locator("#aiModel").fill("gemini-2.5-flash-image");
  await page.locator("#maxFileSizeMB").fill("12");
  await page.locator("#allowUploads").setChecked(false);
  await page.locator("#maintenanceMode").setChecked(true);

  // Screenshot the admin panel
  await page.screenshot({ path: ".tmp-admin.png", fullPage: false });

  // Save
  await page.getByRole("button", { name: /Save Settings/i }).click();
  await page.waitForTimeout(600);

  const saved = await page.evaluate(() => ({
    kv: window.__kvStore?.get("roomify_admin_config") ?? null,
    body: document.body.innerText.includes("Configuration saved"),
  }));

  return saved;
}
