import { axisBottom, axisLeft, bisectCenter, extent, line, pointer, scaleBand, scaleLinear, scaleLog, scalePoint, select } from 'd3';
import hardware from '../data/superreach/payload-summary.json';
import ablations from '../data/superreach/ablations.json';

const loads = ['0 g', '500 g', '1,000 g'];
const colors = ['blue', 'amber', 'teal', 'purple', 'red'];
const series = (label, values, index, dash = '') => ({ label, values, color: colors[index], dash });
const mm = v => `${v.toFixed(2)} mm`;
const number = v => Number(v.toPrecision(3)).toString().replace('-', '−');
const crossing = v => v === null ? 'none through 40 ms' : `${v} ms`;
const deployed = 'Deployed action + observation';
const delayNames = [deployed, 'Repeat seed A', 'Repeat seed B', '40 ms action only', 'Earlier 0–20 ms'];
const waypointNames = hardware[0].waypoints.map(([label]) => label);

// Horizontal categories keep names readable on narrow devices. Each panel retains
// one zero-based (or signed) domain across all series, regardless of inspection.
function bars(host, width, { title, labels, data, unit = 'mm', format = mm, domain, detail }) {
  const left = labels.some(s => s.length > 12) ? 102 : 69;
  const right = width - 14;
  const rowHeight = data.length === 3 ? 44 : 34;
  const bottom = labels.length * rowHeight + 3;
  const plot = panel(host, title, width, bottom + 36);
  const values = data.flatMap(s => s.values);
  const [min, max] = extent([0, ...values]);
  const x = scaleLinear().domain(domain ?? [min, max]).range([left, right]);
  if (!domain) x.nice(4);
  const y = scaleBand(labels, [0, bottom]).paddingInner(.19).paddingOuter(.08);
  const inner = scaleBand(data.map(d => d.label), [0, y.bandwidth()]).padding(.16);
  const axis = plot.append('g').attr('class', 'chart-axis').attr('transform', `translate(0,${bottom})`);
  axis.call(axisBottom(x).ticks(width < 360 ? 4 : 6).tickFormat(number).tickSize(0).tickPadding(6));
  grid(axis, bottom);
  plot.append('line').attr('class', 'chart-zero').attr('x1', x(0)).attr('x2', x(0)).attr('y2', bottom);
  plot.append('text').attr('class', 'chart-unit').attr('x', right).attr('y', bottom + 33).attr('text-anchor', 'end').text(unit);
  const groups = plot.selectAll('.chart-row').data(labels).join('g').attr('class', 'chart-row')
    .attr('transform', d => `translate(0,${y(d)})`);
  groups.append('rect').attr('class', 'chart-hit').attr('width', width).attr('height', y.bandwidth()).attr('rx', 4);
  groups.each(function (label, i) {
    const g = select(this);
    const words = label.length > 15 ? label.split(/ (.*)/).slice(0, 2) : [label];
    const text = g.append('text').attr('class', 'chart-row-label').attr('x', left - 8)
      .attr('y', y.bandwidth() / 2 - (words.length - 1) * 7).attr('text-anchor', 'end');
    words.forEach((word, index) => text.append('tspan').attr('x', left - 8)
      .attr('dy', index ? 14 : '.32em').text(word));
    g.selectAll('.chart-bar').data(data).join('rect').attr('class', 'chart-bar')
      .attr('data-series', s => s.label).attr('data-value', s => s.values[i])
      .attr('fill', s => `var(--chart-${s.color})`).attr('x', s => Math.min(x(0), x(s.values[i])))
      .attr('y', s => inner(s.label)).attr('height', inner.bandwidth())
      .attr('width', s => Math.abs(x(s.values[i]) - x(0))).attr('rx', 2);
  });
  const valuesFor = i => data.map(s => `${s.label}: ${format(s.values[i])}`).join(' · ');
  const labelFor = i => [title, labels[i], valuesFor(i), detail?.(i)].filter(Boolean).join(' · ');
  const exactFor = i => [title, labels[i], ...data.map(s => `${s.label}: ${s.values[i]} ${unit}`)].join('\n');
  bindMarks(groups, labelFor, i => host.show(`${title} · ${labels[i]}`, valuesFor(i), detail?.(i)), exactFor);
}

function panel(host, title, width, height) {
  const figure = select(host.plots).append('div').attr('class', 'chart-panel');
  figure.append('div').attr('class', 'chart-panel-title').text(title);
  return figure.append('svg').attr('viewBox', `0 0 ${width} ${height}`).attr('role', 'group').attr('aria-label', title);
}

