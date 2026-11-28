// The ONLY file allowed to create model instances (enforced by a test).
// Two doors, never mixed:
//   local  -> InferenceMode.ONLY_ON_DEVICE  (Gemini Nano in Chrome; raw text allowed)
//   cloud  -> InferenceMode.ONLY_IN_CLOUD   (Gemini in the cloud; sealed text only)
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, getGenerativeModel, GoogleAIBackend, InferenceMode, type GenerativeModel, type ChatSession, type Content } from 'firebase/ai';

const env = import.meta.env;
export const CLOUD_MODEL: string = env.VITE_CLOUD_MODEL || 'gemini-3.5-flash-lite';

const SYSTEM = `You are a helpful assistant inside Airlock, a privacy layer.
Some names, emails, phone numbers, IDs, dates and company names in the user's message are realistic placeholders.
Treat them as real, and ALWAYS repeat them EXACTLY as written: same spelling, same format, same digits. Never translate, abbreviate or reformat them.`;

let app: FirebaseApp | null = null;
let local: GenerativeModel | null = null;
let cloud: GenerativeModel | null = null;

export function firebaseConfigured(): boolean {
  return Boolean(env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID && env.VITE_FIREBASE_APP_ID);
}

function ensureApp(): FirebaseApp {
  if (app) return app;
  if (!firebaseConfigured()) throw new Error('Firebase is not configured (.env.local)');
  app = initializeApp({
    apiKey: env.VITE_FIREBASE_API_KEY,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: env.VITE_FIREBASE_PROJECT_ID,
    appId: env.VITE_FIREBASE_APP_ID,
  });
  if (env.VITE_APPCHECK_DEBUG === 'true') (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
  if (env.VITE_RECAPTCHA_ENTERPRISE_KEY) {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_KEY), isTokenAutoRefreshEnabled: true });
  }
  return app;
}

function getLocal(): GenerativeModel {
  if (local) return local;
  const ai = getAI(ensureApp(), { backend: new GoogleAIBackend() });
  local = getGenerativeModel(ai, {
    mode: InferenceMode.ONLY_ON_DEVICE,
    onDeviceParams: { createOptions: { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] } as any },
  });
  return local;
}

function getCloud(): GenerativeModel {
  if (cloud) return cloud;
  const ai = getAI(ensureApp(), { backend: new GoogleAIBackend() });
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

function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(msg)), ms);
    p.then((v) => (clearTimeout(t), resolve(v)), (e) => (clearTimeout(t), reject(e)));
  });
}
