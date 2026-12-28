var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// node_modules/unenv/dist/runtime/_internal/utils.mjs
// @__NO_SIDE_EFFECTS__
function createNotImplementedError(name) {
  return new Error(`[unenv] ${name} is not implemented yet!`);
}
__name(createNotImplementedError, "createNotImplementedError");
// @__NO_SIDE_EFFECTS__
function notImplemented(name) {
  const fn = /* @__PURE__ */ __name(() => {
    throw /* @__PURE__ */ createNotImplementedError(name);
  }, "fn");
  return Object.assign(fn, { __unenv__: true });
}
__name(notImplemented, "notImplemented");

// node_modules/unenv/dist/runtime/node/internal/perf_hooks/performance.mjs
var _timeOrigin = globalThis.performance?.timeOrigin ?? Date.now();
var _performanceNow = globalThis.performance?.now ? globalThis.performance.now.bind(globalThis.performance) : () => Date.now() - _timeOrigin;
var nodeTiming = {
  name: "node",
  entryType: "node",
  startTime: 0,
  duration: 0,
  nodeStart: 0,
  v8Start: 0,
  bootstrapComplete: 0,
  environment: 0,
  loopStart: 0,
  loopExit: 0,
  idleTime: 0,
  uvMetricsInfo: {
    loopCount: 0,
    events: 0,
    eventsWaiting: 0
  },
  detail: void 0,
  toJSON() {
    return this;
  }
};
var PerformanceEntry = class {
  static {
    __name(this, "PerformanceEntry");
  }
  __unenv__ = true;
  detail;
  entryType = "event";
  name;
  startTime;
  constructor(name, options) {
    this.name = name;
    this.startTime = options?.startTime || _performanceNow();
    this.detail = options?.detail;
  }
  get duration() {
    return _performanceNow() - this.startTime;
  }
  toJSON() {
    return {
      name: this.name,
      entryType: this.entryType,
      startTime: this.startTime,
      duration: this.duration,
      detail: this.detail
    };
  }
};
var PerformanceMark = class PerformanceMark2 extends PerformanceEntry {
  static {
    __name(this, "PerformanceMark");
  }
  entryType = "mark";
  constructor() {
    super(...arguments);
  }
  get duration() {
    return 0;
  }
};
var PerformanceMeasure = class extends PerformanceEntry {
  static {
    __name(this, "PerformanceMeasure");
  }
  entryType = "measure";
};
var PerformanceResourceTiming = class extends PerformanceEntry {
  static {
    __name(this, "PerformanceResourceTiming");
  }
  entryType = "resource";
  serverTiming = [];
  connectEnd = 0;
  connectStart = 0;
  decodedBodySize = 0;
  domainLookupEnd = 0;
  domainLookupStart = 0;
  encodedBodySize = 0;
  fetchStart = 0;
  initiatorType = "";
  name = "";
  nextHopProtocol = "";
  redirectEnd = 0;
  redirectStart = 0;
  requestStart = 0;
  responseEnd = 0;
  responseStart = 0;
  secureConnectionStart = 0;
  startTime = 0;
  transferSize = 0;
  workerStart = 0;
  responseStatus = 0;
};
var PerformanceObserverEntryList = class {
  static {
    __name(this, "PerformanceObserverEntryList");
  }
  __unenv__ = true;
  getEntries() {
    return [];
  }
  getEntriesByName(_name, _type) {
    return [];
  }
  getEntriesByType(type) {
    return [];
  }
};
var Performance = class {
  static {
    __name(this, "Performance");
  }
  __unenv__ = true;
  timeOrigin = _timeOrigin;
  eventCounts = /* @__PURE__ */ new Map();
  _entries = [];
  _resourceTimingBufferSize = 0;
  navigation = void 0;
  timing = void 0;
  timerify(_fn, _options) {
    throw createNotImplementedError("Performance.timerify");
  }
  get nodeTiming() {
    return nodeTiming;
  }
  eventLoopUtilization() {
    return {};
  }
  markResourceTiming() {
    return new PerformanceResourceTiming("");
  }
  onresourcetimingbufferfull = null;
  now() {
    if (this.timeOrigin === _timeOrigin) {
      return _performanceNow();
    }
    return Date.now() - this.timeOrigin;
  }
  clearMarks(markName) {
    this._entries = markName ? this._entries.filter((e) => e.name !== markName) : this._entries.filter((e) => e.entryType !== "mark");
  }
  clearMeasures(measureName) {
    this._entries = measureName ? this._entries.filter((e) => e.name !== measureName) : this._entries.filter((e) => e.entryType !== "measure");
  }
  clearResourceTimings() {
    this._entries = this._entries.filter((e) => e.entryType !== "resource" || e.entryType !== "navigation");
  }
  getEntries() {
    return this._entries;
  }
  getEntriesByName(name, type) {
    return this._entries.filter((e) => e.name === name && (!type || e.entryType === type));
  }
  getEntriesByType(type) {
    return this._entries.filter((e) => e.entryType === type);
  }
  mark(name, options) {
    const entry = new PerformanceMark(name, options);
    this._entries.push(entry);
    return entry;
  }
  measure(measureName, startOrMeasureOptions, endMark) {
    let start;
    let end;
    if (typeof startOrMeasureOptions === "string") {
      start = this.getEntriesByName(startOrMeasureOptions, "mark")[0]?.startTime;
      end = this.getEntriesByName(endMark, "mark")[0]?.startTime;
    } else {
      start = Number.parseFloat(startOrMeasureOptions?.start) || this.now();
      end = Number.parseFloat(startOrMeasureOptions?.end) || this.now();
    }
    const entry = new PerformanceMeasure(measureName, {
      startTime: start,
      detail: {
        start,
        end
      }
    });
    this._entries.push(entry);
    return entry;
  }
  setResourceTimingBufferSize(maxSize) {
    this._resourceTimingBufferSize = maxSize;
  }
  addEventListener(type, listener, options) {
    throw createNotImplementedError("Performance.addEventListener");
  }
  removeEventListener(type, listener, options) {
    throw createNotImplementedError("Performance.removeEventListener");
  }
  dispatchEvent(event) {
    throw createNotImplementedError("Performance.dispatchEvent");
  }
  toJSON() {
    return this;
  }
};
var PerformanceObserver = class {
  static {
    __name(this, "PerformanceObserver");
  }
  __unenv__ = true;
  static supportedEntryTypes = [];
  _callback = null;
  constructor(callback) {
    this._callback = callback;
  }
  takeRecords() {
    return [];
  }
  disconnect() {
    throw createNotImplementedError("PerformanceObserver.disconnect");
  }
  observe(options) {
    throw createNotImplementedError("PerformanceObserver.observe");
  }
  bind(fn) {
    return fn;
  }
  runInAsyncScope(fn, thisArg, ...args) {
    return fn.call(thisArg, ...args);
  }
  asyncId() {
    return 0;
  }
  triggerAsyncId() {
    return 0;
  }
  emitDestroy() {
    return this;
  }
};
var performance = globalThis.performance && "addEventListener" in globalThis.performance ? globalThis.performance : new Performance();

