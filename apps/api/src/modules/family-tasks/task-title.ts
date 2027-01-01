/** Text of a family task: trimmed, inner spaces collapsed, 1 to 200 characters. */
export const TASK_TITLE_MAX_LENGTH = 200;

export interface TaskTitle {
  title: string;
  /** Tells that two requests are the same task: case does not matter. */
  titleKey: string;
}

/** Returns null when the text cannot be used, so the caller can answer with a message code. */
export function normalizeTaskTitle(input: unknown): TaskTitle | null {
  if (typeof input !== 'string' || input.includes('\0')) return null;
  const title = input.replace(/\s+/g, ' ').trim();
  if (title.length === 0 || title.length > TASK_TITLE_MAX_LENGTH) return null;
  return { title, titleKey: title.toLowerCase() };
}
