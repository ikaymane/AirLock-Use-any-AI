// Read-only check of Chrome's built-in model status, for the header badge.
// (No inference happens here; inference goes through Firebase AI Logic in models.ts.)
export type NanoStatus = 'available' | 'downloadable' | 'downloading' | 'unavailable' | 'unsupported';

export async function nanoStatus(): Promise<NanoStatus> {
  const LM = (globalThis as any).LanguageModel;
  if (!LM?.availability) return 'unsupported';
  try {
    return (await LM.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }] })) as NanoStatus;
  } catch {
    return 'unavailable';
  }
}

/** Whether Gemini Nano on this device accepts images (Chrome's multimodal Prompt API). */
export async function nanoImageStatus(): Promise<NanoStatus> {
  const LM = (globalThis as any).LanguageModel;
  if (!LM?.availability) return 'unsupported';
  try {
    return (await LM.availability({ expectedInputs: [{ type: 'text', languages: ['en'] }, { type: 'image' }] })) as NanoStatus;
  } catch {
    return 'unavailable';
  }
}
