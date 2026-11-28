// The ONLY file allowed to create model instances (enforced by a test).
// Two doors, never mixed:
//   local  -> InferenceMode.ONLY_ON_DEVICE  (Gemini Nano in Chrome; raw text allowed)
//   cloud  -> InferenceMode.ONLY_IN_CLOUD   (Gemini in the cloud; sealed text only)
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { CustomProvider, initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel, type ChatSession, type Content } from 'firebase/ai';

const env = import.meta.env;
export const CLOUD_MODEL: string = env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';

const SYSTEM = `You are a helpful assistant inside Airlock, a privacy layer.
Some names, emails, phone numbers, IDs, dates and company names in the user's message are realistic placeholders.
Treat them as real, and ALWAYS repeat them EXACTLY as written: same spelling, same format, same digits. Never translate, abbreviate or reformat them.`;

let app: FirebaseApp | null = null;
let local: GenerativeModel | null = null;
let cloud: GenerativeModel | null = null;

/** App Check proves requests come from this app, so the public Firebase key can't be used to spend our Gemini quota. */
export const appCheckEnabled = (): boolean => Boolean(env.VITE_RECAPTCHA_ENTERPRISE_KEY);

export function firebaseConfigured(): boolean {
  const base = Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID);
  // Fail closed: a production build never talks to the cloud without App Check.
  return base && (Boolean(env.DEV) || appCheckEnabled());
}

// App Check debug mode: development builds on localhost ONLY (a debug token bypasses attestation).
//   VITE_APPCHECK_DEBUG=true          -> each browser generates its own token, printed in the console
//   APPCHECK_DEBUG_TOKEN=<uuid>       -> one token registered once, shared by every dev browser/teammate.
//                                        In .env.local (gitignored), WITHOUT the VITE_ prefix: vite.config
//                                        injects it into the dev server only and fails any build that contains it.
declare const __APPCHECK_DEBUG_TOKEN__: string;
const LOCALHOST = ['localhost', '127.0.0.1', '[::1]'];
const debugAppCheck = (): boolean | string =>
  Boolean(env.DEV) && LOCALHOST.includes(globalThis.location?.hostname ?? '')
    ? __APPCHECK_DEBUG_TOKEN__ || env.VITE_APPCHECK_DEBUG === 'true'
    : false;

/** Limited-use App Check tokens = replay protection (one short-lived token per request; Web SDK >= 12.14). */
const aiService = () =>
  getAI(ensureApp(), { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: appCheckEnabled() || Boolean(debugAppCheck()) } as any);

function ensureApp(): FirebaseApp {
  if (app) return app;
  if (!firebaseConfigured())
    throw new Error(env.DEV ? 'Firebase is not configured (.env.local)' : 'Cloud disabled: App Check (VITE_RECAPTCHA_ENTERPRISE_KEY) is required in production');
  const firebaseApp = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  const debug = debugAppCheck();
  if (debug) {
    // must be set BEFORE initializeAppCheck; the SDK then exchanges the registered debug token
    Object.assign(globalThis, { FIREBASE_APPCHECK_DEBUG_TOKEN: debug });
    initializeAppCheck(firebaseApp, {
      // With a reCAPTCHA key, dev runs the same provider as production; without one, a placeholder
      // (never called in debug mode: the SDK uses the debug token exchange instead).
      provider: env.VITE_RECAPTCHA_ENTERPRISE_KEY
        ? new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_KEY)
        : new CustomProvider({ getToken: async () => { throw new Error('App Check debug mode is inactive'); } }),
      isTokenAutoRefreshEnabled: true,
    });
  } else if (env.VITE_RECAPTCHA_ENTERPRISE_KEY) {
    initializeAppCheck(firebaseApp, {
      provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_KEY),
      isTokenAutoRefreshEnabled: true,
    });
  }
  app = firebaseApp;
  return app;
}

function getLocal(): GenerativeModel {
  if (local) return local;
  const ai = aiService();
  local = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] } as any },
  });
  return local;
}

function getCloud(): GenerativeModel {
  if (cloud) return cloud;
  const ai = aiService();
  cloud = getGenerativeModel(ai, { mode: InferenceMode.ONLY_IN_CLOUD, inCloudParams: { model: CLOUD_MODEL, systemInstruction: SYSTEM } });
  return cloud;
}

/** Must be called from a click: may download Gemini Nano. */
export async function enableOnDevice(onProgress?: (p: number) => void): Promise<void> {
  const m = getLocal() as any;
  if (typeof m.initializeDeviceModel === 'function') await m.initializeDeviceModel(onProgress);
}

export async function localGenerate(prompt: string, jsonSchema: object | null, timeoutMs: number): Promise<string> {
  const model = getLocal();
  const call = model.generateContent(
    prompt,
    jsonSchema ? ({ onDeviceParams: { promptOptions: { responseConstraint: jsonSchema } } } as any) : undefined,
  );
  const res = await withTimeout(call, timeoutMs, 'Gemini Nano timed out');
  const src = (res.response as any).inferenceSource;
  if (src && src !== 'on_device') throw new Error(`Refusing non-local result (${src})`); // belt and braces for invariant I1
  return res.response.text();
}

/** Cloud reasoning. Callers must pass SEALED text only (pipeline enforces gate first). */
export async function cloudChat(history: Content[], sealedMessage: string): Promise<{ text: string; source: string }> {
  const chat: ChatSession = getCloud().startChat({ history });
  const res = await withTimeout(chat.sendMessage(sealedMessage), 60000, 'Cloud model timed out');
  return { text: res.response.text(), source: (res.response as any).inferenceSource ?? 'in_cloud' };
}

/** Cloud reasoning, streamed. Same rule: SEALED text only. `onText` gets the full sealed text so far. */
export async function cloudChatStream(
  history: Content[],
  sealedMessage: string,
  onText: (sealedSoFar: string) => void,
  signal?: AbortSignal,
): Promise<{ text: string; source: string }> {
  const chat: ChatSession = getCloud().startChat({ history });
  const run = (async () => {
    const res = await chat.sendMessageStream(sealedMessage);
    let text = '';
    for await (const chunk of res.stream) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      text += chunk.text();
      onText(text);
    }
    const final = await res.response;
    return { text: final.text() || text, source: (final as any).inferenceSource ?? 'in_cloud' };
  })();
  return withTimeout(run, 90000, 'Cloud model timed out');
}

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    p.then((v) => (clearTimeout(t), resolve(v)), (e) => (clearTimeout(t), reject(e)));
  });
}
