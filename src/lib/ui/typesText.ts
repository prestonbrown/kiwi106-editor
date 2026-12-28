/** Whether keys pressed on this element are text being typed, and so not shortcuts. */
export const typesText = (target: EventTarget | null): boolean =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && ['text', 'search'].includes(target.type));
