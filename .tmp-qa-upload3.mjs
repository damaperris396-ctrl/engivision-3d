export default async function run(page) {
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"), { timeout: 20000 });

  await page.reload();
  await page.waitForFunction(() => Boolean(window.puter), { timeout: 20000 });

  // Patch the optimized puter singleton: signed in + in-memory KV store.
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

  // 1) Admin claim
  await page.evaluate(() => {
    window.history.pushState({}, "", "/admin");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1000);
  const claimButton = page.getByRole("button", { name: /Claim Admin Access/i });
  const claimExists = (await claimButton.count()) > 0;
  let afterClaim = null;
  if (claimExists) {
    await claimButton.click();
    await page.waitForTimeout(1500);
    afterClaim = await page.evaluate(() => ({
      body: document.body.innerText.replace(/\n+/g, " | ").slice(0, 400),
      claimKey: window.__kvStore?.get("roomify_admin_claim") ?? null,
    }));
  }

  const claims = await page.evaluate(() => window.__kvStore?.get("roomify_admin_claim") ?? null);

  return { claimExists, claims, afterClaim };
}
