const fs = require("fs");
const path = require("path");

const packages = [
  "react",
  "react-dom",
  "react-router",
  "@react-router/dev",
  "@react-router/node",
  "@heyputer/puter.js",
  "lucide-react",
  "react-compare-slider",
  "tailwindcss",
  "@tailwindcss/vite",
  "@tailwindcss/oxide",
  "@tailwindcss/oxide-win32-x64-msvc",
  "vite",
  "rolldown",
  "lightningcss",
  "lightningcss-win32-x64-msvc",
  "typescript",
  "@fontsource-variable/inter",
  "@fontsource-variable/plus-jakarta-sans",
  "isbot",
];

function checkFile(p) {
  try {
    const stat = fs.statSync(p);
    return stat.size;
  } catch {
    return null;
  }
}

for (const name of packages) {
  const dir = path.join("node_modules", name);
  const pkgPath = path.join(dir, "package.json");
  if (!fs.existsSync(pkgPath)) {
    console.log("MISSING PKG", name);
    continue;
  }
  let pkg;
  try {
    pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  } catch (e) {
    console.log("BAD PKG JSON", name, e.message);
    continue;
  }
  const missing = [];
  const fields = ["main", "module", "types", "typings"];
  for (const f of fields) {
    if (pkg[f]) {
      const size = checkFile(path.join(dir, pkg[f]));
      if (size === null) missing.push(`${f}:${pkg[f]}`);
    }
  }
  if (pkg.exports && typeof pkg.exports === "object") {
    const walk = (obj, prefix) => {
      for (const [k, v] of Object.entries(obj)) {
        if (typeof v === "string") {
          if (v.startsWith("./") && /\.(js|mjs|cjs|d\.ts|d\.mts|css|json)$/.test(v)) {
            const size = checkFile(path.join(dir, v));
            if (size === null) missing.push(`exports${prefix}.${k}:${v}`);
          }
        } else if (v && typeof v === "object") {
          walk(v, `${prefix}.${k}`);
        }
      }
    };
    walk(pkg.exports, "");
  }
  const fileCount = (() => {
    let count = 0;
    const walk = (d) => {
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          if (e.isDirectory()) walk(path.join(d, e.name));
          else count++;
        }
      } catch { }
    };
    walk(dir);
    return count;
  })();
  console.log(
    `${name}@${pkg.version} files=${fileCount}${missing.length ? " MISSING: " + [...new Set(missing)].slice(0, 6).join(", ") : " ok"}`,
  );
}
