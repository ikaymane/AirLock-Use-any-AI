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

const localBySchema = new Map<string, GenerativeModel>();
const LOCAL_CREATE = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

/** The SDK reads `promptOptions` (the JSON schema Nano must follow) from the MODEL, not from each call:
 *  passed per call it was ignored, Nano answered in prose, and the Nano tier silently fell back to rules. */
function getLocal(jsonSchema: object | null = null): GenerativeModel {
  if (!jsonSchema) {
    if (local) return local;
    return (local = getGenerativeModel(aiService(), { mode: InferenceMode.ONLY_ON_DEVICE, onDeviceParams: { createOptions: LOCAL_CREATE } as any }));
  }
  const key = JSON.stringify(jsonSchema);
  let m = localBySchema.get(key);
  if (!m)
    localBySchema.set(
      key,
      (m = getGenerativeModel(aiService(), {
        mode: InferenceMode.ONLY_ON_DEVICE,
        onDeviceParams: { createOptions: LOCAL_CREATE, promptOptions: { responseConstraint: jsonSchema } } as any,
      })),
    );
  return m;
}

let localVision: GenerativeModel | null = null;
/** Gemini Nano with image input (Chrome's multimodal Prompt API). Same door: ONLY_ON_DEVICE. */
function getLocalVision(): GenerativeModel {
  if (localVision) return localVision;
  localVision = getGenerativeModel(aiService(), {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: {
      createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }], expectedOutputs: [{ type: 'text', languages: ['en'] }] },
    } as any,
  });
  return localVision;
}

const READ_IMAGE = `Read this image for a privacy tool running on the user's device.
1. Transcribe ALL text in it exactly as written (keep line breaks, numbers, names, codes).
2. Then, after a line "---", describe in 1-3 sentences what the image shows (a chart, a form, a receipt, a screenshot...), including any numbers a chart shows.
Output only these two parts.`;

/** The image is read by Gemini Nano on this device; the text it returns is then sealed like a message. */
export async function localReadImage(image: Blob, timeoutMs = 60000): Promise<string> {
  const data = await blobBase64(image);
  const call = getLocalVision().generateContent([READ_IMAGE, { type: 'inlineData' as const, inlineData: { mimeType: image.type || 'image/png', data } }]);
  const res = await withTimeout(call, timeoutMs, 'Gemini Nano timed out reading the image');
  const src = (res.response as any).inferenceSource;
  if (src && src !== 'on_device') throw new Error(`Refusing non-local result (${src})`); // the raw image must never reach the cloud
  return res.response.text();
}

async function blobBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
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
  const call = getLocal(jsonSchema).generateContent(prompt);
  const res = await withTimeout(call, timeoutMs, 'Gemini Nano timed out');
  const src = (res.response as any).inferenceSource;
  if (src && src !== 'on_device') throw new Error(`Refusing non-local result (${src})`); // belt and braces for invariant I1
  return res.response.text();
}

/** Cloud reasoning. Callers must pass SEALED text only (pipeline enforces gate first). */
/** An image that passed the image gate (painted over, re-checked, re-encoded): the only kind allowed out. */
export interface SealedImage {
  mime: string;
  b64: string;
}

const message = (sealed: string, images?: SealedImage[]) => (images?.length ? [sealed, ...images.map((i) => ({ type: 'inlineData' as const, inlineData: { mimeType: i.mime, data: i.b64 } }))] : sealed);

export async function cloudChat(history: Content[], sealedMessage: string, images?: SealedImage[]): Promise<{ text: string; source: string }> {
  const chat: ChatSession = getCloud().startChat({ history });
  const res = await withTimeout(chat.sendMessage(message(sealedMessage, images)), 60000, 'Cloud model timed out');
  return { text: res.response.text(), source: (res.response as any).inferenceSource ?? 'in_cloud' };
}

/** Cloud reasoning, streamed. Same rule: SEALED text only. `onText` gets the full sealed text so far. */
export async function cloudChatStream(
  history: Content[],
  sealedMessage: string,
  onText: (sealedSoFar: string) => void,
  signal?: AbortSignal,
  images?: SealedImage[],
): Promise<{ text: string; source: string }> {
  const chat: ChatSession = getCloud().startChat({ history });
  const run = (async () => {
    const res = await chat.sendMessageStream(message(sealedMessage, images));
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
