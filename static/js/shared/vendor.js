const pending = new Map();

export function loadVendor(name) {
  if (!pending.has(name)) pending.set(name, new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = '/static/vendor/' + name;
    script.onload = resolve;
    script.onerror = () => {
      pending.delete(name);
      reject(new Error('Confira a conexão e tente novamente.'));
    };
    document.head.append(script);
  }));
  return pending.get(name);
}