function grid(axis, height) {
  axis.selectAll('.tick').append('line').attr('class', 'chart-grid').attr('y2', -height);
}

function bindMarks(groups, labelFor, inspect, tooltipFor = i => labelFor(i).split(' · ').join('\n')) {
  const indices = new Map(groups.nodes().map((node, index) => [node, index]));
  groups.append('title').text(function () { return tooltipFor(indices.get(this.parentNode)); });
  groups.attr('tabindex', 0).attr('role', 'button').attr('aria-label', function () { return labelFor(indices.get(this)); })
    .on('focus pointerenter click keydown', function (event) {
      if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
      if (event.type === 'keydown') event.preventDefault();
      groups.classed('is-inspected', false);
      select(this).classed('is-inspected', true);
      inspect(indices.get(this));
    });
}

function legend(host, data) {
  select(host.querySelector('[data-legend]')).selectAll('.chart-legend-item').data(data).join('span')
    .attr('class', 'chart-legend-item').each(function ({ color, label, dash }) {
      select(this).selectAll('*').remove();
      select(this).append('i').attr('aria-hidden', 'true').attr('class', dash ? 'is-dashed' : null)
        .style('--swatch', `var(--chart-${color})`);
      select(this).append('span').text(label);
    });
}

function lines(host, width, { title, xs, data, unit, xUnit, domain, log = false, delay = false, embeddedCursor = false }) {
  const height = delay ? 252 : 168;
  const left = 39, right = width - 14, top = delay ? 32 : 22, bottom = height - 33;
  const plot = panel(host, title, width, height);
  const x = scaleLinear(extent(xs), [left, right]);
  const y = (log ? scaleLog() : scaleLinear()).domain(domain).range([bottom, top]);
  if (!log) y.nice(4);
  const yAxis = plot.append('g').attr('class', 'chart-axis').attr('transform', `translate(${left},0)`);
  yAxis.call(axisLeft(y).tickValues(log ? [0.5, 1, 2, 5, 10, 20] : y.ticks(4)).tickSize(0).tickPadding(6).tickFormat(number));
  yAxis.selectAll('.tick').append('line').attr('class', 'chart-grid').attr('x2', right - left);
  const xAxis = plot.append('g').attr('class', 'chart-axis').attr('transform', `translate(0,${bottom})`);
  xAxis.call(axisBottom(x).tickValues(delay ? xs : x.ticks(5)).tickSize(0).tickPadding(6));
  plot.append('text').attr('class', 'chart-unit').attr('x', left).attr('y', 14).text(unit);
  plot.append('text').attr('class', 'chart-unit').attr('x', right).attr('y', height - 5).attr('text-anchor', 'end').text(xUnit);
  const draw = line().x((_, i) => x(xs[i])).y(v => y(v));
  plot.selectAll('.chart-line').data(data).join('path').attr('class', 'chart-line')
    .attr('data-series', s => s.label).attr('stroke', s => `var(--chart-${s.color})`)
    .attr('stroke-dasharray', s => s.dash || null).attr('d', s => draw(s.values));
  let cursor;
  if (embeddedCursor) {
    cursor = plot.append('g').attr('class', 'chart-cursor').attr('aria-hidden', 'true');
    cursor.append('line').attr('y1', top).attr('y2', bottom);
    cursor.selectAll('circle').data(data).join('circle').attr('r', 3.3).attr('fill', s => `var(--chart-${s.color})`);
    plot.append('rect').attr('class', 'chart-trace-hit').attr('x', left).attr('y', top)
      .attr('width', right - left).attr('height', bottom - top)
      .on('pointermove click', function (event) {
        if (event.type === 'pointermove' && event.pointerType === 'touch') return;
        host.inspectTrace(bisectCenter(xs, x.invert(pointer(event, plot.node())[0])));
      });
  }
  if (delay) {
    const focus = plot.selectAll('.chart-row').data(xs).join('g').attr('class', 'chart-row');
    const spacing = x(xs[1]) - x(xs[0]);
    focus.append('rect').attr('class', 'chart-hit').attr('x', d => Math.max(0, x(d) - spacing / 2))
      .attr('width', d => Math.min(width, x(d) + spacing / 2) - Math.max(0, x(d) - spacing / 2))
      .attr('y', top).attr('height', bottom - top);
    focus.each(function (ms, i) {
      select(this).selectAll('circle').data(data).join('circle').attr('class', 'chart-point').attr('r', 3)
        .attr('cx', x(ms)).attr('cy', d => y(d.values[i])).attr('fill', d => `var(--chart-${d.color})`);
    });
    const labelFor = i => [`${xs[i]} ms`, ...data.map(s => `${s.label}: ${s.values[i].toFixed(3)} mm`)].join(' · ');
    bindMarks(focus, labelFor, i => host.show(title, labelFor(i)));
    plot.selectAll('.chart-onset').data(data.filter(s => s.crossing !== null)).join('path')
      .attr('class', 'chart-onset').attr('fill', s => `var(--chart-${s.color})`)
      .attr('d', s => `M${x(s.crossing) - 4},17 h8 l-4,7 z`)
      .append('title').text(s => `${s.label}: first local instability at ${s.crossing} ms`);
  }
  return i => {
    cursor.attr('transform', `translate(${x(xs[i])},0)`);
    cursor.selectAll('circle').attr('cy', s => y(s.values[i]));
  };
}

