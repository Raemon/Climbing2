// Settings and saved runs. Reads and writes quietly do nothing where the browser blocks storage.
const address = key => 'chalkline.' + key;

export const store = {
  get(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(address(key))) ?? fallback;
    } catch {
      return fallback;
    }
  },

  set(key, value) {
    try {
      localStorage.setItem(address(key), JSON.stringify(value));
    } catch {
      /* storage off */
    }
  },
};
