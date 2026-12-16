import { state } from '../shared/state.js';
import { showToast, escapeHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

window.consumptionChart = null;

window.methodsChart = null;

let statsRequest = 0;
async function fetchAndRenderStats() {
  if (!state.token || location.hash !== '#/stats') return;

  try {
    const token = state.token;
    const request = ++statsRequest;
    const select = document.getElementById('stats-filter-method');
    const params = new URLSearchParams({
      period: document.getElementById('stats-filter-time').value,
      method: select.value,
      profile: document.getElementById('stats-filter-profile').value,
    });
    const data = await apiFetch('/api/stats?' + params);
    if (request !== statsRequest || token !== state.token || location.hash !== '#/stats') return;
    const {totalExtractions,totalConsumption,missingDose,water,measured,favMethod,favCoffeeName,
      monthlyData,methodCounts,countsByDay,today,cold,choices} = data;
    const selected = select.value;
    select.replaceChildren(new Option('Todos', 'all'));
    for (const name of choices) select.add(new Option(name, name));
    select.value = choices.includes(selected) ? selected : 'all';

    const section = document.getElementById('cold-stats');
    section.hidden = !cold.count;
    section.replaceChildren();
    if (cold.count) {
      const add = (tag, line) => {
        const node = document.createElement(tag);
        node.textContent = line;
        section.append(node);
      };
      add('h2','Cold Brew · '+cold.count);
      add('p','Infusão média · '+cold.hours.toFixed(1)+' h');
      if (cold.ratio) add('p','Proporção mais usada · '+cold.ratio);
      if (cold.volume != null) add('p','Filtrado médio · '+cold.filtered+' ml · Volume final médio '+cold.volume+' ml');
      if (cold.best) add('p','Maior nota · '+cold.best.name+' · '+cold.best.rating+'/5');
      for (const row of cold.recent) add('small',(row.name || 'Café')+' · '+row.hours.toFixed(1)+' h · '+(row.rating ? row.rating+'/5' : 'Sem nota'));
    }
    // --- RENDERIZAÇÃO ---
    const cardsContainer = document.getElementById('stats-summary-cards');
    if (cardsContainer) {
      cardsContainer.innerHTML = `
                    <div class="card" style="padding: 16px;">
                        <div style="font-size: 12px; color: var(--text-secondary);">Extrações no
    Período</div>
                        <div style="font-size: 26px; font-weight: 700; color:
    var(--text);">${escapeHTML(totalExtractions)}</div>
                    </div>
                    <div class="card" style="padding: 16px;">
                        <div style="font-size: 12px; color: var(--text-secondary);">Consumo
    (Filtro)</div>
                        <div style="font-size: 26px; font-weight: 700; color:
    var(--accent);">${totalExtractions && missingDose === totalExtractions ? '—' : totalConsumption.toLocaleString('pt-BR') + ' g'}</div>
                        ${missingDose ? '<small>' + missingDose + ' sem dose registrada</small>' : ''}
                    </div>
                    <div class="card" style="padding:16px">
                        <small>Água informada</small>
                        <div style="font-size:24px;font-weight:700">${measured ? water.toLocaleString('pt-BR') + ' g' : '—'}</div>
                        <small>${measured} de ${totalExtractions} preparos</small>
                    </div>
                    <div class="card" style="padding: 16px;">
                        <div style="font-size: 12px; color: var(--text-secondary);">Método mais usado</div>
                        <div style="font-size: 18px; font-weight: 700; color: var(--text); margin-top:
    6px;">${escapeHTML(favMethod)}</div>
                    </div>
                    <div class="card" style="padding: 16px;">
                        <div style="font-size: 12px; color: var(--text-secondary);">Café mais preparado</div>
                        <div style="font-size: 18px; font-weight: 700; color: var(--text); margin-top: 6px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${escapeHTML(favCoffeeName)}</div>
                    </div>
                `;
    }

    renderCoffeeActivityCalendar(countsByDay, today);
    renderCharts(monthlyData, methodCounts);
  } catch (err) {
    console.error(err);
    showToast('Erro ao processar estatísticas.', 'error');
  }
}

function renderCoffeeActivityCalendar(countsByDay, date) {
  const container = document.getElementById('coffee-activity-calendar');
  const summary = document.getElementById('coffee-calendar-summary');
  if (!container) return;

  const today = new Date(date);
  const days = [];
  for (let i = 41; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(today.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    const count = countsByDay[key] || 0;
    const level = count === 0 ? 0 : count === 1 ? 1 : count === 2 ? 2 : count === 3 ? 3 : 4;
    days.push({ key, date: d, count, level });
  }

  const activeDays = days.filter((day) => day.count > 0).length;
  const totalCups = days.reduce((sum, day) => sum + day.count, 0);
  if (summary) {
    const daysLabel = activeDays === 1 ? '1 dia ativo' : activeDays + ' dias ativos';
    const cupsLabel = totalCups === 1 ? '1 café' : totalCups + ' cafés';
    summary.innerText = daysLabel + ' · ' + cupsLabel;
  }

  container.innerHTML = days
    .map((day) => {
      const label = day.date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: 'UTC' });
      const title = `${label}: ${day.count} ${day.count===1?'café':'cafés'}`;
      return `<div class="coffee-day-cell ${day.count ? `level-${day.level}` : 'empty'}" data-count="${day.count || ''}" title="${title}"><span aria-hidden="true">${day.date.getUTCDate()}</span><span class="lab-sr">${title}</span></div>`;
    })
    .join('');
}