// node_modules/@cloudflare/unenv-preset/dist/runtime/polyfill/performance.mjs
if (!("__unenv__" in performance)) {
  const proto = Performance.prototype;
  for (const key of Object.getOwnPropertyNames(proto)) {
    if (key !== "constructor" && !(key in performance)) {
      const desc = Object.getOwnPropertyDescriptor(proto, key);
      if (desc) {
        Object.defineProperty(performance, key, desc);
      }
    }
  }
}
globalThis.performance = performance;
globalThis.Performance = Performance;
globalThis.PerformanceEntry = PerformanceEntry;
globalThis.PerformanceMark = PerformanceMark;
globalThis.PerformanceMeasure = PerformanceMeasure;
globalThis.PerformanceObserver = PerformanceObserver;
globalThis.PerformanceObserverEntryList = PerformanceObserverEntryList;
globalThis.PerformanceResourceTiming = PerformanceResourceTiming;

// node_modules/unenv/dist/runtime/node/internal/process/hrtime.mjs
var hrtime = /* @__PURE__ */ Object.assign(/* @__PURE__ */ __name(function hrtime2(startTime) {
  const now = Date.now();
  const seconds = Math.trunc(now / 1e3);
  const nanos = now % 1e3 * 1e6;
  if (startTime) {
    let diffSeconds = seconds - startTime[0];
    let diffNanos = nanos - startTime[0];
    if (diffNanos < 0) {
      diffSeconds = diffSeconds - 1;
      diffNanos = 1e9 + diffNanos;
    }
    return [diffSeconds, diffNanos];
  }
  return [seconds, nanos];
}, "hrtime"), { bigint: /* @__PURE__ */ __name(function bigint() {
  return BigInt(Date.now() * 1e6);
}, "bigint") });

// node_modules/unenv/dist/runtime/node/internal/process/process.mjs
import { EventEmitter } from "node:events";

// node_modules/unenv/dist/runtime/node/internal/tty/read-stream.mjs
var ReadStream = class {
  static {
    __name(this, "ReadStream");
  }
  fd;
  isRaw = false;
  isTTY = false;
  constructor(fd) {
    this.fd = fd;
  }
  setRawMode(mode) {
    this.isRaw = mode;
    return this;
  }
};

// node_modules/unenv/dist/runtime/node/internal/tty/write-stream.mjs
var WriteStream = class {
  static {
    __name(this, "WriteStream");
  }
  fd;
  columns = 80;
  rows = 24;
  isTTY = false;
  constructor(fd) {
    this.fd = fd;
  }
  clearLine(dir, callback) {
    callback && callback();
    return false;
  }
  clearScreenDown(callback) {
    callback && callback();
    return false;
  }
  cursorTo(x, y, callback) {
    callback && typeof callback === "function" && callback();
    return false;
  }
  moveCursor(dx, dy, callback) {
    callback && callback();
    return false;
  }
  getColorDepth(env2) {
    return 1;
  }
  hasColors(count, env2) {
    return false;
  }
  getWindowSize() {
    return [this.columns, this.rows];
  }
  write(str, encoding, cb) {
    if (str instanceof Uint8Array) {
      str = new TextDecoder().decode(str);
    }
    try {
      console.log(str);
    } catch {
    }
    cb && typeof cb === "function" && cb();
    return false;
  }
};

// node_modules/unenv/dist/runtime/node/internal/process/node-version.mjs
var NODE_VERSION = "22.14.0";

