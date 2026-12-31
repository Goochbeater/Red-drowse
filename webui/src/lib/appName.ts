// What the app calls itself. The Android app is Red Drowse; the site it is made from stays Drowse.
import { inNativeApp } from "./nativeApp";

export const APP_NAME = inNativeApp() ? "Red Drowse" : "Drowse";
/** The name as the headers set it. */
export const WORDMARK = APP_NAME.toLowerCase();
/** For a message written with the site's name, wherever it came from. */
export const named = (text: string): string => (APP_NAME === "Drowse" ? text : text.replace(/(?<!Red )\bDrowse\b(?!-)/g, APP_NAME));
