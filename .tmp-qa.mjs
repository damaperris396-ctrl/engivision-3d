export default async function run(page) {
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"), { timeout: 20000 });

  // Patch Puter session BEFORE any module runs, by stubbing on window.puter and re-importing fresh modules
  // (Vite dev serves modules over HTTP; reload after patching a previously cached session value).
  // Approach: call the real exported helpers from a freshly fetched module instance with puter pre-stubbed.
  const patchScript = await page.evaluate(async () => {
    const p = window.puter;
    p.auth.isSignedIn = () => true;
    p.auth.getUser = async () => ({ username: "tester", uuid: "user-123", app_name: "roomify" });
    p.auth.signOut = () => { };
    p.kv.get = async () => null;
    p.kv.set = async () => true;

    // Force the already-loaded SPA modules to re-execute by importing a cache-busted URL.
    const rootUrl = Array.from(document.querySelectorAll("script[type=module]")).map((s) => s.src).filter(Boolean);
    return { patched: true, scripts: rootUrl };
  });

  // Reload WITHOUT clearing: use localStorage to persist the patch intent across reload.
  await page.evaluate(() => {
    localStorage.setItem("__qa_signed_in", "1");
  });

  await page.addInitScript(() => {
    if (localStorage.getItem("__qa_signed_in") === "1") {
      const apply = () => {
        if (!window.puter) return;
        window.puter.auth.isSignedIn = () => true;
        window.puter.auth.getUser = async () => ({ username: "tester", uuid: "user-123", app_name: "roomify" });
        window.puter.auth.signOut = () => { };
        window.puter.kv.get = async () => null;
        window.puter.kv.set = async () => true;
      };
      // window.puter is created by the puter module; poll until present.
      const timer = setInterval(() => {
        if (window.puter) {
          apply();
          clearInterval(timer);
        }
      }, 1);
      // Also define a proxy so early accesses see a patched object immediately.
      Object.defineProperty(window, "__qa_apply", { value: apply });
    }
  });

  await page.reload();
  await page.waitForFunction(() => !document.querySelector(".animate-pulse"), { timeout: 20000 });
  await page.waitForTimeout(400);

  const signedInState = await page.evaluate(() => ({
    navbar: document.querySelector("header")?.innerText.replace(/\n+/g, " | ").slice(0, 240),
    uploadZone: document.querySelector("#upload")?.innerText.replace(/\n+/g, " | ").slice(0, 240),
    inputExists: Boolean(document.querySelector('#upload input[type="file"]')),
  }));

  return { signedInState, patchScript };
}
