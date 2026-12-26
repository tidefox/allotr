// A view can be dragged into a pop-out window (and back) after it has mounted:
// its DOM is adopted by the other document, so whatever was tied to the old
// document or window has to be set up again in the new one.

/** Runs `attach` for the element's document now and after each move; returns a function that stops and cleans up. */
export function followWindow(
  el: HTMLElement,
  attach: (doc: Document) => () => void,
): () => void {
  let detach = attach(el.doc);
  const unregister = el.onWindowMigrated(() => {
    detach();
    detach = attach(el.doc);
  });
  return () => {
    unregister();
    detach();
  };
}
