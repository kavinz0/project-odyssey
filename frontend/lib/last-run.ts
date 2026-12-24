const KEY = "odyssey.run";

/** The run opened last in this tab, so that a reload returns to it. */
export const lastRun = {
  get: () => (typeof sessionStorage === "undefined" ? null : sessionStorage.getItem(KEY)),
  set: (id: string | null) => (id ? sessionStorage.setItem(KEY, id) : sessionStorage.removeItem(KEY)),
};