function drawFallbackChart(canvas, labels, values, title) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.parentElement?.getBoundingClientRect();
  const width = Math.max(320, Math.floor(rect?.width || canvas.clientWidth || 420));
  const height = Math.max(260, Math.floor(rect?.height || canvas.clientHeight || 280));
  const dpr = window.devicePixelRatio || 1;
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const textColor = isDark ? '#f4f4f5' : '#1a1a1e';
  const mutedColor = isDark ? '#a1a1aa' : '#62626a';
  const gridColor = isDark ? '#27272a' : '#e4e4e7';
  const accentColor = isDark ? '#a1785e' : '#6f4e37';
  const safeLabels = labels.length ? labels : ['Sem dados'];
  const safeValues = values.length ? values : [0];
  const maxValue = Math.max(...safeValues, 1);
  const padding = 42;
  const barAreaWidth = width - padding * 2;
  const barAreaHeight = height - padding * 2 - 18;
  const barWidth = Math.max(12, (barAreaWidth / safeValues.length) * 0.58);

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = textColor;
  ctx.font = '600 13px Inter, system-ui, sans-serif';
  ctx.fillText(title, padding, 24);
  ctx.strokeStyle = gridColor;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padding, height - padding);
  ctx.lineTo(width - padding / 2, height - padding);
  ctx.stroke();

  safeValues.forEach((value, index) => {
    const x =
      padding +
      (barAreaWidth / safeValues.length) * index +
      (barAreaWidth / safeValues.length - barWidth) / 2;
    const barHeight = Math.max(2, (Number(value) / maxValue) * barAreaHeight);
    const y = height - padding - barHeight;
    ctx.fillStyle = accentColor;
    ctx.fillRect(x, y, barWidth, barHeight);
    ctx.fillStyle = mutedColor;
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(safeLabels[index]).slice(0, 12), x + barWidth / 2, height - 18);
    ctx.fillText(String(value), x + barWidth / 2, y - 6);
  });
  ctx.textAlign = 'left';
}

function renderCharts(monthlyData, methodCounts) {
  // Fallback offline quando o Chart.js do CDN ainda nao esta disponivel.
  if (typeof Chart === 'undefined') {
    drawFallbackChart(
      document.getElementById('chart-consumption'),
      Object.keys(monthlyData).map((k) => {
        const [y, m] = k.split('-');
        return new Date(y, m - 1)
          .toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })
          .replace('.', '');
      }),
      Object.values(monthlyData),
      'Consumo mensal',
    );
    drawFallbackChart(
      document.getElementById('chart-methods'),
      Object.keys(methodCounts),
      Object.values(methodCounts),
      'Metodos favoritos',
    );
    return;
  }
  const ctxConsumption = document.getElementById('chart-consumption');
  const ctxMethods = document.getElementById('chart-methods');
  if (!ctxConsumption || !ctxMethods) return;

  // Destrói os gráficos antigos antes de recriar
  if (window.consumptionChart) window.consumptionChart.destroy();
  if (window.methodsChart) window.methodsChart.destroy();

  // Detecta o tema atual para estilizar os eixos do gráfico (Modo Claro/Escuro)
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const textColor = isDark ? '#c5b8ad' : '#6d625b';
  const gridColor = isDark ? '#3a2d27' : '#e7d8ca';
  const accentColor = isDark ? '#c08a63' : '#8a5a3c';

  // Configurações Globais do Chart.js
  Chart.defaults.color = textColor;
  Chart.defaults.font.family = "'Inter', system-ui, sans-serif";

  // Gráfico de Barras: Consumo
  window.consumptionChart = new Chart(ctxConsumption, {
    type: 'bar',
    data: {
      labels: Object.keys(monthlyData).map((k) => {
        const [y, m] = k.split('-');
        return new Date(y, m - 1)
          .toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' })
          .replace('.', '');
      }),
      datasets: [
        {
          label: 'Gramas Consumidas',
          data: Object.values(monthlyData),
          backgroundColor: accentColor,
          borderRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: { grid: { color: gridColor }, beginAtZero: true },
        x: { grid: { display: false } },
      },
      plugins: { legend: { display: false } },
    },
  });

  // Gráfico de Rosca: Métodos
  const methodsLabels = Object.keys(methodCounts);
  const methodsValues = Object.values(methodCounts);

  window.methodsChart = new Chart(ctxMethods, {
    type: 'doughnut',
    data: {
      labels: methodsLabels.length ? methodsLabels : ['Sem dados'],
      datasets: [
        {
          data: methodsValues.length ? methodsValues : [1],
          backgroundColor: methodsValues.length
            ? ['#f38721', '#2563eb', '#10b981', '#ef4444', '#8b5cf6', '#eab308']
            : [gridColor],
          borderWidth: 0,
          cutout: '65%',
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: 'right' },
      },
    },
  });
}

export { fetchAndRenderStats };
