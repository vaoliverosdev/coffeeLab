// Form nodes persist across hash navigation. Bind once and preserve focus and values.
export function initCalculator() {
  const coffee = document.getElementById('motor-coffee');
  const ratio = document.getElementById('motor-ratio');
  const water = document.getElementById('motor-water');
  const motorFeedback = document.getElementById('motor-feedback');
  if (!coffee || !ratio || !water) return;

  function calculate(trigger) {
    let c = parseFloat(coffee.value) || 0;
    let r = parseFloat(ratio.value) || 0;
    let w = parseFloat(water.value) || 0;

    if (trigger === 'coffee' || trigger === 'ratio') {
      if (c > 0 && r > 0) {
        w = c * r;
        water.value = Math.round(w);
      }
    } else if (trigger === 'water') {
      if (w > 0 && r > 0) {
        c = w / r;
        coffee.value = c.toFixed(1);
      } else if (w > 0 && c > 0) {
        r = w / c;
        ratio.value = r.toFixed(1);
      }
    }

    if (motorFeedback) {
      if (w > 500) {
        motorFeedback.innerText = `Atenção: volume alto (1:${r.toFixed(1)}). Recomendamos engrossar a granulometria para evitar super-extração.`;
      } else if (w < 150 && w > 0) {
        motorFeedback.innerText = `Dica: volume baixo (1:${r.toFixed(1)}). Sugere-se moagem levemente mais fina para reter o fluxo.`;
      } else if (w > 0) {
        motorFeedback.innerText = `OK: proporção equilibrada 1:${r.toFixed(1)} calculada com sucesso.`;
      }
    }
  }

  coffee.addEventListener('input', () => calculate('coffee'));
  ratio.addEventListener('input', () => calculate('ratio'));
  water.addEventListener('input', () => calculate('water'));
}
