// A model the Android app runs itself, with LiteRT-LM: it answers and its words carry their odds, but what happens
// inside it can't be read, so there is nothing to trace or steer.
export const PHONE_DEVICE = "LiteRT-LM";
export const runsOnPhone = (device: string | null | undefined): boolean => device === PHONE_DEVICE;