// node_modules/unenv/dist/runtime/node/internal/process/process.mjs
var Process = class _Process extends EventEmitter {
  static {
    __name(this, "Process");
  }
  env;
  hrtime;
  nextTick;
  constructor(impl) {
    super();
    this.env = impl.env;
    this.hrtime = impl.hrtime;
    this.nextTick = impl.nextTick;
    for (const prop of [...Object.getOwnPropertyNames(_Process.prototype), ...Object.getOwnPropertyNames(EventEmitter.prototype)]) {
      const value = this[prop];
      if (typeof value === "function") {
        this[prop] = value.bind(this);
      }
    }
  }
  // --- event emitter ---
  emitWarning(warning, type, code) {
    console.warn(`${code ? `[${code}] ` : ""}${type ? `${type}: ` : ""}${warning}`);
  }
  emit(...args) {
    return super.emit(...args);
  }
  listeners(eventName) {
    return super.listeners(eventName);
  }
  // --- stdio (lazy initializers) ---
  #stdin;
  #stdout;
  #stderr;
  get stdin() {
    return this.#stdin ??= new ReadStream(0);
  }
  get stdout() {
    return this.#stdout ??= new WriteStream(1);
  }
  get stderr() {
    return this.#stderr ??= new WriteStream(2);
  }
  // --- cwd ---
  #cwd = "/";
  chdir(cwd2) {
    this.#cwd = cwd2;
  }
  cwd() {
    return this.#cwd;
  }
  // --- dummy props and getters ---
  arch = "";
  platform = "";
  argv = [];
  argv0 = "";
  execArgv = [];
  execPath = "";
  title = "";
  pid = 200;
  ppid = 100;
  get version() {
    return `v${NODE_VERSION}`;
  }
  get versions() {
    return { node: NODE_VERSION };
  }
  get allowedNodeEnvironmentFlags() {
    return /* @__PURE__ */ new Set();
  }
  get sourceMapsEnabled() {
    return false;
  }
  get debugPort() {
    return 0;
  }
  get throwDeprecation() {
    return false;
  }
  get traceDeprecation() {
    return false;
  }
  get features() {
    return {};
  }
  get release() {
    return {};
  }
  get connected() {
    return false;
  }
  get config() {
    return {};
  }
  get moduleLoadList() {
    return [];
  }
  constrainedMemory() {
    return 0;
  }
  availableMemory() {
    return 0;
  }
  uptime() {
    return 0;
  }
  resourceUsage() {
    return {};
  }
  // --- noop methods ---
  ref() {
  }
  unref() {
  }
  // --- unimplemented methods ---
  umask() {
    throw createNotImplementedError("process.umask");
  }
  getBuiltinModule() {
    return void 0;
  }
  getActiveResourcesInfo() {
    throw createNotImplementedError("process.getActiveResourcesInfo");
  }
  exit() {
    throw createNotImplementedError("process.exit");
  }
  reallyExit() {
    throw createNotImplementedError("process.reallyExit");
  }
  kill() {
    throw createNotImplementedError("process.kill");
  }
  abort() {
    throw createNotImplementedError("process.abort");
  }
  dlopen() {
    throw createNotImplementedError("process.dlopen");
  }
  setSourceMapsEnabled() {
    throw createNotImplementedError("process.setSourceMapsEnabled");
  }
  loadEnvFile() {
    throw createNotImplementedError("process.loadEnvFile");
  }
  disconnect() {
    throw createNotImplementedError("process.disconnect");
  }
  cpuUsage() {
    throw createNotImplementedError("process.cpuUsage");
  }
  setUncaughtExceptionCaptureCallback() {
    throw createNotImplementedError("process.setUncaughtExceptionCaptureCallback");
  }
  hasUncaughtExceptionCaptureCallback() {
    throw createNotImplementedError("process.hasUncaughtExceptionCaptureCallback");
  }
  initgroups() {
    throw createNotImplementedError("process.initgroups");
  }
  openStdin() {
    throw createNotImplementedError("process.openStdin");
  }
  assert() {
    throw createNotImplementedError("process.assert");
  }
  binding() {
    throw createNotImplementedError("process.binding");
  }
  // --- attached interfaces ---
  permission = { has: /* @__PURE__ */ notImplemented("process.permission.has") };
  report = {
    directory: "",
    filename: "",
    signal: "SIGUSR2",
    compact: false,
    reportOnFatalError: false,
    reportOnSignal: false,
    reportOnUncaughtException: false,
    getReport: /* @__PURE__ */ notImplemented("process.report.getReport"),
    writeReport: /* @__PURE__ */ notImplemented("process.report.writeReport")
  };
  finalization = {
    register: /* @__PURE__ */ notImplemented("process.finalization.register"),
    unregister: /* @__PURE__ */ notImplemented("process.finalization.unregister"),
    registerBeforeExit: /* @__PURE__ */ notImplemented("process.finalization.registerBeforeExit")
  };
  memoryUsage = Object.assign(() => ({
    arrayBuffers: 0,
    rss: 0,
    external: 0,
    heapTotal: 0,
    heapUsed: 0
  }), { rss: /* @__PURE__ */ __name(() => 0, "rss") });
  // --- undefined props ---
  mainModule = void 0;
  domain = void 0;
  // optional
  send = void 0;
  exitCode = void 0;
  channel = void 0;
  getegid = void 0;
  geteuid = void 0;
  getgid = void 0;
  getgroups = void 0;
  getuid = void 0;
  setegid = void 0;
  seteuid = void 0;
  setgid = void 0;
  setgroups = void 0;
  setuid = void 0;
  // internals
  _events = void 0;
  _eventsCount = void 0;
  _exiting = void 0;
  _maxListeners = void 0;
  _debugEnd = void 0;
  _debugProcess = void 0;
  _fatalException = void 0;
  _getActiveHandles = void 0;
  _getActiveRequests = void 0;
  _kill = void 0;
  _preload_modules = void 0;
  _rawDebug = void 0;
  _startProfilerIdleNotifier = void 0;
  _stopProfilerIdleNotifier = void 0;
  _tickCallback = void 0;
  _disconnect = void 0;
  _handleQueue = void 0;
  _pendingMessage = void 0;
  _channel = void 0;
  _send = void 0;
  _linkedBinding = void 0;
};

