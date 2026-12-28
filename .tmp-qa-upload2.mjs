export default async function run(page) {
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"), { timeout: 20000 });

  await page.reload();
  await page.waitForFunction(() => Boolean(window.puter), { timeout: 20000 });

  // Use CDP to patch puter BEFORE any app module runs on subsequent full navigations.
  const client = await page.context().newCDPSession(page);
  await client.send("Page.addScriptToEvaluateOnNewDocument", {
    source: `
      (function () {
        const origFetch = window.fetch;
        window.__qaSignedIn = true;
      })();
    `,
  });

  // Patch via dynamic import + SPA nav (works: the app uses the module singleton)
  await page.evaluate(async () => {
    const entry = performance
      .getEntriesByType("resource")
      .map((e) => e.name)
      .find((n) => n.includes("@heyputer_puter__js.js"));
    const mod = await import(/* @vite-ignore */ entry);
    const p = mod.puter ?? mod.default;
    p.auth.isSignedIn = () => true;
    p.auth.getUser = async () => ({ username: "tester", uuid: "user-123", app_name: "roomify" });
    p.auth.signOut = () => { };
    p.kv.get = async () => null;
    p.kv.set = async () => true;
    window.history.pushState({}, "", "/");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1200);

  // Go to /admin via SPA nav (no reload) and test the claim flow
  await page.evaluate(() => {
    window.history.pushState({}, "", "/admin");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForTimeout(1200);

  const adminSignedIn = await page.evaluate(() => document.body.innerText.replace(/\n+/g, " | ").slice(0, 500));

  return { adminSignedIn };
}