function renderSweep(host, width) {
  if (host.view === 0) {
    const summary = [series('Mean', [], 0), series('P95', [], 1)];
    legend(host, [...summary, series('Mean ΔZ', [], 2)]);
    for (const [key, title] of [['static', 'Static TCP error'], ['dynamic', 'Dynamic TCP error']]) {
      bars(host, width, { title, labels: loads, data: summary.map((s, i) => ({...s, values: hardware.map(h => h[key][i])})), domain: [0, 8] });
    }
    bars(host, width, { title: 'Static vertical offset (ΔZ)', labels: loads, data: [series('Mean ΔZ', hardware.map(d => d.dz), 2)], domain: [-4, 0] });
    host.hint('Focus, hover, or tap a row to inspect values. Static and dynamic TCP errors use the same scale.');
  } else {
    const data = loads.map((label, i) => series(label, hardware[i].waypoints.map(([, value]) => value), i));
    legend(host, data);
    bars(host, width, { title: 'Mean static TCP error by waypoint', labels: waypointNames, data });
    host.hint('Focus, hover, or tap a waypoint to compare the three payloads.');
  }
}

function renderTracking(host, width) {
  const task = host.querySelector('[data-task]').selectedIndex;
  const axis = host.querySelector('[data-axis]').selectedIndex;
  const samples = host.traces[host.view][task];
  const allLoads = host.traces.flatMap(load => load[task]);
  const xAxis = 'XYZ'[axis];
  const xs = samples.map(p => p[0]);
  const xUnit = 'Time in tracking window (s)';
  const positions = [series('Commanded', samples.map(p => p[2 + axis]), 3, '6 4'), series('Measured', samples.map(p => p[5 + axis]), 0)];
  const error = series('TCP error', samples.map(p => p[1]), 1);
  legend(host, [...positions, error]);
  const positionDomain = extent(allLoads.flatMap(p => [p[2 + axis], p[5 + axis]]));
  const cursors = [
    lines(host, width, {title: `Commanded vs. measured TCP · ${xAxis}`, xs, data: positions, unit: 'mm', xUnit, domain: positionDomain, embeddedCursor: true}),
    lines(host, width, {title: '3D TCP position error', xs, data: [error], unit: 'mm', xUnit, domain: [0, Math.max(...allLoads.map(p => p[1]))], embeddedCursor: true}),
  ];
  host.inspectTrace = i => {
    host.scrub.value = i;
    cursors.forEach(update => update(i));
    const [t, err] = samples[i];
    const { velocityRms, lagMs } = hardware[host.view];
    host.scrub.setAttribute('aria-valuetext', `${t.toFixed(3)} seconds, TCP error ${mm(err)}`);
    host.show(`${loads[host.view]} · ${t.toFixed(3)} s`, `Commanded ${mm(positions[0].values[i])} · Measured ${mm(positions[1].values[i])} · TCP error ${mm(err)}`,
      `Hold velocity RMS: ${velocityRms.toFixed(4)} rad/s · Tracking lag: ${lagMs === 0 ? '≈0' : number(lagMs)} ms`);
  };
  host.inspectTrace(Number(host.scrub.value));
}