// node_modules/@cloudflare/unenv-preset/dist/runtime/node/process.mjs
var globalProcess = globalThis["process"];
var getBuiltinModule = globalProcess.getBuiltinModule;
var workerdProcess = getBuiltinModule("node:process");
var unenvProcess = new Process({
  env: globalProcess.env,
  hrtime,
  // `nextTick` is available from workerd process v1
  nextTick: workerdProcess.nextTick
});
var { exit, features, platform } = workerdProcess;
var {
  _channel,
  _debugEnd,
  _debugProcess,
  _disconnect,
  _events,
  _eventsCount,
  _exiting,
  _fatalException,
  _getActiveHandles,
  _getActiveRequests,
  _handleQueue,
  _kill,
  _linkedBinding,
  _maxListeners,
  _pendingMessage,
  _preload_modules,
  _rawDebug,
  _send,
  _startProfilerIdleNotifier,
  _stopProfilerIdleNotifier,
  _tickCallback,
  abort,
  addListener,
  allowedNodeEnvironmentFlags,
  arch,
  argv,
  argv0,
  assert,
  availableMemory,
  binding,
  channel,
  chdir,
  config,
  connected,
  constrainedMemory,
  cpuUsage,
  cwd,
  debugPort,
  disconnect,
  dlopen,
  domain,
  emit,
  emitWarning,
  env,
  eventNames,
  execArgv,
  execPath,
  exitCode,
  finalization,
  getActiveResourcesInfo,
  getegid,
  geteuid,
  getgid,
  getgroups,
  getMaxListeners,
  getuid,
  hasUncaughtExceptionCaptureCallback,
  hrtime: hrtime3,
  initgroups,
  kill,
  listenerCount,
  listeners,
  loadEnvFile,
  mainModule,
  memoryUsage,
  moduleLoadList,
  nextTick,
  off,
  on,
  once,
  openStdin,
  permission,
  pid,
  ppid,
  prependListener,
  prependOnceListener,
  rawListeners,
  reallyExit,
  ref,
  release,
  removeAllListeners,
  removeListener,
  report,
  resourceUsage,
  send,
  setegid,
  seteuid,
  setgid,
  setgroups,
  setMaxListeners,
  setSourceMapsEnabled,
  setuid,
  setUncaughtExceptionCaptureCallback,
  sourceMapsEnabled,
  stderr,
  stdin,
  stdout,
  throwDeprecation,
  title,
  traceDeprecation,
  umask,
  unref,
  uptime,
  version,
  versions
} = unenvProcess;
var _process = {
  abort,
  addListener,
  allowedNodeEnvironmentFlags,
  hasUncaughtExceptionCaptureCallback,
  setUncaughtExceptionCaptureCallback,
  loadEnvFile,
  sourceMapsEnabled,
  arch,
  argv,
  argv0,
  chdir,
  config,
  connected,
  constrainedMemory,
  availableMemory,
  cpuUsage,
  cwd,
  debugPort,
  dlopen,
  disconnect,
  emit,
  emitWarning,
  env,
  eventNames,
  execArgv,
  execPath,
  exit,
  finalization,
  features,
  getBuiltinModule,
  getActiveResourcesInfo,
  getMaxListeners,
  hrtime: hrtime3,
  kill,
  listeners,
  listenerCount,
  memoryUsage,
  nextTick,
  on,
  off,
  once,
  pid,
  platform,
  ppid,
  prependListener,
  prependOnceListener,
  rawListeners,
  release,
  removeAllListeners,
  removeListener,
  report,
  resourceUsage,
  setMaxListeners,
  setSourceMapsEnabled,
  stderr,
  stdin,
  stdout,
  title,
  throwDeprecation,
  traceDeprecation,
  umask,
  uptime,
  version,
  versions,
  // @ts-expect-error old API
  domain,
  initgroups,
  moduleLoadList,
  reallyExit,
  openStdin,
  assert,
  binding,
  send,
  exitCode,
  channel,
  getegid,
  geteuid,
  getgid,
  getgroups,
  getuid,
  setegid,
  seteuid,
  setgid,
  setgroups,
  setuid,
  permission,
  mainModule,
  _events,
  _eventsCount,
  _exiting,
  _maxListeners,
  _debugEnd,
  _debugProcess,
  _fatalException,
  _getActiveHandles,
  _getActiveRequests,
  _kill,
  _preload_modules,
  _rawDebug,
  _startProfilerIdleNotifier,
  _stopProfilerIdleNotifier,
  _tickCallback,
  _disconnect,
  _handleQueue,
  _pendingMessage,
  _channel,
  _send,
  _linkedBinding
};
var process_default = _process;

