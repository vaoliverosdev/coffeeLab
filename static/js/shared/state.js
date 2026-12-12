const state = {
  googleClientId: null,
  token: localStorage.getItem('coffee_lab_token') || null,
  user: (() => {
    try {
      const savedUser = localStorage.getItem('coffee_lab_user');
      return savedUser ? JSON.parse(savedUser) : null;
    } catch {
      return null;
    }
  })(),
  coffees: [],
  stockItems: [],
  recipes: [],
  extractions: [],
  sensoryLogs: [],
  filterFav: false,
  recipeFilterFav: false,
};

export { state };
