const USER = 'coffee_lab_user';
const TOKEN = 'coffee_lab_token';

function readUser() {
  try { return JSON.parse(localStorage.getItem(USER)); }
  catch { return null; }
}

function accountData() {
  return {
    coffees: [], stockItems: [], recipes: [], extractions: [], sensoryLogs: [],
    filterFav: false, recipeFilterFav: false,
  };
}

export const state = {
  googleClientId: null,
  token: localStorage.getItem(TOKEN),
  user: readUser(),
  ...accountData(),
};

export function setUser(user) {
  if (state.user?.id !== user?.id) Object.assign(state, accountData());
  state.user = user;
  if (user) localStorage.setItem(USER, JSON.stringify(user));
  else localStorage.removeItem(USER);
}

export function setToken(token) {
  state.token = token;
  if (token) localStorage.setItem(TOKEN, token);
  else localStorage.removeItem(TOKEN);
}

export function setSession(token, user) {
  setUser(user);
  setToken(token);
  if (!token) Object.assign(state, accountData());
}

// Only the latest request in the same account may replace a collection.
/** @param {'recipes'|'coffees'|'stockItems'} collection */
export function collectionLoader(collection) {
  let revision = 0;
  return async function load(request, render, onError, target) {
    const ticket = ++revision;
    const token = state.token;
    const current = () => ticket === revision && token === state.token;
    target?.setAttribute('aria-busy', 'true');
    try {
      const rows = await request();
      if (!current()) return;
      state[collection] = rows;
      render();
    } catch (error) {
      if (current()) onError(error);
    } finally {
      if (ticket === revision) target?.setAttribute('aria-busy', 'false');
    }
  };
}