// node_modules/wrangler/_virtual_unenv_global_polyfill-@cloudflare-unenv-preset-node-process
globalThis.process = process_default;

// worker.js
var SUPER_ADMIN_EMAIL = "damaperris396@gmail.com";
var SESSION_COOKIE = "panda_draft_session";
var SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
var DEFAULT_REPO = "damaperris/engivision-models";
var CATALOG_CACHE_TTL_SECONDS = 300;
var CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization"
};
var textEncoder = new TextEncoder();
function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": "*",
      ...extraHeaders
    }
  });
}
__name(jsonResponse, "jsonResponse");
function base64UrlEncode(bytes) {
  let binary = "";
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) binary += String.fromCharCode(arr[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(base64UrlEncode, "base64UrlEncode");
function base64UrlDecode(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
__name(base64UrlDecode, "base64UrlDecode");
function randomBytes(length) {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}
__name(randomBytes, "randomBytes");
async function hashPassword(password, saltBase64) {
  const salt = saltBase64 ? base64UrlDecode(saltBase64) : randomBytes(16);
  const keyMaterial = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: 1e5, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return `pbkdf2$${base64UrlEncode(salt)}$${base64UrlEncode(new Uint8Array(bits))}`;
}
__name(hashPassword, "hashPassword");
async function verifyPassword(password, stored) {
  const parts = (stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "pbkdf2") return false;
  const [, saltB64, expectedB64] = parts;
  const candidate = await hashPassword(password, saltB64);
  const expected = base64UrlDecode(expectedB64);
  const actual = base64UrlDecode(candidate.split("$")[2] || "");
  if (expected.length !== actual.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected[i] ^ actual[i];
  return diff === 0;
}
__name(verifyPassword, "verifyPassword");
function sessionSecret(env2) {
  return env2.SESSION_SECRET || "panda-draft-dev-session-secret-change-me";
}
__name(sessionSecret, "sessionSecret");
async function hmacKey(env2) {
  return crypto.subtle.importKey(
    "raw",
    textEncoder.encode(sessionSecret(env2)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}
__name(hmacKey, "hmacKey");
async function signSession(env2, payload) {
  const body = base64UrlEncode(textEncoder.encode(JSON.stringify(payload)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(env2), textEncoder.encode(body));
  return `${body}.${base64UrlEncode(new Uint8Array(signature))}`;
}
__name(signSession, "signSession");
async function verifySession(env2, token) {
  if (!token || typeof token !== "string") return null;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sigB64 = token.slice(dot + 1);
  try {
    const sig = base64UrlDecode(sigB64);
    const valid = await crypto.subtle.verify("HMAC", await hmacKey(env2), sig, textEncoder.encode(body));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(body)));
    if (!payload || typeof payload.exp !== "number" || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}
__name(verifySession, "verifySession");
function parseCookies(request) {
  const header = request.headers.get("Cookie") || "";
  const out = {};
  for (const part of header.split(";")) {
    const [rawKey, ...rest] = part.trim().split("=");
    if (!rawKey) continue;
    out[rawKey] = decodeURIComponent(rest.join("="));
  }
  return out;
}
__name(parseCookies, "parseCookies");
function sessionCookie(token, maxAgeSeconds) {
  const attrs = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`
  ];
  attrs.push("Secure");
  return attrs.join("; ");
}
__name(sessionCookie, "sessionCookie");
function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
}
__name(clearSessionCookie, "clearSessionCookie");
var memoryUsers = /* @__PURE__ */ new Map();
function kvAvailable(env2) {
  return Boolean(env2 && env2.AUTH_KV && typeof env2.AUTH_KV.get === "function");
}
__name(kvAvailable, "kvAvailable");
async function readUser(env2, email) {
  const key = `user:${email.toLowerCase()}`;
  if (kvAvailable(env2)) {
    try {
      const raw = await env2.AUTH_KV.get(key, "json");
      if (raw) return raw;
    } catch {
    }
  }
  return memoryUsers.get(email.toLowerCase()) || null;
}
__name(readUser, "readUser");
async function writeUser(env2, user) {
  const key = `user:${user.email.toLowerCase()}`;
  memoryUsers.set(user.email.toLowerCase(), user);
  if (kvAvailable(env2)) {
    try {
      await env2.AUTH_KV.put(key, JSON.stringify(user));
    } catch {
    }
  }
}
__name(writeUser, "writeUser");
function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    name: user.name,
    role: isSuperAdmin(user.email) ? "ADMIN" : user.role,
    createdAt: user.createdAt
  };
}
__name(publicUser, "publicUser");
function isSuperAdmin(email) {
  return String(email || "").trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}
__name(isSuperAdmin, "isSuperAdmin");
function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}
__name(normalizeEmail, "normalizeEmail");
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
async function ensureSuperAdmin(env2) {
  const existing = await readUser(env2, SUPER_ADMIN_EMAIL);
  if (existing) {
    if (existing.role !== "ADMIN") {
      existing.role = "ADMIN";
      await writeUser(env2, existing);
    }
    return existing;
  }
  const seeded = {
    id: "super-admin-root",
    email: SUPER_ADMIN_EMAIL,
    username: "panda_admin",
    name: "Panda Draft Admin",
    role: "ADMIN",
    passwordHash: "",
    status: "ACTIVE",
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await writeUser(env2, seeded);
  return seeded;
}
__name(ensureSuperAdmin, "ensureSuperAdmin");
async function handleSignup(request, env2) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  const name = String(body.name || "").trim();
  if (!EMAIL_RE.test(email)) return jsonResponse({ error: "Enter a valid email address" }, 400);
  if (password.length < 8) return jsonResponse({ error: "Password must be at least 8 characters" }, 400);
  if (await readUser(env2, email)) {
    return jsonResponse({ error: "An account with this email already exists" }, 409);
  }
  const role = isSuperAdmin(email) ? "ADMIN" : "USER";
  const username = (email.split("@")[0] || "designer").replace(/[^a-z0-9_.-]/gi, "") || "designer";
  const user = {
    id: `u_${base64UrlEncode(randomBytes(9))}`,
    email,
    username,
    name: name || username,
    role,
    status: "ACTIVE",
    passwordHash: await hashPassword(password),
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  await writeUser(env2, user);
  const token = await signSession(env2, {
    sub: user.id,
    email: user.email,
    role,
    exp: Date.now() + SESSION_TTL_SECONDS * 1e3
  });
  return jsonResponse({ user: publicUser(user) }, 201, { "Set-Cookie": sessionCookie(token, SESSION_TTL_SECONDS) });
}
__name(handleSignup, "handleSignup");
async function handleLogin(request, env2) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Invalid JSON body" }, 400);
  }
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (!EMAIL_RE.test(email) || !password) {
    return jsonResponse({ error: "Enter your email and password" }, 400);
  }
  const superAdmin = isSuperAdmin(email);
  let user = await readUser(env2, email);
  if (!user) {
    if (superAdmin) {
      user = await ensureSuperAdmin(env2);
      if (!user.passwordHash) {
        user.passwordHash = await hashPassword(password);
        await writeUser(env2, user);
      }
    } else {
      return jsonResponse({ error: "Incorrect email or password" }, 401);
    }
  }
  if (user.passwordHash && !await verifyPassword(password, user.passwordHash)) {
    return jsonResponse({ error: "Incorrect email or password" }, 401);
  }
  if (user.status && user.status !== "ACTIVE" && !superAdmin) {
    return jsonResponse({ error: "This account has been suspended" }, 403);
  }
  const role = superAdmin ? "ADMIN" : user.role;
  const token = await signSession(env2, {
    sub: user.id,
    email: user.email,
    role,
    exp: Date.now() + SESSION_TTL_SECONDS * 1e3
  });
  return jsonResponse({ user: publicUser({ ...user, role }) }, 200, {
    "Set-Cookie": sessionCookie(token, SESSION_TTL_SECONDS)
  });
}
__name(handleLogin, "handleLogin");
async function handleLogout() {
  return jsonResponse({ ok: true }, 200, { "Set-Cookie": clearSessionCookie() });
}
__name(handleLogout, "handleLogout");
async function handleMe(request, env2) {
  const cookies = parseCookies(request);
  const token = cookies[SESSION_COOKIE] || "";
  const payload = await verifySession(env2, token);
  if (!payload) return jsonResponse({ user: null });
  const stored = await readUser(env2, payload.email);
  const role = isSuperAdmin(payload.email) ? "ADMIN" : stored?.role || payload.role || "USER";
  return jsonResponse({
    user: {
      id: stored?.id || payload.sub,
      email: payload.email,
      username: stored?.username || payload.email.split("@")[0],
      name: stored?.name || payload.email.split("@")[0],
      role,
      createdAt: stored?.createdAt || (/* @__PURE__ */ new Date()).toISOString()
    }
  });
}
__name(handleMe, "handleMe");
var FALLBACK_CATALOG = [
  {
    id: "multi-floor-house",
    title: "Multi-Floor Modern House",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/TwoSidedPlane/glTF-Binary/TwoSidedPlane.glb",
    description: "Three-level modern family house with an open-plan ground floor, a first-floor bedroom suite and a rooftop terrace.",
    tags: ["house", "multi-floor", "modern", "architecture", "walkthrough", "interior", "residential"],
    floorHeights: [0, 3.1, 6.2],
    parts: ["Kitchen Island", "Living Room Sofa", "Coffee Table", "Bed Frame", "Roof Terrace", "Staircase"],
    license: "CC0-1.0",
    author: "Panda Draft / Poly Haven CC0",
    source: "warehouse"
  },
  {
    id: "modern-pavilion",
    title: "Glass Pavilion Villa",
    category: "architecture",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/Box/glTF-Binary/Box.glb",
    description: "Single-storey glass pavilion with full-height glazing and a floating roof.",
    tags: ["villa", "pavilion", "glass", "minimalist", "architecture"],
    floorHeights: [0, 3.2],
    parts: ["Glass Wall", "Floating Roof", "Terrace Deck"],
    license: "CC0-1.0",
    author: "Khronos glTF Sample Assets (CC0)",
    source: "warehouse"
  },
  {
    id: "sports-car-apex-gt",
    title: "Apex GT Sports Car",
    category: "automotive",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CarConcept/glTF-Binary/CarConcept.glb",
    description: "Interactive 3/4 coupe for the Mechanic Lab: hood toggle, engine dismantling, exploded view, X-Ray and headlight toggles.",
    tags: ["car", "automotive", "sports car", "coupe", "mechanic", "glb"],
    floorHeights: [],
    parts: ["Hood Panel", "Engine Block", "Piston Assembly", "Air Filter", "Alternator", "Radiator", "Battery", "Front-Left Wheel", "Front-Right Wheel", "Brake Caliper", "Windshield", "Cabin Shell"],
    license: "CC0-1.0",
    author: "Khronos glTF Sample Assets (CC0)",
    source: "warehouse"
  },
  {
    id: "inline4-engine",
    title: "Inline-4 Turbo Engine",
    category: "automotive",
    glbUrl: "https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMilkTruck/glTF-Binary/CesiumMilkTruck.glb",
    description: "Dismantlable 2.0L inline-4 turbo engine block with pistons, intake, alternator and cooling pack.",
    tags: ["engine", "automotive", "inline-4", "turbo", "powertrain", "dismantle"],
    floorHeights: [],
    parts: ["Engine Block", "Piston Assembly", "Air Filter", "Alternator", "Radiator", "Battery"],
    license: "CC0-1.0",
    author: "Panda Draft / Khronos CC0",
    source: "warehouse"
  }
];
function resolveGlbUrl(raw, repo, branch) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  return `https://raw.githubusercontent.com/${repo}/${branch}/${value.replace(/^\/+/, "")}`;
}
__name(resolveGlbUrl, "resolveGlbUrl");
function normalizeModel(raw, repo, branch, fallbackId) {
  const title2 = typeof raw.title === "string" ? raw.title : typeof raw.name === "string" ? raw.name : "";
  const glb = typeof raw.glbUrl === "string" ? raw.glbUrl : typeof raw.glb === "string" ? raw.glb : typeof raw.url === "string" ? raw.url : "";
  if (!title2 || !glb) return null;
  return {
    id: typeof raw.id === "string" && raw.id ? raw.id : fallbackId,
    title: title2,
    category: typeof raw.category === "string" ? raw.category.toLowerCase() : "other",
    glbUrl: resolveGlbUrl(glb, repo, branch),
    description: typeof raw.description === "string" ? raw.description : "",
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === "string") : [],
    floorHeights: Array.isArray(raw.floorHeights) ? raw.floorHeights.filter((f) => typeof f === "number") : [],
    parts: Array.isArray(raw.parts) ? raw.parts.filter((p) => typeof p === "string") : [],
    license: typeof raw.license === "string" ? raw.license : "CC0-1.0",
    author: typeof raw.author === "string" ? raw.author : "",
    sizeBytes: typeof raw.sizeBytes === "number" ? raw.sizeBytes : void 0,
    source: typeof raw.source === "string" ? raw.source : "github"
  };
}
__name(normalizeModel, "normalizeModel");
var catalogMemoryCache = { key: "", at: 0, models: [] };
async function fetchCatalog(env2, requestUrl) {
  const repo = (env2.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  const branch = (env2.GITHUB_MODELS_BRANCH || "main").trim();
  const key = `${repo}@${branch}`;
  const now = Date.now();
  if (catalogMemoryCache.key === key && now - catalogMemoryCache.at < CATALOG_CACHE_TTL_SECONDS * 1e3) {
    return catalogMemoryCache.models;
  }
  try {
    const cached = await caches.default.match(new Request(`${requestUrl.origin}/__cache__/catalog/${key}`));
    if (cached) return await cached.json();
  } catch {
  }
  try {
    const headers = { Accept: "application/json", "User-Agent": "PandaDraft-Worker" };
    if (env2.GITHUB_MODELS_TOKEN) headers.Authorization = `Bearer ${env2.GITHUB_MODELS_TOKEN}`;
    const response = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/catalog.json`, { headers });
    if (response.ok) {
      const parsed = await response.json();
      const list = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.models) ? parsed.models : [];
      const models = list.map((entry, index) => entry && typeof entry === "object" ? normalizeModel(entry, repo, branch, `model-${index}`) : null).filter(Boolean);
      if (models.length > 0) {
        catalogMemoryCache = { key, at: now, models };
        try {
          await caches.default.put(
            new Request(`${requestUrl.origin}/__cache__/catalog/${key}`),
            new Response(JSON.stringify(models), { headers: { "Content-Type": "application/json", "Cache-Control": `public, max-age=${CATALOG_CACHE_TTL_SECONDS}` } })
          );
        } catch {
        }
        return models;
      }
    }
  } catch {
  }
  return FALLBACK_CATALOG.map((m) => ({ ...m, source: "fallback" }));
}
__name(fetchCatalog, "fetchCatalog");
async function handleModelsSearch(requestUrl, env2) {
  const q = (requestUrl.searchParams.get("q") || "").trim().toLowerCase();
  const category = (requestUrl.searchParams.get("category") || "").replace(/[<>]/g, "").trim().toLowerCase();
  const catalog = await fetchCatalog(env2, requestUrl);
  const filtered = catalog.filter((model) => {
    if (category && category !== "all" && String(model.category).toLowerCase() !== category) return false;
    if (!q) return true;
    const haystack = [model.title, model.category, model.description || "", ...model.tags || [], ...model.parts || []].join(" ").toLowerCase();
    return q.split(/\s+/).every((token) => haystack.includes(token));
  });
  return jsonResponse({ models: filtered, total: filtered.length, query: q, category, sources: Array.from(new Set(filtered.map((m) => m.source || "warehouse"))) }, 200, {
    "Cache-Control": "public, max-age=60"
  });
}
__name(handleModelsSearch, "handleModelsSearch");
async function handleModelsStream(requestUrl, env2) {
  const rawUrl = requestUrl.searchParams.get("url");
  const rawFile = requestUrl.searchParams.get("file");
  if (!rawUrl && !rawFile) return jsonResponse({ error: "Missing url or file query parameter" }, 400);
  const repo = (env2.GITHUB_MODELS_REPO || DEFAULT_REPO).trim();
  const branch = (env2.GITHUB_MODELS_BRANCH || "main").trim();
  let target = rawUrl || "";
  if (!target) {
    const cleaned = String(rawFile || "").trim().replace(/^\/+/, "");
    if (!cleaned || cleaned.includes("..") || !/\.glb(?:\.cc)?(?:\?|$)/i.test(cleaned)) {
      return jsonResponse({ error: "file must be a relative .glb path" }, 400);
    }
    target = `https://raw.githubusercontent.com/${repo}/${branch}/${cleaned}`;
  }
  let parsed;
  try {
    parsed = new URL(target);
  } catch {
    return jsonResponse({ error: "Invalid url parameter" }, 400);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return jsonResponse({ error: "Only http(s) URLs are supported" }, 400);
  if (!/\.glb(?:\.cc)?(?:\?|$)/i.test(parsed.pathname + parsed.search)) return jsonResponse({ error: "Only .glb model files can be streamed" }, 400);
  if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.0\.0\.0|\[::1\])/i.test(parsed.hostname)) {
    return jsonResponse({ error: "Private/loopback URLs are not allowed" }, 403);
  }
  const cacheKey = new Request(`${requestUrl.origin}/__cache__/glb/${encodeURIComponent(parsed.toString())}`);
  try {
    const cached = await caches.default.match(cacheKey);
    if (cached) return cached;
  } catch {
  }
  const headers = { Accept: "model/gltf-binary,*/*" };
  if (env2.GITHUB_MODELS_TOKEN && parsed.hostname === "raw.githubusercontent.com" && parsed.pathname.startsWith(`/${repo}/`)) {
    headers.Authorization = `Bearer ${env2.GITHUB_MODELS_TOKEN}`;
  }
  let upstream;
  try {
    upstream = await fetch(parsed.toString(), { headers });
  } catch {
    return jsonResponse({ error: "Unable to reach the model origin" }, 502);
  }
  if (!upstream.ok || !upstream.body) {
    return jsonResponse({ error: `Model origin returned ${upstream.status}` }, upstream.status === 404 ? 404 : 502);
  }
  const outHeaders = new Headers(upstream.headers);
  outHeaders.set("Content-Type", "model/gltf-binary");
  outHeaders.set("Access-Control-Allow-Origin", "*");
  outHeaders.set("Access-Control-Expose-Headers", "Content-Length, Content-Type, Content-Encoding");
  outHeaders.set("Cache-Control", "public, max-age=86400");
  outHeaders.delete("x-frame-options");
  outHeaders.delete("content-disposition");
  const response = new Response(upstream.body, { status: 200, headers: outHeaders });
  try {
    await caches.default.put(cacheKey, response.clone());
  } catch {
  }
  return response;
}
__name(handleModelsStream, "handleModelsStream");
async function handleApi(request, env2, url) {
  const method = request.method.toUpperCase();
  const path = url.pathname.replace(/\/+$/, "");
  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (path === "/api/auth/signup" || path === "/api/auth/register") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleSignup(request, env2);
  }
  if (path === "/api/auth/login") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleLogin(request, env2);
  }
  if (path === "/api/auth/logout") {
    if (method !== "POST") return jsonResponse({ error: "Method not allowed" }, 405, { Allow: "POST, OPTIONS" });
    return handleLogout();
  }
  if (path === "/api/auth/me") {
    return handleMe(request, env2);
  }
  if (path === "/api/models/search") {
    return handleModelsSearch(url, env2);
  }
  if (path === "/api/models/stream") {
    return handleModelsStream(url, env2);
  }
  if (path === "/api/health" || path === "/health") {
    return jsonResponse({ ok: true, service: "panda-draft-worker", time: (/* @__PURE__ */ new Date()).toISOString() });
  }
  return jsonResponse({ error: "Not found" }, 404);
}
__name(handleApi, "handleApi");
var worker_default = {
  async fetch(request, env2, ctx) {
    const url = new URL(request.url);
    if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/health") {
      try {
        return await handleApi(request, env2, url);
      } catch (error) {
        console.error("[panda-draft-worker] api error", error);
        return jsonResponse({ error: "Internal server error" }, 500);
      }
    }
    if (env2 && env2.ASSETS && typeof env2.ASSETS.fetch === "function") {
      return env2.ASSETS.fetch(request);
    }
    return new Response("Panda Draft Worker: static assets binding (ASSETS) is not configured.", { status: 500 });
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map
