/** A phone or a tablet, where the page shares the little memory there is with the model. (An iPad says that it is a Mac, and no Mac has a touch screen.) */
export const handheld = (): boolean => typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1));