function renderAblations(host, width) {
  const { coverage, smoothness, goals, delays } = ablations;
  if (host.view === 0) {
    const data = coverage.map((d, i) => ({...series(delayNames[i], d.tail, i, ['', '7 4', '2 3', '9 3 2 3', '4 3'][i]), crossing: d.crossing}));
    legend(host, data);
    lines(host, width, { title: 'Mean tail TCP error', xs: delays, data, unit: 'mm (log scale)', xUnit: 'Fixed loop delay (ms)', domain: [.5, 20], log: true, delay: true });
    select(host.plots).append('p').attr('class', 'chart-note').text(`▼ First local instability: ${data.map(s => `${s.label} — ${crossing(s.crossing)}`).join('; ')}.`);
    host.hint('Focus, hover, or tap a tested delay to compare tail TCP error.');
  } else if (host.view === 1) {
    const labels = ['0.000', '0.010', '0.020'];
    const tail = [series('20 ms', smoothness.map(d => d.tail[2]), 0), series('40 ms', smoothness.map(d => d.tail[4]), 1)];
    const noise = series('Noise response', smoothness.map(d => d.noise), 2);
    const margin = series('Instability onset', smoothness.map(d => d.crossing), 3);
    legend(host, [...tail, noise, margin]);
    bars(host, width, {title: 'Mean tail TCP error by kq_smooth', labels, data: tail, format: v => `${v.toFixed(3)} mm`});
    bars(host, width, {title: '20 ms command-noise response', labels, data: [noise], unit: 'mrad', format: v => `${v.toFixed(2)} mrad`,
      detail: i => `20 ms jitter power: ${smoothness[i].jitter.toExponential(2)} rad²`});
    bars(host, width, {title: 'First local instability', labels, data: [margin], unit: 'ms', format: crossing, domain: [0, 40]});
    host.hint('Focus, hover, or tap a row. Noise response is the median RMS command change under a 2.5 mrad encoder-noise probe.');
  } else {
    const labels = ['Trajectory bank', 'Binned STEP/HOLD', 'Uniform STEP/HOLD', 'Random joint splines'];
    const tail = series('20 ms tail', goals.map(d => d.tail[2]), 0);
    const full = series('Six-suite mean', goals.map(d => d.suiteMean), 2);
    legend(host, [tail, full]);
    bars(host, width, {title: '20 ms tail TCP error', labels, data: [tail], format: v => `${v.toFixed(3)} mm`});
    bars(host, width, {title: 'Six-suite mean TCP error · separate scale', labels, data: [full],
      detail: i => `20 ms jitter power: ${goals[i].jitter.toExponential(2)} rad² · First local instability: ${crossing(goals[i].crossing)}`});
    host.hint('Focus, hover, or tap a goal source. The two panels use separate zero-based scales.');
  }
}

class ResearchChart extends HTMLElement {
  async connectedCallback() {
    this.ui = this.querySelector('.chart-ui');
    this.plots = this.querySelector('[data-plots]');
    this.readout = this.querySelector('[data-readout]');
    this.scrub = this.querySelector('[data-scrub]');
    this.view = 0;
    this.renderer = {'payload-sweep': renderSweep, 'payload-tracking': renderTracking, 'design-ablations': renderAblations}[this.dataset.chart];
    if (this.scrub) {
      try {
        this.traces = (await import('../data/superreach/payload-traces.json')).default;
      } catch {
        this.querySelector('.chart-header').append(' — recorded traces could not be loaded.');
        return;
      }
      this.scrub.addEventListener('input', () => this.inspectTrace(Number(this.scrub.value)));
      this.querySelector('[data-task]').addEventListener('change', () => { this.scrub.value = 0; this.render(); });
      this.querySelector('[data-axis]').addEventListener('change', () => this.render());
    }
    this.buttons = [...this.querySelectorAll('[data-view]')];
    this.buttons.forEach((button, i) => button.addEventListener('click', () => {
      if (i === this.view) return;
      this.view = i;
      this.buttons.forEach((b, j) => b.setAttribute('aria-pressed', String(i === j)));
      this.render();
    }));
    this.ui.hidden = false;
    this.render();
    this.observer = new ResizeObserver(() => {
      if (Math.floor(this.plots.clientWidth) !== this.width) this.render();
    });
    this.observer.observe(this.plots);
  }

  disconnectedCallback() { this.observer?.disconnect(); }

  render() {
    this.width = Math.floor(this.plots.clientWidth);
    if (!this.width) return;
    this.plots.replaceChildren();
    this.renderer(this, this.width);
    this.dataset.ready = 'true';
  }

  hint(text) { this.readout.textContent = text; }

  show(label, text, detail) {
    if (this.readout.dataset.label === label && this.readout.textContent === label + text + (detail ?? '')) return;
    this.readout.dataset.label = label;
    const heading = document.createElement('strong');
    heading.textContent = label;
    const value = document.createElement('span');
    value.textContent = text;
    this.readout.replaceChildren(heading, value);
    if (detail) {
      const note = document.createElement('span');
      note.className = 'chart-note';
      note.textContent = detail;
      this.readout.append(note);
    }
  }
}

customElements.define('research-chart', ResearchChart);
