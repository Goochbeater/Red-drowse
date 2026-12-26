const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/** What is added to a text that is being written on: a space goes before it where its first word would run into the last one. */
export function joined(before: string, text: string): string {
  const last = [...before].at(-1) ?? " ", first = [...text][0] ?? " ";
  if (/\s/u.test(last) || /[\s.,;:!?…)\]}%”]/u.test(first) || /^['’](?:s|t|re|ve|ll|d|m)\b/iu.test(text) || CJK.test(last) || CJK.test(first) || /[([{“‘]/u.test(last)) return text;
  return ` ${text}`;
}

/** A passage that was edited in place, with the space it begins with (the field shows it, and hands it back trimmed). */
export const kept = (was: string, now: string): string => `${/^\s*/u.exec(was)![0]}${now.trim()}`;
