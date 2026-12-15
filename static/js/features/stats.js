import { brewDay } from '../shared/ui.js';
import { state } from '../shared/state.js';
import { showToast, escapeHTML } from '../shared/ui.js';
import { apiFetch } from '../shared/api.js';

window.consumptionChart = null;

window.methodsChart = null;

async function fetchAndRenderStats() {
  if (!state.token || location.hash !== '#/stats') return;

  try {
    const token = state.token;
    const [extractionsRaw, coffees, sensory] = await Promise.all(
      ['/api/extractions', '/api/coffees', '/api/sensory-logs'].map(async path => {
        const data = await apiFetch(path);
        return Array.isArray(data) ? data : [];
      }),
    );
    if (token !== state.token || location.hash !== '#/stats') return;

    // --- LER OS FILTROS DA TELA ---
    const timeFilter = document.getElementById('stats-filter-time')?.value || 'all';
    const methodFilter = document.getElementById('stats-filter-method')?.value || 'all';
    const profileFilter = document.getElementById('stats-filter-profile')?.value || 'all';

    // --- POPULAR O SELECT DE MÉTODOS DINAMICAMENTE ---
    const methodSelect = document.getElementById('stats-filter-method');
    if (methodSelect && methodSelect.options.length <= 1) {
      const uniqueMethods = [
        ...new Set(extractionsRaw.map((e) => e.method || (e.recipe ? e.recipe.method : 'Outro'))),
      ];
      uniqueMethods.filter(Boolean).forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m;
        opt.textContent = m;
        methodSelect.appendChild(opt);
      });
    }

    const now = new Date(brewDay());

    // --- APLICAR OS FILTROS ---
    let extractions = extractionsRaw.filter((ext) => {
      const extDate = new Date(brewDay(ext.extraction_date || ext.created_at || Date.now()));
      const method = ext.method || (ext.recipe ? ext.recipe.method : 'Outro');
      const coffeeId = ext.coffee_id;
      const coffeeObj = coffees.find((c) => c.id == coffeeId);

      // Filtro de Tempo
      let passTime = true;
      if (timeFilter === 'year') {
        passTime = extDate.getUTCFullYear() === now.getUTCFullYear();
      } else if (timeFilter !== 'all') {
        const days = parseInt(timeFilter);
        const diffTime = Math.abs(now - extDate);
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        passTime = diffDays < days;
      }

      // Filtro de Método
      let passMethod = true;
      if (methodFilter !== 'all') {
        passMethod = method === methodFilter;
      }

      // Filtro de Perfil Sensorial (Procura o termo nas notas sensoriais do café)
      let passProfile = true;
      if (profileFilter !== 'all') {
        if (coffeeObj && coffeeObj.sensory_notes) {
          passProfile = coffeeObj.sensory_notes.toLowerCase().includes(profileFilter.toLowerCase());
        } else {
          passProfile = false; // Se não tem café ou notas, não passa no filtro
        }
      }

      return passTime && passMethod && passProfile;
    });

    // --- CÃLCULO DAS MÃ‰TRICAS COM OS DADOS FILTRADOS ---
    const cold = extractions.filter(row=>row.recipe?.method === 'Cold Brew');
    const section = document.getElementById('cold-stats');
    section.hidden = !cold.length;
    section.replaceChildren();
    if (cold.length) {
      const measured = cold.filter(row=>row.cold_result);
      const average = (list, fn) => list.reduce((sum,row)=>sum+fn(row),0)/list.length;
      const common = values => {
        const counts = new Map();
        for (const value of values) counts.set(value,(counts.get(value)||0)+1);
        return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0] || '—';
      };
      const add = (tag,line) => {const node=document.createElement(tag);node.textContent=line;section.append(node)};
      add('h2','Cold Brew · '+cold.length);
      add('p','Infusão média · '+average(cold,row=>row.total_time/3600).toFixed(1)+' h');
      const ratios = cold.filter(row=>row.coffee_weight && row.actual_water).map(row=>'1:'+(row.actual_water/row.coffee_weight).toFixed(1));
      if (ratios.length) add('p','Proporção mais usada · '+common(ratios));
      if (measured.length) add('p','Filtrado médio · '+Math.round(average(measured,row=>row.cold_result.filtered))+' ml · Volume final médio '+Math.round(average(measured,row=>row.cold_result.volume))+' ml');
      const rated = cold.filter(row=>row.rating && row.coffee).sort((a,b)=>b.rating-a.rating);
      if (rated.length) add('p','Maior nota · '+rated[0].coffee.name+' · '+rated[0].rating+'/5');
      for (const row of cold.slice(0,5)) add('small',(row.coffee?.name || 'Café')+' · '+(row.total_time/3600).toFixed(1)+' h · '+(row.rating ? row.rating+'/5' : 'Sem nota'));
    }
    const totalExtractions = extractions.length;
    let totalConsumption = 0;

    const methodCounts = {};
    const coffeeCounts = {};

    // Estrutura para os últimos 6 meses (Gráfico de Consumo)
    const monthlyData = {};
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      monthlyData[`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`] = 0;
    }

    extractions.forEach((ext) => {
      const weight = ext.coffee_weight ?? 0;
      totalConsumption += weight;

      const extDate = new Date(brewDay(ext.extraction_date || ext.created_at || Date.now()));
      const monthKey = `${extDate.getUTCFullYear()}-${String(extDate.getUTCMonth() + 1).padStart(2, '0')}`;

      // Só soma no gráfico se o mês estiver na janela dos últimos 6 meses
      if (monthlyData[monthKey] !== undefined) {
        monthlyData[monthKey] += weight;
      }

      const method = ext.method || (ext.recipe ? ext.recipe.method : 'Outro');
      methodCounts[method] = (methodCounts[method] || 0) + 1;

      const coffeeId = ext.coffee_id;
      if (coffeeId) coffeeCounts[coffeeId] = (coffeeCounts[coffeeId] || 0) + 1;
    });

    let favMethod = 'Nenhum';
    let favCoffeeName = 'Nenhum';

    if (Object.keys(methodCounts).length > 0) {
      favMethod = Object.keys(methodCounts).reduce((a, b) => (methodCounts[a] > methodCounts[b] ? a : b));
    }
    if (Object.keys(coffeeCounts).length > 0) {
      const favCoffeeId = Object.keys(coffeeCounts).reduce((a, b) =>
        coffeeCounts[a] > coffeeCounts[b] ? a : b,
      );
      const favCoffeeObj = coffees.find((c) => c.id == favCoffeeId);
      if (favCoffeeObj) favCoffeeName = favCoffeeObj.name;
    }

    // Calcular Média de Avaliações (apenas dos cafés extraídos neste filtro)
    let avgRating = 'N/A';
    const included = new Set(extractions.map(e => e.id));
    const latest = new Map();
    for (const log of sensory) {
      if (!included.has(log.extraction_id)) continue;
      const prev = latest.get(log.extraction_id);
      if (!prev || log.created_at > prev.created_at ||
          (log.created_at === prev.created_at && log.id > prev.id)) latest.set(log.extraction_id, log);
    }
    const filteredSensory = [...latest.values()];
    const missingDose = extractions.filter(e => e.coffee_weight == null).length;
    const measured = extractions.filter(e => e.actual_water != null);
    const water = measured.reduce((sum,e) => sum + e.actual_water, 0);
    if (filteredSensory.length > 0) {
      const total = filteredSensory.reduce(
        (acc, log) =>
          acc +
          (log.aroma_score +
            log.acidity_score +
            log.body_score +
            log.sweetness_score +
            log.aftertaste_score) /
            5,
        0,
      );
      avgRating = (total / filteredSensory.length).toFixed(1) + ' / 10';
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
                        <div style="font-size:24px;font-weight:700">${measured.length ? water.toLocaleString('pt-BR') + ' g' : '—'}</div>
                        <small>${measured.length} de ${totalExtractions} preparos</small>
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

    renderCoffeeActivityCalendar(extractions);
    renderCharts(monthlyData, methodCounts);
  } catch (err) {
    console.error(err);
    showToast('Erro ao processar estatísticas.', 'error');
  }
}

function renderCoffeeActivityCalendar(extractions) {
  const container = document.getElementById('coffee-activity-calendar');
  const summary = document.getElementById('coffee-calendar-summary');
  if (!container) return;

  const countsByDay = {};
  extractions.forEach((ext) => {
    const date = new Date(brewDay(ext.extraction_date || ext.created_at || Date.now()));
    const key = date.toISOString().slice(0, 10);
    countsByDay[key] = (countsByDay[key] || 0) + 1;
  });

  const today = new Date(brewDay());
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
      const title = `${label}: ${day.count} café(s)`;
      return `<div class="coffee-day-cell ${day.count ? `level-${day.level}` : 'empty'}" data-count="${day.count || ''}" title="${title}">${day.date.getUTCDate()}</div>`;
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
