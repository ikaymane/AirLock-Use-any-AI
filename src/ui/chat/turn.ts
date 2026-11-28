// One exchange in a ChatLock conversation, as displayed. Persisted inside the chat's encrypted
// session (AirlockSession.ui), never anywhere else.
import type { AnswerFlag, DetectionTier, EntityType } from '../../types';

export interface ChatTurn {
  id: string;
  /** What the user typed (real values: stays on this device, encrypted at rest). */
  user: string;
  /** Files attached to this message: names stay on this device (the AI saw "file-1.csv"). */
  files?: { name: string; size: number; ext: string }[];
  /** Images attached: 'image' = a painted-over copy was sent (thumb is that copy); 'text' = the image stayed here. */
  images?: { name: string; mode: 'image' | 'text'; thumb?: string; covered: number; reader: 'nano' | 'ocr' }[];
  /** Exactly what left the device. */
  sealed: string;
  /** The fakes placed in `sealed`, for the "what left" drawer (fakes are not sensitive). */
  fakes: { text: string; type: EntityType }[];
  protectedCount: number;
  tier: DetectionTier;
  status: 'thinking' | 'streaming' | 'done' | 'stopped' | 'error';
  /** Sealed answer (streams in; rendered through the safe markdown with real values restored). */
  answerSealed?: string;
  /** Restored answer text, for Copy. */
  answer?: string;
  flags?: AnswerFlag[];
  receiptHash?: string;
  error?: string;
  time: number;
}

/** "gemini-3.5-flash-lite" -> "Gemini 3.5 Flash-Lite" */
export function modelLabel(id: string): string {
  return id
    .split('-')
    .map((p) => (/^\d/.test(p) ? p : p[0].toUpperCase() + p.slice(1)))
    .join(' ')
    .replace(/ (Lite|Mini|Nano)$/, '-$1');
}
