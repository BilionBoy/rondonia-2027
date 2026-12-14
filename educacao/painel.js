"use strict";

const D = JSON.parse(document.querySelector("#dataset").textContent);
const $ = selector => document.querySelector(selector);
const fmt = new Intl.NumberFormat("pt-BR");
const decimal = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const n = value => value == null ? "—" : fmt.format(value);
const pct = (numerator, denominator) => denominator ? decimal.format(100 * numerator / denominator) + "%" : "—";
const escape = value => String(value ?? "").replace(/[&<>"']/g, char => (
  { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]
));
const normalized = value => String(value ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
const order = (a, b) => String(a).localeCompare(String(b), "pt-BR");
const schoolById = new Map(D.schools.map(school => [school.id, school]));
const municipalityById = new Map(D.map.map(([id, name]) => [id, name]));
const calendarById = new Map(D.calendars.map(row => [row[0], row]));
const staffById = new Map(D.staff.escolas.map(([id, , count]) => [id, count]));
const modes = [...new Set(D.classes.map(row => row[5]).filter(Boolean))].sort(order);
const creNames = [...new Set(D.schools.filter(school => school.active !== null).map(school => school.cre).filter(Boolean))].sort(order);
const citiesByCre = new Map(creNames.map(cre => [cre, new Set(D.schools.filter(school => school.cre === cre).map(school => school.city))]));
const shifts = { M: "Manhã", T: "Tarde", N: "Noite", I: "Integral", "": "Sem turno inferido" };
const mapScale = {
  blue: ["#2c5895", "#4080cb", "#69adf4", "#a9d8ff"],
  red: ["#813946", "#ac5160", "#d4767b", "#ffb0a5"],
  zero: "#526985", missing: "#233d61",
};
const sections = {
  visao: "Visão executiva", territorio: "Território", vagas: "Turmas e vagas",
  alertas: "Alertas", inclusao: "Pessoas e inclusão", historico: "Histórico",
  plano: "Cenários 2027", auditoria: "Auditoria",
};
const layers = {
  pressure: "Turmas principais acima da capacidade", balance: "Saldo de vagas principais",
  occupancy: "Ocupação das vagas principais",
  students: "Estudantes nas escolas ativas", special: "Estudantes da educação especial",
  staff: "Lotações vinculadas por INEP", rural: "Escolas ativas marcadas como rurais",
  indigenous: "Escolas ativas identificadas como indígenas",
};
const shared = new URLSearchParams(location.search);
const initialRoute = location.hash.slice(1);
const initialSection = Object.hasOwn(sections, initialRoute) ? initialRoute : "visao";
const current = {
  section: initialSection,
  year: shared.get("ano") === "2025" ? 2025 : 2026,
  cre: creNames.includes(shared.get("cre")) ? shared.get("cre") : "",
  city: municipalityById.has(shared.get("municipio")) ? shared.get("municipio") : "",
  mode: modes.includes(shared.get("modalidade")) ? shared.get("modalidade") : "",
  layer: Object.hasOwn(layers, shared.get("camada")) ? shared.get("camada") : "students",
  mapMode: storage("educacao-mapa", "3d") === "2d" ? "2d" : "3d", mapExpanded: false,
  tab: "escolas", shift: "*", kind: "", extension: "", risk: "", classGrade: "", search: "", page: 1,
  ranking: "pressure", personnel: "funções", history: "capacity", historyYear: 2026, matrixMeasure: "pressure", matrixPage: 1,
  tensionScale: "vagas",
  growth: 5, size: 30, extra: 0, reach: 0, invest: "", seatCost: "", hours: "",
  screens: { [initialSection]: shared.get("tela") }, alert: "turmas",
};
let observer;
let editions = [];
let activeInsight = "";
const insights = new Map();
let educationMap;
let webglUnavailable = false;

function storage(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}

function store(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* navegação privada */ }
}

function option(value, label) {
  return `<option value="${escape(value)}">${escape(label)}</option>`;
}

function options(entries) {
  return entries.map(([value, label]) => option(value, label)).join("");
}

function schoolMatches(school, city = current.city) {
  return (!current.cre || school.cre === current.cre) && (!city || school.city === city);
}

function matchingClasses(year = current.year, city = current.city, mode = current.mode) {
  return D.classes.filter(row => row[0] === year && schoolMatches(schoolById.get(row[1]), city)
    && (!mode || row[5] === mode));
}

function emptyTotals() {
  return { count: 0, mainCount: 0, offered: 0, enrolled: 0, balance: 0, pressure: 0, mainPressure: 0 };
}

function addClass(totals, row) {
  totals.count++;
  if (row[9] < 0) totals.pressure++;
  if (row[3]) {
    totals.mainCount++;
    totals.offered += row[7];
    totals.enrolled += row[8];
    totals.balance += row[9];
    if (row[9] < 0) totals.mainPressure++;
  }
  return totals;
}

function context() {
  const schools = D.schools.filter(school => schoolMatches(school));
  const classes = matchingClasses();
  const totals = classes.reduce(addClass, emptyTotals());
  const bySchool = new Map();
  for (const row of classes) {
    if (!bySchool.has(row[1])) bySchool.set(row[1], emptyTotals());
    addClass(bySchool.get(row[1]), row);
  }
  const active = schools.filter(school => school.active);
  return { schools, classes, bySchool, totals, active,
    students: active.reduce((total, school) => total + school.counts[0], 0),
    special: active.reduce((total, school) => total + school.counts[6], 0),
    pressure: [...bySchool.entries()].filter(([, total]) => total.mainPressure > 0),
  };
}

function stat(label, value, detail = "", tone = "", insight = "") {
  const content = `<b>${escape(label)}</b><strong class="${tone}">${escape(value)}</strong><small>${escape(detail)}</small>`;
  return insight ? `<button class="stat" data-insight="${escape(insight)}" aria-haspopup="dialog">${content}</button>`
    : `<article class="stat">${content}</article>`;
}

function heading(title, summary = "") {
  return `<header class="section-head"><div class="eyebrow">Inteligência Educacional</div><h2>${escape(title)}</h2>${summary ? `<p class="sub">${escape(summary)}</p>` : ""}</header>`;
}

function card(title, summary, body, extra = "") {
  return `<article class="card"><div class="card-head"><div><h2>${escape(title)}</h2>${summary ? `<p class="sub">${escape(summary)}</p>` : ""}</div>${extra}</div><div class="card-content">${body}</div></article>`;
}

function screens(entries) {
  editions = entries.map(([id, name]) => [id, name]);
  const saved = current.screens[current.section];
  const selected = editions.some(([id]) => id === saved) ? saved : editions[0][0];
  current.screens[current.section] = selected;
  return (entries.length > 1 ? `<nav class="screen-nav" aria-label="Telas desta seção">${editions.map(([id, label]) =>
    `<button class="chip" data-screen="${id}" aria-current="${selected === id ? "page" : "false"}">${escape(label)}</button>`).join("")}</nav>` : "")
    + entries.map(([id, , content]) => `<section class="screen" ${selected === id ? "" : "hidden"}>${content}</section>`).join("");
}

function table(headers, rows) {
  if (!rows.length) return '<div class="empty">Nenhum registro para este recorte.</div>';
  return `<div class="table-wrap"><table><thead><tr>${headers.map(label => `<th scope="col">${escape(label)}</th>`).join("")}</tr></thead><tbody>${
    rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join("")}</tr>`).join("")
  }</tbody></table></div>`;
}

function schoolLink(id, name) {
  return `<button class="link-button" data-school="${escape(id)}">${escape(name || id)}</button>`;
}

function list(items) {
  return items.length ? `<div class="list">${items.map(([label, detail, value, risk]) => (
    `<div class="list-row"><div>${label}<small>${escape(detail)}</small></div><span class="tag${risk ? " risk" : ""}">${escape(value)}</span></div>`
  )).join("")}</div>` : '<p class="empty">Nenhum registro para este recorte.</p>';
}

function bars(entries) {
  const max = Math.max(1, ...entries.map(([, value]) => Math.abs(value)));
  return entries.length ? `<div class="bars">${entries.map(([label, value, formatted, insight]) => {
    const content = `<span class="bar-meta"><span>${escape(label)}</span><b>${escape(formatted ?? n(value))}</b></span>
      <span class="bar-track" aria-hidden="true"><i class="${value < 0 ? "red" : ""}" style="width:${100 * Math.abs(value) / max}%"></i></span>`;
    return insight ? `<button class="bar-action" data-insight="${escape(insight)}" aria-haspopup="dialog">${content}</button>` : `<div>${content}</div>`;
  }).join("")}</div>` : '<p class="empty">Nenhum registro para este recorte.</p>';
}

const stages = [[1, "Infantil"], [2, "Fundamental"], [3, "Anos iniciais"], [4, "Anos finais"], [5, "Médio"]];

function studentInsight(schools, index, title) {
  const groups = new Map();
  for (const school of schools) {
    groups.set(school.cre, (groups.get(school.cre) || 0) + (index < 0 ? 1 : school.counts[index]));
  }
  const rows = [...groups].sort((a, b) => b[1] - a[1]).map(([cre, value]) => [
    `<button class="link-button" data-cre="${escape(cre)}">${escape(cre)}</button>`, n(value),
  ]);
  return {
    title, description: `Cadastro do SDE em ${D.date}, no recorte de escolas ativas. Selecione uma regional para abrir o mapa.`,
    body: table(["Regional de ensino", index < 0 ? "Escolas ativas" : "Estudantes"], rows),
  };
}

function capacityInsight(classes, year, title, sortColumn) {
  const groups = new Map();
  for (const row of classes) {
    const cre = schoolById.get(row[1]).cre;
    if (!groups.has(cre)) groups.set(cre, emptyTotals());
    addClass(groups.get(cre), row);
  }
  const rows = [...groups].sort((a, b) => sortColumn === "balance"
    ? a[1].balance - b[1].balance : b[1][sortColumn] - a[1][sortColumn]).map(([cre, totals]) => [
    `<button class="link-button" data-cre="${escape(cre)}" data-year="${year}">${escape(cre)}</button>`,
    n(totals.count), n(totals.mainCount), n(totals.offered), n(totals.enrolled), colorBalance(totals.balance),
  ]);
  return {
    title, description: `Turmas de ${year}. Oferta, preenchimento e saldo se referem a turmas principais. Vagas preenchidas contam vínculos.`,
    body: table(["Regional", "Turmas", "Principais", "Oferta", "Preenchidas", "Saldo"], rows),
    actions: `<button class="quiet" data-nav="vagas" data-year="${year}">Abrir turmas e vagas</button>`,
  };
}

function occupancyComparison(years) {
  const scale = Math.max(1, ...years.flatMap(([, totals]) => [totals.offered, totals.enrolled]));
  return `<div class="occupied-plot">${years.map(([year, totals]) => {
    const occupied = 100 * Math.min(totals.enrolled, totals.offered) / scale;
    const free = 100 * Math.max(0, totals.balance) / scale;
    const overflow = 100 * Math.max(0, -totals.balance) / scale;
    return `<div class="occupancy-year">
      <div class="occupancy-top"><b>${year}</b><strong>${pct(totals.enrolled, totals.offered)} de ocupação</strong></div>
      <div class="occupancy-track" aria-hidden="true">
        <i style="width:${occupied}%"></i><i class="free" style="width:${free}%"></i><i class="over" style="width:${overflow}%"></i>
      </div>
      <div class="occupancy-numbers"><button class="link-button" data-insight="enrolled-${year}" aria-haspopup="dialog">${n(totals.enrolled)} preenchidas</button>
        <button class="link-button" data-insight="offered-${year}" aria-haspopup="dialog">${n(totals.offered)} ofertadas</button>
        <span class="${totals.balance < 0 ? "negative" : "positive"}"><b>${n(totals.balance)}</b> de saldo</span></div>
    </div>`;
  }).join("")}<div class="legend"><i class="occupancy-key"></i> Preenchidas <i class="occupancy-key free"></i> Saldo livre
    <i class="occupancy-key over"></i> Acima da oferta</div></div>`;
}

function enrollmentInsight(ctx, year) {
  const records = [...ctx.pressure].sort((a, b) => b[1].mainPressure - a[1].mainPressure);
  return { title: "Escolas com pressão", description: `Recorte de ${year}. Confira os dados de cada escola pelo INEP.`,
    body: table(["Escola", "CRE", "Turmas principais sob pressão", "Saldo principal"], records.map(([id, counts]) => [
      schoolLink(id, schoolById.get(id).name), escape(schoolById.get(id).cre), n(counts.mainPressure), colorBalance(counts.balance),
    ])),
    actions: '<button class="quiet" data-nav="alertas">Abrir central de alertas</button>',
  };
}

function staffingInsight() {
  const [allocations, teachers, people, other, schools] = D.staff.resumo;
  return { title: "Pessoas e lotações da rede", description: "Consulta estadual. Uma pessoa pode ocupar mais de uma lotação.",
    body: table(["Indicador", "Total"], [
      ["Pessoas", n(people)], ["Lotações", n(allocations)], ["Lotações docentes", n(teachers)],
      ["Outras lotações", n(other)], ["Códigos INEP", n(schools)],
    ]), actions: '<button class="quiet" data-nav="inclusao" data-edition="lotacoes">Abrir lotações</button>',
  };
}

function retentionInsight() {
  return { title: "Permanência escolar", description: "Consulta estadual do SDE em 2026.",
    body: table(["Indicador", "Estudantes", "Cobertura"], [
      ["Deixaram de frequentar e ficaram sem outra matrícula ativa", n(D.dropout[1]), "Rede estadual"],
    ]) + '<p class="note">A planilha não informa a escola ou o município desse grupo.</p>',
    actions: '<button class="quiet" data-nav="inclusao" data-edition="inclusao">Abrir inclusão e permanência</button>',
  };
}

function paged(headers, rows, renderRow, page = current.page, action = "page", size = 8) {
  const total = Math.max(1, Math.ceil(rows.length / size));
  const selected = Math.min(page, total);
  return table(headers, rows.slice((selected - 1) * size, selected * size).map(renderRow)) + (total > 1 ? `
    <div class="pager"><span>${n(rows.length)} registros · página ${n(selected)} de ${n(total)}</span><div>
      <button class="quiet" data-${action}="${selected - 1}" ${selected === 1 ? "disabled" : ""}>Anterior</button>
      <button class="quiet" data-${action}="${selected + 1}" ${selected === total ? "disabled" : ""}>Próxima</button></div></div>` : "");
}

function colorBalance(value) {
  return `<b class="${value < 0 ? "negative" : "positive"}">${n(value)}</b>`;
}

function territorial() {
  const areas = new Map(D.map.map(([id, name]) => [id, {
    id, name, ...emptyTotals(), students: 0, special: 0, staff: 0, staffSource: 0, rural: 0, indigenous: 0, schools: 0,
  }]));
  for (const school of D.schools.filter(school => schoolMatches(school, ""))) {
    const area = areas.get(school.city);
    if (!area) continue;
    area.staff += staffById.get(school.id) || 0;
    if (staffById.has(school.id)) area.staffSource++;
    if (!school.active) continue;
    area.schools++;
    area.students += school.counts[0];
    area.special += school.counts[6];
    if (/rural/i.test(school.zone)) area.rural++;
    if (/\b(?:eieef\w*|indigena)\b/.test(normalized(school.name))) area.indigenous++;
  }
  for (const row of matchingClasses(current.year, "")) {
    const area = areas.get(schoolById.get(row[1]).city);
    if (area) addClass(area, row);
  }
  return areas;
}

function mapCard(layer = current.layer, plan = false) {
  const select = plan ? "" : `<select data-control="layer" aria-label="Camada do mapa">${options(Object.entries(layers))}</select>`;
  const risk = plan || layer === "pressure";
  const swatch = color => `<i style="background:${color}" aria-hidden="true"></i>`;
  const legend = (risk ? mapScale.red : mapScale.blue).map(swatch).join("")
    + `<span>${plan ? "Déficit estimado crescente" : layer === "pressure" ? "Mais turmas sob pressão" : "Intensidade crescente"}</span>`;
  return `<article class="card map-card${current.mapExpanded ? " map-expanded" : ""}"><div class="card-head"><div><h2>${plan ? "Pressão projetada por município" : "Mapa da rede"}</h2>
    <p class="sub">${plan ? "Hipóteses do cenário atual" : "Selecione um município no mapa ou no filtro."}</p></div>${select}</div>
    <div class="map-stage"><canvas id="municipal-map" role="img" aria-label="${escape(plan ? "Mapa de pressão projetada" : layers[layer])} por município. Use o filtro Município para selecionar pelo teclado."></canvas>
      <div class="map-labels"></div>
      <div class="map-controls" aria-label="Controles do mapa">
        <button data-map-mode="3d" aria-pressed="${current.mapMode === "3d" && !webglUnavailable}" ${webglUnavailable ? "disabled" : ""}>3D</button>
        <button data-map-mode="2d" aria-pressed="${current.mapMode === "2d" || webglUnavailable}">2D</button>
        <button data-map-action="zoom-in" aria-label="Aproximar mapa" data-3d-only>+</button>
        <button data-map-action="zoom-out" aria-label="Afastar mapa" data-3d-only>−</button>
        <button data-map-action="reset" data-3d-only>Vista inicial</button>
        <button data-map-action="expand" aria-pressed="${current.mapExpanded}">${current.mapExpanded ? "Voltar ao painel" : "Ampliar"}</button>
      </div>
      ${current.mapExpanded ? `<label class="map-city">Município<select data-control="city">${options(cityOptions())}</select></label>` : ""}
      <div class="map-hint" aria-hidden="true">Arraste para girar · toque para abrir</div>
    </div>
    <div class="legend">${!plan && ["balance", "occupancy"].includes(layer) ? `${swatch(mapScale.red[2])}<span>${layer === "balance" ? "Saldo negativo" : "Acima de 100%"}</span><span class="key-gap"></span>` : ""}${legend}
    <span class="key-gap"></span>${swatch(mapScale.zero)}<span>Zero</span>${swatch(mapScale.missing)}<span>Sem dado no recorte</span>
    <span class="map-relief-note">Altura mostra intensidade.</span></div></article>`;
}

function executive(ctx) {
  const totals = ctx.totals;
  const prior = matchingClasses(current.year === 2026 ? 2025 : 2026).reduce(addClass, emptyTotals());
  const priorYear = current.year === 2026 ? 2025 : 2026;
  const netNegative = ctx.pressure.filter(([, total]) => total.mainCount && total.balance < 0);
  const most = [...ctx.pressure].sort((a, b) => b[1].mainPressure - a[1].mainPressure).slice(0, 3);
  const networkReading = `Há ${n(totals.mainPressure)} turmas principais acima da oferta cadastrada e ${n(netNegative.length)} escolas com saldo principal negativo no recorte.`;
  insights.set("students", () => studentInsight(ctx.active, 0, "Estudantes nas escolas ativas"));
  insights.set("schools", () => studentInsight(ctx.active, -1, "Escolas ativas por regional"));
  insights.set("classes", () => capacityInsight(ctx.classes, current.year, "Turmas por regional", "count"));
  insights.set("balance", () => capacityInsight(ctx.classes, current.year, "Saldo de vagas por regional", "balance"));
  insights.set("pressure", () => enrollmentInsight(ctx, current.year));
  insights.set("staff", staffingInsight);
  insights.set("dropout", retentionInsight);
  insights.set("special", () => studentInsight(ctx.active, 6, "Educação especial por regional"));
  for (const year of [current.year, priorYear]) {
    for (const [metric, title] of [["offered", "Oferta de vagas"], ["enrolled", "Vagas preenchidas"]]) {
      insights.set(`${metric}-${year}`, () => capacityInsight(year === current.year ? ctx.classes : matchingClasses(year), year, title, metric));
    }
  }
  for (const [index, label] of stages) {
    insights.set(`stage-${index}`, () => studentInsight(ctx.active, index, label + " por regional"));
  }
  const overview = `<div class="stats">
    ${stat("Estudantes", n(ctx.students), "Escolas ativas · cadastro de 14/12/2026", "", "students")}
    ${stat("Escolas ativas", n(ctx.active.length), `${n(ctx.schools.filter(school => school.active !== null).length)} unidades no cadastro`, "", "schools")}
    ${stat("Turmas", n(totals.count), `${n(totals.mainCount)} principais em ${current.year}`, "", "classes")}
    ${stat("Saldo de vagas principais", n(totals.balance), `${pct(totals.enrolled, totals.offered)} de ocupação cadastrada`, totals.balance < 0 ? "negative" : "positive", "balance")}
  </div>
  <div class="grid two executive-priorities">${mapCard()}${card("Onde olhar primeiro", "Pressão de vagas por escola", `
    <p class="reading">${escape(networkReading)}</p>
    ${list(most.map(([id, counts]) => [schoolLink(id, schoolById.get(id).name), schoolById.get(id).place, `${n(counts.mainPressure)} turmas`, true]))}`,
    '<button class="quiet" data-nav="alertas">Ver alertas</button>')}</div>`;
  const indicators = `<div class="stats">
    ${stat("Escolas com pressão", n(ctx.pressure.length), "Ao menos uma turma principal com saldo negativo", "negative", "pressure")}
    ${stat("Pessoas na lotação", n(D.staff.resumo[2]), "Contagem estadual · consulta sem filtro de ano", "", "staff")}
    ${stat("Deixaram de frequentar", n(D.dropout[1]), "Total estadual de 2026 · sem outra matrícula ativa", "negative", "dropout")}
    ${stat("Educação especial", n(ctx.special), "Cadastro de escolas ativas · pode sobrepor etapas", "", "special")}
  </div>
  <div class="grid equal">
    ${card("Quanto da oferta foi ocupada?", "A mesma escala nos dois anos. Preenchidas contam vínculos nas turmas principais.", occupancyComparison(
      [[current.year, totals], [priorYear, prior]].sort((a, b) => a[0] - b[0])
    ))}
    ${card("Estudantes por etapa", "Cadastro atual das escolas ativas. As etapas podem se sobrepor.", bars(
      stages.map(([index, label]) => [label, ctx.active.reduce((total, school) => total + school.counts[index], 0), null, `stage-${index}`])
    ))}
  </div>`;
  return screens([["painel", "Painel executivo", overview], ["indicadores", "Indicadores e gráficos", indicators]]);
}

function territory(ctx) {
  const area = territorial();
  const prev = new Map();
  for (const row of matchingClasses(current.year === 2026 ? 2025 : 2026, "")) {
    if (!row[3]) continue;
    const key = schoolById.get(row[1]).city;
    prev.set(key, (prev.get(key) || 0) + row[8]);
  }
  const rankings = {
    pressure: "Proporção de turmas principais com pressão", balance: "Saldo de vagas principais",
    occupancy: "Ocupação em turmas principais", growth: "Variação de vínculos principais · 2025 a 2026",
    special: "Parcela na educação especial", staff: "Lotações vinculadas por INEP",
  };
  const metric = item => {
    if (current.ranking === "pressure") return item.mainCount ? item.mainPressure / item.mainCount : null;
    if (current.ranking === "occupancy") return item.offered ? item.enrolled / item.offered : null;
    if (current.ranking === "special") return item.students ? item.special / item.students : null;
    if (current.ranking === "growth") {
      const [base, end] = current.year === 2026 ? [prev.get(item.id), item.enrolled] : [item.enrolled, prev.get(item.id)];
      return base && end != null ? (end - base) / base : null;
    }
    if (current.ranking === "balance" && !item.mainCount) return null;
    return item[current.ranking];
  };
  const selected = area.get(current.city);
  const entries = [...area.values()].filter(item => (item.schools || item.count || item.staff) && metric(item) != null)
    .sort((a, b) => metric(b) - metric(a));
  const ratio = ["pressure", "occupancy", "growth", "special"].includes(current.ranking);
  const cityBody = current.city ? `
    <p class="reading"><b>${escape(selected.name)}</b> · ${n(ctx.active.length)} escolas ativas · ${n(ctx.students)} estudantes</p>
    ${list([...ctx.schools].sort((a, b) => (b.counts?.[0] || 0) - (a.counts?.[0] || 0)).slice(0, 8).map(school => [
      schoolLink(school.id, school.name), school.cre + " · " + school.place, `${n(school.counts?.[0])} alunos`, false,
    ]))}
    <button class="quiet" data-nav="vagas">Ver catálogo e turmas</button>` : `
    <p class="reading">Selecione um município para abrir os indicadores e as escolas. O mapa agrupa escolas pelo município da localidade cadastrada.</p>`;
  const map = `<div class="grid two">${mapCard()}${card(current.city ? selected.name : "Consulta municipal", "Dados do recorte atual", cityBody)}</div>`;
  const regionalBars = creNames.filter(cre => !current.cre || cre === current.cre).map(cre => {
    const schools = D.schools.filter(school => school.active && school.cre === cre && (!current.city || school.city === current.city));
    const insight = `regional-${cre}`;
    insights.set(insight, () => ({
      title: `Escolas ativas · ${cre}`,
      description: `Cadastro do SDE em ${D.date}. Abra uma unidade para consultar sua ficha.`,
      body: table(["INEP", "Escola", "Localidade", "Estudantes"], schools.map(school => [
        escape(school.id), schoolLink(school.id, school.name), escape(school.place), n(school.counts[0]),
      ])),
      actions: `<button class="quiet" data-cre="${escape(cre)}">Abrir mapa da regional</button>`,
    }));
    return [cre, schools.reduce((sum, school) => sum + school.counts[0], 0), null, insight];
  }).filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  const ranking = `<div class="grid equal">${card("Ranking municipal", rankings[current.ranking], list(entries.map(item => [
      `<button class="link-button" data-city="${item.id}">${escape(item.name)}</button>`,
      `${n(item.schools)} escolas ativas · ${n(item.count)} turmas no recorte`,
      ratio ? pct(metric(item), 1) : n(metric(item)), current.ranking === "pressure" && item.mainPressure > 0,
    ])), `<select data-control="ranking" aria-label="Indicador do ranking">${options(Object.entries(rankings))}</select>`)}
    ${card("Regionais de ensino", "Estudantes em escolas ativas no cadastro de dezembro de 2026.", bars(regionalBars))}</div>`;
  const scatterData = [...area.values()].filter(item => item.mainCount);
  const masked = scatterData.filter(item => item.balance > 0 && item.mainPressure).sort((a, b) => b.mainPressure / b.mainCount - a.mainPressure / a.mainCount);
  const deficits = scatterData.filter(item => item.balance < 0).sort((a, b) => a.balance - b.balance);
  const tension = `<div class="grid two">${card("Onde o saldo esconde pressão", "CRE e modalidade filtram a comparação. O município selecionado aparece em destaque.",
    '<div class="history-stage"><canvas class="history-chart" id="tension-chart" role="img" aria-label="Saldo de vagas no eixo horizontal e porcentagem de turmas principais sob pressão no eixo vertical. Há uma lista de municípios ao lado."></canvas></div>',
    `<select data-control="tensionScale" aria-label="Unidade do saldo">${options([["vagas", "Saldo em vagas"], ["percentual", "Saldo em % da oferta"]])}</select>`)}
    ${card("Municípios para conferir", `${n(masked.length)} com saldo positivo e turmas sob pressão. ${n(deficits.length)} com saldo negativo.`,
      list([...deficits.slice(0, 4), ...masked.slice(0, 8)].map(item => [
        `<button class="link-button" data-city="${item.id}">${escape(item.name)}</button>`,
        `${n(item.balance)} de saldo · ${n(item.mainPressure)} de ${n(item.mainCount)} turmas sob pressão`,
        pct(item.mainPressure, item.mainCount), true,
      ])))}</div>`;
  return heading("Território e regionais", "Compare os municípios e abra a ficha de cada escola por INEP.")
    + screens([["mapa", "Mapa municipal", map], ["tensao", "Saldo × pressão", tension], ["ranking", "Municípios e CREs", ranking]]);
}

const classHeaders = ["Código e turma", "Série", "Modalidade", "Turno", "Tipo", "Oferta", "Preenchidas", "Saldo", "Extensão"];
function classCells(row) {
  return [
    `<b>${escape(row[2])}</b><br>${escape(row[6])}`, escape(row[4]), escape(row[5]),
    escape(shifts[row[10]] || row[10] || shifts[""]), row[3] ? "Principal" : "Não principal",
    n(row[7]), n(row[8]), colorBalance(row[9]), escape(row[11] || "—"),
  ];
}

function classFilters(rows) {
  const term = normalized(current.search);
  return rows.filter(row => {
    const school = schoolById.get(row[1]);
    return (current.shift === "*" || current.shift === row[10])
      && (!current.kind || (current.kind === "P") === row[3])
      && (!current.extension || row[11] === current.extension)
      && (!current.classGrade || row[4] === current.classGrade)
      && (current.risk !== "risk" || row[9] < 0)
      && (!term || normalized([row[1], row[2], row[4], row[5], row[6], school.name].join(" ")).includes(term));
  });
}

function vacancyMatrix(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!row[3]) continue;
    if (!groups.has(row[4])) groups.set(row[4], new Map());
    const turns = groups.get(row[4]);
    if (!turns.has(row[10])) turns.set(row[10], { totals: emptyTotals(), rows: [] });
    const cell = turns.get(row[10]);
    addClass(cell.totals, row);
    cell.rows.push(row);
  }
  const metric = current.matrixMeasure;
  const columns = Object.keys(shifts);
  const cells = [...groups.entries()].map(([grade, turns]) => {
    const totals = [...turns.values()].map(cell => cell.totals);
    const priority = totals.reduce((sum, item) => sum + item.mainPressure, 0);
    return [grade, turns, priority];
  }).sort((a, b) => b[2] - a[2] || order(a[0], b[0]));
  const max = Math.max(1, ...cells.flatMap(([, turns]) => [...turns.values()].map(cell => cell.totals.mainPressure)));
  const body = paged(["Série", ...columns.map(turn => shifts[turn])], cells, ([grade, turns]) => [
    `<b>${escape(grade || "Série não informada")}</b>`,
    ...columns.map(turn => {
      const cell = turns.get(turn);
      if (!cell) return "—";
      const totals = cell.totals;
      const id = `cell-${grade}-${turn}`;
      const value = metric === "pressure" ? n(totals.mainPressure) : pct(totals.enrolled, totals.offered);
      const intensity = metric === "pressure" ? Math.sqrt(totals.mainPressure / max)
        : totals.offered ? Math.min(1, totals.enrolled / totals.offered) : 0;
      insights.set(id, () => ({
        title: `${grade || "Série não informada"} · ${shifts[turn]}`,
        description: `${n(totals.mainCount)} turmas principais em ${current.year}, ${n(totals.offered)} vagas ofertadas e ${n(totals.enrolled)} preenchidas.`,
        body: table(["Escola", "Turma", "Oferta", "Preenchidas", "Saldo"], [...cell.rows]
          .sort((a, b) => a[9] - b[9]).slice(0, 14).map(row => [
            schoolLink(row[1], schoolById.get(row[1]).name), escape(row[2]), n(row[7]), n(row[8]), colorBalance(row[9]),
          ])),
        actions: `<button class="quiet" data-nav="vagas" data-edition="consulta" data-grade="${escape(grade)}" data-shift="${turn}">Ver todas as turmas do grupo</button>`,
      }));
      const risk = (metric === "pressure" && totals.mainPressure > 0) || (metric === "occupancy" && totals.enrolled > totals.offered);
      return `<button class="matrix-cell${risk ? " risk" : ""}" style="--level:${Math.round(12 + intensity * 32)}%" data-insight="${escape(id)}" aria-haspopup="dialog"><b>${value}</b><small>${n(totals.mainCount)} turmas</small></button>`;
    }),
  ], current.matrixPage, "matrix-page", 7);
  return card("Em que série e turno pesa mais?", "Turmas principais agrupadas pela série e pelo turno inferido. Clique numa célula para ver as turmas.", body,
    `<select data-control="matrixMeasure" aria-label="Indicador da matriz">${options([["pressure", "Turmas acima da oferta"], ["occupancy", "Ocupação de vagas"]])}</select>`);
}

function capacity(ctx) {
  if (current.classGrade && !ctx.classes.some(row => row[4] === current.classGrade)) current.classGrade = "";
  const showClasses = current.tab === "turmas";
  const tabs = `<div class="chips" aria-label="Consulta de vagas">${[["escolas", "Por escola"], ["turmas", "Por turma"]]
    .map(([id, label]) => `<button class="chip" data-tab="${id}" aria-pressed="${current.tab === id}">${label}</button>`).join("")}</div>`;
  const tools = `<div class="tools">
    <label>Busca<input data-control="search" value="${escape(current.search)}" placeholder="${showClasses ? "Escola, código ou turma" : "Escola, município ou INEP"}"></label>
    ${showClasses ? `
      <label>Turno inferido<select data-control="shift">${options([["*", "Todos"], ...Object.entries(shifts)])}</select></label>
      <label>Série<select data-control="classGrade">${options([["", "Todas"], ...[...new Set(ctx.classes.map(row => row[4]).filter(Boolean))].sort(order).map(grade => [grade, grade])])}</select></label>
      <label>Tipo de turma<select data-control="kind">${options([["", "Todos"], ["P", "Principais"], ["NP", "Não principais"]])}</select></label>
      <label>Extensão<select data-control="extension">${options([["", "Todas as turmas"], ["ABERTA", "Extensão aberta"], ["FECHADA", "Extensão fechada"]])}</select></label>` : ""}
    <label>Saldo<select data-control="risk">${options([
      ["", "Todos"], ["risk", "Só saldo negativo"],
      ...(!showClasses ? [["masked", "Saldo positivo com turmas sob pressão"]] : []),
    ])}</select></label>
    <button class="quiet" id="download">Baixar CSV</button></div>`;
  const term = normalized(current.search);
  const rows = showClasses ? classFilters(ctx.classes).sort((a, b) => a[9] - b[9]) : ctx.schools
    .filter(school => (!current.mode || ctx.bySchool.has(school.id))
      && (current.risk === "masked"
        ? (ctx.bySchool.get(school.id)?.balance ?? 0) > 0 && (ctx.bySchool.get(school.id)?.mainPressure ?? 0) > 0
        : !current.risk || (ctx.bySchool.get(school.id)?.balance ?? 0) < 0)
      && (!term || normalized([school.id, school.name, school.place, school.cre].join(" ")).includes(term)))
    .sort((a, b) => (ctx.bySchool.get(a.id)?.balance ?? Infinity) - (ctx.bySchool.get(b.id)?.balance ?? Infinity));
  const configured = rows.length;
  const rawSchool = school => {
    const total = ctx.bySchool.get(school.id);
    return [school.id, school.name, school.cre, school.place, school.active === null ? "Só no relatório de turmas" : school.active ? "Ativa" : "Fora do filtro",
      school.counts?.[0], total?.mainCount, total?.offered, total?.enrolled, total?.balance, total?.mainPressure];
  };
  const schoolHeaders = ["INEP", "Escola", "CRE", "Localidade", "Censo", "Alunos", "Turmas principais", "Oferta", "Preenchidas", "Saldo principal", "Principais com pressão"];
  const body = showClasses ? paged(["Escola", ...classHeaders], rows, row => [schoolLink(row[1], schoolById.get(row[1]).name), ...classCells(row)])
    : paged(schoolHeaders, rows, school => {
      const result = rawSchool(school);
      return [escape(result[0]), schoolLink(school.id, school.name), ...result.slice(2, 5).map(escape),
        ...result.slice(5, 9).map(n), result[9] == null ? "—" : colorBalance(result[9]), n(result[10])];
    });
  return {
    html: heading("Turmas e vagas", "Abra uma escola para ver cadastro, etapas, lotação, calendário e turmas por INEP.")
      + screens([["consulta", "Consulta", card(`${n(configured)} ${showClasses ? "turmas" : "escolas no recorte"}`, "Ordenação inicial pelo menor saldo. O turno é inferido do nome da turma.", tabs + tools + body)],
        ["matriz", "Série × turno", vacancyMatrix(ctx.classes)]]),
    csv: showClasses ? [["Ano", "INEP", "Escola", ...classHeaders], ...rows.map(row => [
      row[0], row[1], schoolById.get(row[1]).name, row[2] + " " + row[6], row[4], row[5], shifts[row[10]] || row[10],
      row[3] ? "Principal" : "Não principal", row[7], row[8], row[9], row[11],
    ])] : [schoolHeaders, ...rows.map(rawSchool)],
  };
}

function alerts(ctx) {
  const track = storage("educacao-alertas-v1", {});
  const negatives = ctx.pressure.filter(([, total]) => total.mainCount && total.balance < 0)
    .sort((a, b) => a[1].balance - b[1].balance);
  const masked = ctx.pressure.filter(([, total]) => total.mainCount && total.balance > 0)
    .sort((a, b) => b[1].mainPressure - a[1].mainPressure);
  const open = D.history.find(row => row[0] === 2025)[13];
  const registry = [
    ["turmas", "Crítica", "Turmas principais acima da capacidade", ctx.totals.mainPressure,
      "Turmas principais do recorte com saldo negativo. Conferir oferta e vínculos com a CRE antes de planejar expansão.", "vagas"],
    ["escolas", "Crítica", "Escolas com saldo principal negativo", negatives.length,
      "A oferta das turmas principais é inferior à ocupação cadastrada na escola.", "vagas"],
    ["oculto", "Alta", "Escolas com saldo positivo e pressão em turmas", masked.length,
      "A folga em algumas turmas principais convive com saldo negativo em outras. Conferir série e turno.", "vagas"],
    ["abandono", "Alta", "Deixaram de frequentar em 2026", D.dropout[1],
      "Total estadual sem outra matrícula ativa. O arquivo não traz município nem escola.", "inclusao"],
    ["calendario", "Atenção", "Calendários de 2025 ainda abertos", open,
      "Contagem estadual de códigos INEP no relatório de anos letivos.", "auditoria"],
    ["teste", "Atenção", "CTIC TESTE aparece na base", schoolById.get("11111111")?.counts?.[0],
      "Alunos na unidade de teste, fora da contagem de escolas ativas.", "auditoria"],
  ];
  const [id, priority, label, value, explanation, section] = registry.find(item => item[0] === current.alert);
  const record = track[id] || {};
  const overview = `<div class="grid equal">${card("Prioridades", "Escolha um alerta para abrir o encaminhamento.", list(
    registry.map(([key, level, title, count]) => [
      `<button class="link-button" data-open-alert="${key}" aria-pressed="${id === key}">${escape(title)}</button>`,
      level + " · " + (track[key]?.status || "A conferir"), n(count), level !== "Atenção",
    ])
  ))}${card(label, explanation, `
        <div class="alert-figure"><strong class="${priority !== "Atenção" ? "negative" : ""}">${n(value)}</strong>
        <span class="tag ${priority !== "Atenção" ? "risk" : ""}">${priority}</span></div>
        <div class="tools">
          <label>Responsável<input data-alert="${id}" data-field="owner" value="${escape(record.owner)}" placeholder="Equipe ou unidade"></label>
          <label>Prazo<input type="date" data-alert="${id}" data-field="due" value="${escape(record.due)}"></label>
          <label>Situação<select data-alert="${id}" data-field="status">${["A conferir", "Em andamento", "Concluído"].map(status =>
            `<option${status === record.status ? " selected" : ""}>${status}</option>`).join("")}</select></label>
        </div><button class="quiet" data-evidence="${id}" data-nav="${section}">Ver evidências</button>
        <p class="note">Os encaminhamentos ficam salvos neste navegador.</p>`)}</div>`;
  const evidence = `<div class="grid equal">
      ${card("Saldo principal negativo", "Unidades no recorte, da maior diferença para a menor.", list(negatives.map(([id, total]) =>
        [schoolLink(id, schoolById.get(id).name), schoolById.get(id).place, n(total.balance), true])))}
      ${card("A folga esconde pressão", "Escolas com saldo principal positivo e ao menos uma turma principal com saldo negativo.", list(masked.map(([id, total]) =>
        [schoolLink(id, schoolById.get(id).name), `Saldo principal: ${n(total.balance)}`, `${n(total.mainPressure)} turmas`, true])))}
    </div>`;
  return heading("Central de alertas", "Priorize a conferência com a SEDUC e registre encaminhamentos para a reunião.")
    + screens([["prioridades", "Prioridades", overview], ["escolas", "Escolas sob pressão", evidence]]);
}

function people(ctx) {
  const [allocations, teachers, people] = D.staff.resumo;
  const year = D.specialYears.find(row => row[0] === current.year);
  const schools = D.specialSchools.filter(row => row[0] === current.year
    && ((!current.cre && !current.city) || (schoolById.has(row[1]) && schoolMatches(schoolById.get(row[1]))))).sort((a, b) => b[4] - a[4]);
  const localStaff = D.staff.escolas.filter(row => (!current.cre && !current.city)
    || (schoolById.has(row[0]) && schoolMatches(schoolById.get(row[0])))).sort((a, b) => b[2] - a[2]);
  const listed = [...D.staff[current.personnel]].sort((a, b) => b[1] - a[1]);
  const linkIfKnown = (id, name) => schoolById.has(id) ? schoolLink(id, name) : escape(name);
  insights.set("staff", staffingInsight);
  insights.set("dropout", retentionInsight);
  insights.set("aee", () => ({
    title: "Atendimento Educacional Especializado",
    description: "Totais estaduais de alunos únicos no SDE. Nos totais por escola, um mesmo aluno pode aparecer em duas unidades.",
    body: table(["Ano", "Turmas AEE", "Alunos únicos", "Escolas"], D.specialYears.map(row => row.map(n))),
  }));
  listed.slice(0, 10).forEach(([label, count], index) => insights.set(`staff-category-${index}`, () => ({
    title: label, description: `Distribuição por ${current.personnel} de toda a rede. A planilha informa apenas o agregado desta categoria.`,
    body: table(["Categoria", "Registros"], [[escape(label), n(count)]]),
  })));
  const staffing = `<div class="stats pair">
      ${stat("Pessoas na lotação", n(people), "Rede estadual · consulta sem filtro de ano", "", "staff")}
      ${stat("Lotações docentes", n(teachers), `${n(allocations)} lotações em todas as funções`, "", "staff")}
    </div><div class="grid equal">
      ${card("Distribuição de lotações", "Consulta estadual. Disciplinas contam ocorrências nos campos do relatório.", bars(
        listed.slice(0, 10).map(([label, value], index) => [label, value, null, `staff-category-${index}`]))
        + `<details class="reading"><summary>Ver todos os registros de ${escape(current.personnel)}</summary>${table(
          ["Categoria", "Registros"], listed.map(([label, count]) => [escape(label), n(count)])
        )}</details>`, `<select data-control="personnel" aria-label="Distribuição de lotações">${options([["funções", "Função"], ["ambientes", "Ambiente"], ["disciplinas", "Disciplina"]])}</select>`)}
      ${card("Lotações por escola", "Vínculos de qualquer função. Uma pessoa pode ter mais de uma lotação.", list(
        localStaff.slice(0, 8).map(([id, name, count]) => [linkIfKnown(id, name), schoolById.get(id)?.place || `INEP ${id}`, n(count), false])
      ) + `<details class="reading"><summary>Ver ${n(localStaff.length)} unidades no recorte</summary>${table(
        ["INEP", "Unidade", "Lotações"], localStaff.map(([id, name, count]) => [escape(id), linkIfKnown(id, name), n(count)])
      )}</details>`)}</div>`;
  const inclusion = `<div class="stats pair">
      ${stat("Alunos únicos no AEE", n(year?.[2]), `Rede · ${n(year?.[1])} turmas AEE em ${current.year}`, "", "aee")}
      ${stat("Deixaram de frequentar", n(D.dropout[1]), "Rede · 2026 · sem outra matrícula ativa", "negative", "dropout")}
    </div><div class="grid equal">
      ${card("Atendimento Educacional Especializado", "Alunos por escola. Uma pessoa pode aparecer em mais de uma unidade.", list(
        schools.slice(0, 8).map(row => [linkIfKnown(row[1], row[2]), `${n(row[3])} turmas AEE`, n(row[4]), false])
      ) + `<details class="reading"><summary>Ver ${n(schools.length)} unidades com AEE no recorte</summary>${table(
        ["INEP", "Unidade", "Turmas AEE", "Alunos"], schools.map(row => [escape(row[1]), linkIfKnown(row[1], row[2]), n(row[3]), n(row[4])])
      )}</details>`)}
      ${card("Permanência escolar", "A consulta disponível mede a rede em 2026.", `
        <p class="reading"><b>${n(D.dropout[1])}</b> estudantes deixaram de frequentar e ficaram sem outra matrícula ativa.</p>
        <p class="note">A planilha não informa escola, município, série nem resultado equivalente de 2025 para esse indicador.</p>
        <p class="note">A educação especial do cadastro pode se sobrepor às etapas de ensino. AEE é outra consulta e tem sua própria contagem.</p>`)}
    </div>`;
  return heading("Pessoas, inclusão e permanência", "Três bases com regras próprias de contagem e diferentes recortes.")
    + screens([["lotacoes", "Lotações", staffing], ["inclusao", "Inclusão e permanência", inclusion]]);
}

const historicalMetrics = {
  capacity: ["Vagas em turmas principais", [4, 5], ["Oferta", "Preenchidas"]],
  classes: ["Turmas", [3, 7], ["Principais", "Não principais"]],
  calendar: ["Calendário por INEP", [13, 14], ["Abertos", "Fechados"]],
  coverage: ["Escolas no relatório de vagas", [1], ["Escolas"]],
};

function historyPanel() {
  const config = historicalMetrics[current.history];
  const compared = D.history.filter(row => row[0] >= 2025);
  const point = D.history.find(row => row[0] === current.historyYear);
  const chart = card(config[0], "Toque no gráfico ou escolha um ano para ver os valores.",
      `<div class="history-stage"><canvas class="history-chart" id="history-chart" role="img" aria-label="${escape(config[0])} de 2013 a 2026. Selecione um ano no campo Ano do gráfico."></canvas></div>
       <div class="history-readout"><b>${point[0]}</b>${config[1].map((column, index) => `<span>
          <i style="background:var(${index ? "--series-alt" : "--plot"})" aria-hidden="true"></i>${escape(config[2][index])} <strong>${n(point[column])}</strong></span>`).join("")}</div>`,
      `<div class="history-controls"><select data-control="history" aria-label="Indicador histórico">${options(Object.entries(historicalMetrics).map(([id, values]) => [id, values[0]]))}</select>
       <select data-control="historyYear" aria-label="Ano do gráfico">${options(D.history.map(row => [row[0], row[0]]))}</select></div>`);
  const comparison = `<div class="grid equal">${card("2025 × 2026", "Comparação estadual das turmas principais.", table(
      ["Indicador", "2025", "2026", "Diferença"], [[3, "Turmas principais"], [4, "Oferta"], [5, "Preenchidas"], [6, "Saldo líquido"]]
        .map(([index, label]) => [label, ...compared.map(row => n(row[index])), colorBalance(compared[1][index] - compared[0][index])])
    ))}${card("Cobertura da série", "Como ler o histórico", `
      <p class="reading">A série tem ${n(D.history[0][1])} escolas no relatório em 2013 e ${n(D.history.at(-1)[1])} em 2026.</p>
      <p class="note">A ocupação histórica conta vínculos. A planilha não traz uma série anual de estudantes únicos ou das modalidades antes de 2025.</p>`)}</div>`;
  const annual = card("Série anual completa", "Oferta e ocupação em turmas principais, com cobertura do calendário.", table(
        ["Ano", "Escolas", "Turmas P", "Oferta P", "Preenchidas P", "Saldo P", "Turmas NP", "INEPs no calendário", "Abertos", "Fechados"],
        D.history.map(row => [row[0], row[1], row[3], row[4], row[5], row[6], row[7], row[12], row[13], row[14]].map(n))
      ));
  return heading("A rede ao longo do tempo", "Série estadual de 2013 a 2026. A cobertura do relatório muda ao longo da série.")
    + screens([["linha", "Gráfico histórico", chart], ["comparativo", "2025 × 2026", comparison], ["tabela", "Tabela anual", annual]]);
}

function projections() {
  const blocks = new Map();
  for (const row of matchingClasses(2026, "")) {
    if (!row[3]) continue;
    const key = JSON.stringify([row[1], row[4], row[5], row[10]]);
    if (!blocks.has(key)) {
      blocks.set(key, { id: row[1], stage: JSON.stringify([row[4], row[5], row[10]]), offer: 0, fill: 0 });
    }
    const block = blocks.get(key);
    block.offer += row[7];
    block.fill += row[8];
  }
  const compatible = new Map();
  const all = new Map();
  for (const block of blocks.values()) {
    const school = schoolById.get(block.id);
    const expected = Math.round(block.fill * (1 + current.growth / 100));
    const deficit = Math.max(0, expected - block.offer);
    const surplus = Math.max(0, block.offer - expected);
    if (!all.has(block.id)) all.set(block.id, { school, offer: 0, fill: 0, expected: 0, deficit: 0, moved: 0, added: 0 });
    const row = all.get(block.id);
    row.offer += block.offer;
    row.fill += block.fill;
    row.expected += expected;
    row.deficit += deficit;
    if (!school.city) continue;
    const key = JSON.stringify([school.city, block.stage]);
    if (!compatible.has(key)) compatible.set(key, { surplus: 0, pressure: [] });
    const local = compatible.get(key);
    local.surplus += surplus;
    if (deficit) local.pressure.push([row, deficit]);
  }
  for (const { surplus, pressure } of compatible.values()) {
    let available = Math.floor(surplus * current.reach / 100);
    for (const [row, deficit] of pressure.sort((a, b) => b[1] - a[1])) {
      const moved = Math.min(available, deficit);
      row.moved += moved;
      available -= moved;
    }
  }
  const ranked = [...all.values()].sort((a, b) => (b.deficit - b.moved) - (a.deficit - a.moved));
  const selected = ranked.filter(row => schoolMatches(row.school));
  let rooms = current.extra;
  for (const row of selected) {
    const covered = Math.min(row.deficit - row.moved, rooms * current.size);
    row.added = covered;
    rooms -= Math.ceil(covered / current.size);
  }
  const remaining = row => row.deficit - row.moved - row.added;
  const areas = new Map(D.map.map(([id, name]) => [id, { id, name, estimate: 0, count: 0 }]));
  for (const row of ranked) {
    const area = areas.get(row.school.city);
    if (area) {
      area.estimate += remaining(row);
      area.count++;
    }
  }
  return { selected, areas, remaining, used: current.extra - rooms };
}

function planPanel(plan) {
  const { selected, remaining, used } = plan;
  const expected = selected.reduce((sum, row) => sum + row.expected, 0);
  const moved = selected.reduce((sum, row) => sum + row.moved, 0);
  const deficit = selected.reduce((sum, row) => sum + remaining(row), 0);
  const groups = selected.filter(row => remaining(row) > 0);
  const minimum = groups.reduce((sum, row) => sum + Math.ceil(remaining(row) / current.size), 0);
  const budget = Number(current.invest);
  const unit = Number(current.seatCost);
  const affordability = budget > 0 && unit > 0 ? Math.floor(budget / unit) : null;
  const scenario = (title, metric, value) => ({
    title, description: `Base de 2026 · crescimento de ${current.growth}% · ${n(used)} novas turmas aplicadas. Selecione uma unidade para abrir a ficha.`,
    body: table(["Escola", "Município ou localidade", metric], selected.map(row => [row, value(row)])
      .filter(([, count]) => count > 0).sort((a, b) => b[1] - a[1]).map(([row, count]) => [
        schoolLink(row.school.id, row.school.name), escape(row.school.place), n(count),
      ])),
  });
  insights.set("plan-demand", () => scenario("Demanda simulada por escola", "Vínculos", row => row.expected));
  insights.set("plan-deficit", () => scenario("Déficit após cenário", "Vagas", remaining));
  insights.set("plan-movement", () => scenario("Redistribuição simulada", "Vínculos", row => row.moved));
  insights.set("plan-classes", () => scenario("Turmas ainda necessárias", "Turmas", row => Math.ceil(remaining(row) / current.size)));
  const parameters = `<div class="chips" aria-label="Crescimento da demanda">
    ${[0, 5, 10, 15].map(value => `<button class="chip" data-growth="${value}" aria-pressed="${current.growth === value}">${value}%</button>`).join("")}</div>
    <label class="plan-label">Crescimento da demanda (%)<input data-control="growth" type="number" min="0" max="100" value="${current.growth}"></label>
    <div class="tools"><label>Novas turmas<input data-control="extra" type="number" min="0" max="20000" value="${current.extra}"></label>
    <label>Vagas por nova turma<input data-control="size" type="number" min="1" max="100" value="${current.size}"></label></div>
    <label class="plan-label">Parcela de vagas compatíveis a redistribuir: ${current.reach}%<input data-control="reach" type="range" step="5" min="0" max="100" value="${current.reach}"></label>
    <p class="note">Compatibilidade: mesmo município, série, modalidade e turno. O cenário não considera fila, distância, disponibilidade de salas ou regras de contratação.</p>`;
  const prompt = [
    ["Onde falta capacidade?", `${n(groups.length)} escolas com déficit no cenário. Consulte a lista por INEP e valide os registros com a CRE.`, groups.slice(0, 8)],
    ["Onde cabe redistribuir?", `${n(moved)} vínculos poderiam ser remanejados pela regra de compatibilidade com a parcela selecionada.`,
      [...selected].filter(row => row.moved).sort((a, b) => b.moved - a.moved).slice(0, 8)],
    ["Quanto o investimento cobre?", affordability == null ? "Informe orçamento e custo por vaga para obter uma estimativa."
      : `O orçamento cobre até ${n(affordability)} vagas pelo custo informado, antes de considerar restrições de execução.`, []],
  ];
  const capacityMap = `<div class="stats">
      ${stat("Demanda simulada", n(expected), "Vínculos estimados · cenário informado", "", "plan-demand")}
      ${stat("Déficit após cenário", n(deficit), "Vagas estimadas por agrupamento", "negative", "plan-deficit")}
      ${stat("Vínculos redistribuídos", n(moved), "Compatibilidade no mesmo município", "", "plan-movement")}
      ${stat("Turmas ainda necessárias", n(minimum), `Mínimo por escola · ${n(used)} turmas aplicadas no cenário`, "", "plan-classes")}
    </div>
    <div class="grid two">${mapCard("estimate", true)}${card("Hipóteses de planejamento", "Base fixa em 2026. CRE, município e modalidade seguem os filtros.", parameters)}</div>`;
  const investment = `<div class="grid equal">
      ${card("Prioridade por escola", "Saldo estimado após redistribuição e novas turmas.", list(groups.sort((a, b) => remaining(b) - remaining(a))
        .slice(0, 16).map(row => [schoolLink(row.school.id, row.school.name), row.school.place, `${n(remaining(row))} vagas`, true])))}
      ${card("Investimento e equipe", "A planilha não traz custos unitários, salas, orçamento executado ou parâmetros de jornada.", `
        <div class="tools"><label>Orçamento (R$)<input data-control="invest" type="number" min="0" step="any" value="${escape(current.invest)}" placeholder="Valor disponível"></label>
        <label>Custo por vaga (R$)<input data-control="seatCost" type="number" min="0" step="any" value="${escape(current.seatCost)}" placeholder="Custo de referência"></label></div>
        <label class="plan-label">Horas docentes semanais por nova turma<input data-control="hours" type="number" min="0" max="1000" value="${escape(current.hours)}" placeholder="Carga de referência"></label>
        <p class="reading">${affordability == null ? "Informe valores de referência para estimar o alcance do investimento."
          : `${n(affordability)} vagas cabem no orçamento informado. O custo de cobrir o déficit seria ${money.format(deficit * unit)} com essa hipótese.`}</p>
        <p class="note">${current.hours ? `As ${n(used)} turmas aplicadas representam ${n(used * Number(current.hours))} horas docentes semanais na hipótese informada.`
          : "Informe a carga semanal para estimar horas docentes das novas turmas."} Estimativa de horas, sem conversão em contratações.</p>`)}
    </div>`;
  const questions = card("Perguntas do gabinete", "Respostas calculadas com as hipóteses do cenário exibido.", prompt.map(([question, answer, evidence]) =>
      `<details class="reading"><summary>${escape(question)}</summary><p>${escape(answer)}</p>${evidence.length ? list(evidence.map(row =>
        [schoolLink(row.school.id, row.school.name), row.school.place, `${n(question.includes("redistribuir") ? row.moved : remaining(row))} vagas`, false])) : ""}</details>`
    ).join(""));
  return heading("Decisões para 2027", "Simulação exploratória com a ocupação de 2026 em turmas principais como base.")
    + screens([["capacidade", "Mapa e capacidade", capacityMap], ["investimento", "Investimento e equipe", investment],
      ["perguntas", "Perguntas do gabinete", questions]]);
}

function auditPanel() {
  const locations = D.schools.filter(school => school.active !== null && !school.city);
  const open = D.calendars.filter(row => row.at(-2) === "ABERTO");
  const calendars = D.calendars.filter(row => !current.search || normalized(row.slice(0, 2).join(" ")).includes(normalized(current.search)));
  const reconciliation = `<div class="grid equal">
      ${card("Conciliação com o SDE", `Planilha ${D.source} · consulta de ${D.date}.`, table(
        ["Conferência", "Apurado", "Referência", "Diferença", "Interpretação"],
        D.audit.map(row => row.map(escape))
      ))}
      ${card("Como interpretar", "As bases têm universos diferentes.", `
        <p class="reading">Estudantes são os registros de alunos das escolas ativas. Turmas e vagas incluem os registros do relatório de turmas, por ano e tipo.</p>
        <p class="note">O mapa e os alertas executivos medem pressão nas turmas principais. Oferta zerada com vínculos também entra no alerta. O saldo principal soma oferta menos vínculos dessas turmas. O catálogo permite conferir também turmas não principais.</p>
        <p class="note">Horários são inferidos do nome das turmas. Escolas rurais usam a marca do cadastro. A camada indígena usa a identificação no nome.</p>
        <p class="note">O mapa usa a malha de municípios do IBGE e vincula a localidade cadastrada ao município. A altura 3D representa a intensidade do indicador, em escala de raiz quadrada. As escolas aparecem na ficha municipal, pois a planilha não traz suas coordenadas.</p>
        <p class="note">${n(locations.length)} unidades do cadastro sem correspondência municipal.</p>
        ${locations.length ? list(locations.map(school => [schoolLink(school.id, school.name), school.place, school.id, false])) : ""}
        <p class="note">Distritos conferidos nas prefeituras de <a href="https://geoportal.portovelho.ro.gov.br/compendios_distritos.html" target="_blank" rel="noopener">Porto Velho</a>,
        <a href="https://novamamore.ro.gov.br/nova-mamore/" target="_blank" rel="noopener">Nova Mamoré</a>,
        <a href="https://ji-parana.ro.gov.br/noticias/semurf-conclui-cadastramento-de-imoveis-do-distrito-de-nova-londrina/" target="_blank" rel="noopener">Ji-Paraná</a> e
        <a href="https://guajaramirim.ro.gov.br/municipio/" target="_blank" rel="noopener">Guajará-Mirim</a>.</p>`)}
    </div>`;
  const exceptions = `<div class="grid equal">
      ${card("Unidades fora do filtro de ativas", "Cadastro geral x painel inicial do SDE.", list(
        D.schools.filter(school => school.active === false).map(school => [
          schoolLink(school.id, school.name), school.cre + " · INEP " + school.id, `${n(school.counts[0])} alunos`, true,
        ])
      ))}
      ${card("2025 ainda aberto", "Códigos INEP no relatório de anos letivos.", list(open.map(row => [
        schoolById.has(row[0]) ? schoolLink(row[0], row[1]) : escape(row[1]), "INEP " + row[0], row.at(-2), true,
      ])))}
    </div>`;
  const calendar = card("Situação anual por INEP", "Calendários abertos ou fechados. O calendário não indica atividade no Censo.", `
      <div class="tools"><label>Buscar no calendário<input data-control="search" value="${escape(current.search)}" placeholder="Nome ou INEP"></label></div>
      ${paged(["INEP", "Escola", ...D.history.map(row => row[0])], calendars, row => [
        escape(row[0]), schoolById.has(row[0]) ? schoolLink(row[0], row[1]) : escape(row[1]), ...row.slice(2).map(escape),
      ])}`);
  const events = card("Etapas letivas abertas", "Ocorrências na aba Auditoria do arquivo de origem.", paged(
      ["Escola", "INEP", "Ano", "Semestre", "Modalidade", "Etapa", "Turmas", "CRE"], D.pending,
      row => row.map(escape), current.auditPage || 1, "audit-page", 10
    ));
  return heading("Auditoria e fontes", "Confira as diferenças entre consultas, os calendários e como cada indicador foi calculado.")
    + screens([["conciliacao", "Conciliação e método", reconciliation], ["unidades", "Unidades em conferência", exceptions],
      ["calendario", "Calendários por INEP", calendar], ["ocorrencias", "Etapas abertas", events]]);
}

function surface(canvas) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  const density = Math.min(devicePixelRatio, 2);
  canvas.width = width * density;
  canvas.height = height * density;
  const context = canvas.getContext("2d");
  context.scale(density, density);
  return { context, width, height };
}

const bounds = { left: Infinity, right: -Infinity, top: -Infinity, bottom: Infinity };
for (const [, , paths] of D.map) for (const path of paths) for (const [x, y] of path) {
  bounds.left = Math.min(bounds.left, x);
  bounds.right = Math.max(bounds.right, x);
  bounds.top = Math.max(bounds.top, y);
  bounds.bottom = Math.min(bounds.bottom, y);
}

function tooltip(event, label) {
  const tip = $("#tip");
  tip.hidden = !label;
  if (!label) return;
  tip.textContent = label;
  tip.style.left = Math.max(4, Math.min(event.clientX + 13, innerWidth - tip.offsetWidth - 8)) + "px";
  tip.style.top = Math.max(4, Math.min(event.clientY + 13, innerHeight - tip.offsetHeight - 8)) + "px";
}

function mapData(areas, plan) {
  const measure = plan ? "estimate" : current.layer === "pressure" ? "mainPressure" : current.layer;
  const values = new Map();
  for (const [id, area] of areas) {
    const basis = {
      estimate: area.count, mainPressure: area.mainCount, balance: area.mainCount,
      occupancy: area.offered, staff: area.staffSource,
    };
    const value = measure === "occupancy" ? area.offered ? 100 * area.enrolled / area.offered : 0 : area[measure] || 0;
    values.set(id, { value, hasData: Boolean(basis[measure] ?? area.schools) });
  }
  const max = Math.max(1, ...[...values.values()].map(item => Math.abs(item.value)));
  for (const item of values.values()) {
    const strength = Math.sqrt(Math.abs(item.value) / max);
    const risk = ["estimate", "mainPressure"].includes(measure) || item.value < 0 || (measure === "occupancy" && item.value > 100);
    const color = (risk ? mapScale.red : mapScale.blue)[Math.min(3, Math.floor(4 * strength))];
    item.color = !item.hasData ? mapScale.missing : item.value === 0 ? mapScale.zero : color;
    item.height = !item.hasData ? .4 : .8 + strength * 9;
    item.label = !item.hasData ? "Sem dado" : measure === "occupancy" ? decimal.format(item.value) + "%" : n(item.value);
  }
  return values;
}

function drawMap(canvas, values) {
  const { context: ctx, width, height } = surface(canvas);
  if (!width || !height) return;
  const scale = Math.min((width - 46) / (bounds.right - bounds.left), (height - 28) / (bounds.top - bounds.bottom));
  const left = (width - scale * (bounds.right - bounds.left)) / 2;
  const top = (height - scale * (bounds.top - bounds.bottom)) / 2;
  const paths = D.map.map(([id, name, rings]) => {
    const path = new Path2D();
    for (const ring of rings) {
      ring.forEach(([x, y], index) => path[index === 0 ? "moveTo" : "lineTo"](
        left + (x - bounds.left) * scale, top + (bounds.top - y) * scale
      ));
      path.closePath();
    }
    return { id, name, path, ...values.get(id) };
  });
  let hover;
  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    for (const item of paths) {
      ctx.fillStyle = item.color;
      ctx.fill(item.path, "evenodd");
      ctx.lineWidth = .85;
      ctx.strokeStyle = "#0d2240";
      ctx.stroke(item.path);
    }
    for (const selected of paths.filter(item => item.id === current.city || item === hover)) {
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = selected.id === current.city ? "#ffd581" : "#f2f7ff";
      ctx.stroke(selected.path);
    }
  };
  const hit = event => {
    const rect = canvas.getBoundingClientRect();
    return paths.find(item => ctx.isPointInPath(item.path, (event.clientX - rect.left) * canvas.width / rect.width,
      (event.clientY - rect.top) * canvas.height / rect.height, "evenodd"));
  };
  canvas.onpointermove = event => {
    hover = hit(event);
    canvas.style.cursor = hover ? "pointer" : "";
    tooltip(event, hover ? `${hover.name} · ${hover.label}` : "");
    paint();
  };
  canvas.onpointerleave = event => { hover = null; tooltip(event, ""); paint(); };
  canvas.onclick = event => { const selected = hit(event); if (selected) chooseCity(selected.id); };
  paint();
}

function syncMap(canvas, values) {
  const stage = canvas.parentElement;
  drawMap(canvas, values);
  if (current.mapMode === "2d" || webglUnavailable) return;
  if (educationMap === undefined) educationMap = createEducationMap(D.map);
  const fallback = () => {
    webglUnavailable = true;
    stage.removeAttribute("data-webgl");
    stage.querySelector('[data-map-mode="3d"]').disabled = true;
    stage.querySelector('[data-map-mode="3d"]').setAttribute("aria-pressed", "false");
    stage.querySelector('[data-map-mode="2d"]').setAttribute("aria-pressed", "true");
  };
  if (!educationMap) return fallback();
  const places = [...values].filter(([, item]) => item.hasData && item.value !== 0)
    .sort(([, a], [, b]) => Math.abs(b.value) - Math.abs(a.value));
  if (!educationMap.attach(stage, {
    selected: current.city,
    expanded: current.mapExpanded,
    labels: places.slice(0, stage.clientWidth < 500 ? 2 : 4).map(([id]) => id),
    style: id => values.get(id),
    valueLabel: id => values.get(id).label,
    onPick: chooseCity,
    tooltip,
    onUnavailable: fallback,
  })) fallback();
}

function drawTension(canvas, data) {
  const { context: ctx, width, height } = surface(canvas);
  if (width < 140 || height < 110) return;
  const color = name => getComputedStyle(document.body).getPropertyValue(name).trim();
  const left = 57;
  const right = width - 16;
  const top = 30;
  const bottom = height - 44;
  const asPercent = current.tensionScale === "percentual";
  const activeData = asPercent ? data.filter(item => item.offered) : data;
  const saldo = item => asPercent ? 100 * item.balance / item.offered : item.balance;
  const saldoLabel = value => asPercent ? decimal.format(value) + "%" : n(Math.round(value));
  const lowest = Math.min(0, ...activeData.map(saldo));
  const highest = Math.max(1, ...activeData.map(saldo));
  const largestRate = Math.max(.05, ...activeData.map(item => item.mainPressure / item.mainCount));
  const limit = Math.min(1, Math.ceil(largestRate * 10) / 10);
  const px = value => left + (right - left) * (value - lowest) / (highest - lowest);
  const py = value => bottom - (bottom - top) * value / limit;
  const marks = activeData.map(item => ({ ...item, x: px(saldo(item)), y: py(item.mainPressure / item.mainCount) }));
  let active;
  function paint() {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = color("--coral-soft");
    ctx.fillRect(left, top, px(0) - left, bottom - top);
    ctx.font = "12px Inter, sans-serif";
    for (let tick = 0; tick <= 4; tick++) {
      const y = py(limit * tick / 4);
      ctx.strokeStyle = color("--line");
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.textAlign = "right";
      ctx.fillStyle = color("--muted");
      ctx.fillText(pct(limit * tick, 4), left - 6, y + 4);
    }
    ctx.textAlign = "left";
    ctx.fillText("% de turmas principais sob pressão", left, 18);
    ctx.strokeStyle = color("--muted");
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(px(0), top); ctx.lineTo(px(0), bottom); ctx.stroke();
    ctx.setLineDash([]);
    ctx.textAlign = "center";
    const start = Math.max(left + 6, px(lowest));
    ctx.fillText(saldoLabel(lowest), start, bottom + 16);
    ctx.fillText(saldoLabel((lowest + highest) / 2), px((lowest + highest) / 2), bottom + 16);
    ctx.fillText(saldoLabel(highest), right - 8, bottom + 16);
    ctx.fillText(asPercent ? "Saldo em % da oferta principal" : "Saldo de vagas principais", (left + right) / 2, height - 7);
    for (const mark of marks) {
      const selected = mark === active || mark.id === current.city;
      ctx.fillStyle = color(mark.balance < 0 ? "--coral" : "--plot");
      ctx.beginPath(); ctx.arc(mark.x, mark.y, selected ? 7 : 4, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color("--surface");
      ctx.lineWidth = selected ? 2.5 : 1;
      ctx.stroke();
    }
    if (!marks.length) {
      ctx.fillStyle = color("--muted");
      ctx.fillText("Sem turmas principais no recorte", width / 2, height / 2);
    }
  }
  const nearest = event => {
    const rect = canvas.getBoundingClientRect();
    let distance = 14;
    let point;
    for (const mark of marks) {
      const delta = Math.hypot(mark.x - (event.clientX - rect.left), mark.y - (event.clientY - rect.top));
      if (delta < distance) { distance = delta; point = mark; }
    }
    return point;
  };
  canvas.onpointermove = event => {
    active = nearest(event);
    canvas.style.cursor = active ? "pointer" : "";
    tooltip(event, active ? `${active.name} · ${saldoLabel(saldo(active))} de saldo · ${pct(active.mainPressure, active.mainCount)} sob pressão` : "");
    paint();
  };
  canvas.onpointerleave = event => { active = null; tooltip(event, ""); paint(); };
  canvas.onclick = event => { const item = nearest(event); if (item) chooseCity(item.id, false); };
  paint();
}

function drawHistory(canvas) {
  const { context: ctx, width, height } = surface(canvas);
  if (!width || !height) return;
  const config = historicalMetrics[current.history];
  const color = name => getComputedStyle(document.body).getPropertyValue(name).trim();
  const top = 17;
  const bottom = height - 32;
  const left = width < 380 ? 46 : 65;
  const right = width - 15;
  const peak = Math.max(...D.history.flatMap(row => config[1].map(index => row[index])));
  const magnitude = 10 ** Math.floor(Math.log10(peak / 4));
  const increment = Math.ceil(peak / (4 * magnitude)) * magnitude;
  const max = increment * 4;
  const point = (value, index) => [left + (right - left) * index / (D.history.length - 1), bottom - value / max * (bottom - top)];
  const selected = D.history.findIndex(row => row[0] === current.historyYear);
  const indexAt = event => {
    const x = event.clientX - canvas.getBoundingClientRect().left;
    return Math.min(D.history.length - 1, Math.max(0, Math.round((x - left) * (D.history.length - 1) / (right - left))));
  };
  let hovered = -1;
  const paint = () => {
    ctx.clearRect(0, 0, width, height);
    ctx.font = "12px system-ui";
    for (let i = 0; i <= 4; i++) {
      const y = point(i * increment, 0)[1];
      ctx.strokeStyle = color("--line");
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke();
      ctx.fillStyle = color("--muted");
      ctx.textAlign = "right";
      ctx.fillText(n(i * increment), left - 7, y + 4);
    }
    ctx.textAlign = "center";
    D.history.forEach((row, index) => {
      if (index % (width < 520 ? 4 : 2) === 0 || index === D.history.length - 1) {
        ctx.fillText(row[0], point(0, index)[0], bottom + 21);
      }
    });
    const selectedX = point(0, selected)[0];
    ctx.strokeStyle = color("--accent");
    ctx.lineWidth = 1.25;
    ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(selectedX, top); ctx.lineTo(selectedX, bottom); ctx.stroke();
    ctx.setLineDash([]);
    config[1].forEach((column, series) => {
      ctx.strokeStyle = color(series ? "--series-alt" : "--plot");
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      D.history.forEach((row, index) => ctx[index === 0 ? "moveTo" : "lineTo"](...point(row[column], index)));
      ctx.stroke();
      D.history.forEach((row, index) => {
        ctx.beginPath(); ctx.arc(...point(row[column], index), index === hovered || index === selected ? 5 : 2.4, 0, Math.PI * 2); ctx.fill();
      });
    });
  };
  canvas.style.cursor = "crosshair";
  canvas.onpointermove = event => {
    hovered = indexAt(event);
    const row = D.history[hovered];
    tooltip(event, [row[0], ...config[1].map((column, series) => config[2][series] + ": " + n(row[column]))].join(" · "));
    paint();
  };
  canvas.onclick = event => {
    current.historyYear = D.history[indexAt(event)][0];
    render();
  };
  canvas.onpointerleave = event => { hovered = -1; tooltip(event, ""); paint(); };
  paint();
}

const detail = { school: null, page: 1, year: 2026 };
function showInsight(id) {
  const lookup = insights.get(id);
  if (!lookup) return;
  const result = lookup();
  activeInsight = id;
  $("#detail-back").hidden = true;
  $("#detail-kicker").textContent = "Dados do indicador";
  $("#detail-title").textContent = result.title;
  $("#detail-body").innerHTML = `<p class="reading">${escape(result.description)}</p>${result.body}
    ${result.actions ? `<div class="insight-nav">${result.actions}</div>` : ""}<p class="note">Fonte: SDE · ${escape(D.date)}</p>`;
  if (!$("#detail").open) $("#detail").showModal();
  else $("#close-detail").focus();
}

function showDetail() {
  const school = detail.school;
  const row = calendarById.get(school.id);
  const aee = D.specialSchools.find(item => item[0] === detail.year && item[1] === school.id);
  const classes = D.classes.filter(row => row[1] === school.id && row[0] === detail.year).sort((a, b) => a[9] - b[9]);
  const totals = classes.reduce(addClass, emptyTotals());
  $("#detail-kicker").textContent = (school.cre || "Unidade escolar") + " · INEP " + school.id;
  $("#detail-title").textContent = school.name;
  $("#detail-back").hidden = !activeInsight;
  $("#detail-body").innerHTML = `
    <p class="sub">${escape(school.place)} · ${school.active === null ? "Fora do relatório de cadastro de escolas" : school.active ? "Ativa no Censo" : "Fora do filtro de ativas no Censo"}</p>
    <div class="stats" style="margin-top:12px">
      ${stat("Alunos no cadastro", n(school.counts?.[0]), "Consulta em " + D.date)}
      ${stat("Turmas", n(totals.count), `${n(totals.mainCount)} principais`)}
      ${stat("Saldo principal", n(totals.balance), `${n(totals.enrolled)} de ${n(totals.offered)} vagas preenchidas`, totals.balance < 0 ? "negative" : "positive")}
      ${stat("Lotações", n(staffById.get(school.id)), "Consulta sem filtro de ano")}
    </div>
    <div class="grid equal">${card("Cadastro", D.public ? "Endereço e e-mail institucional, quando disponível." : "Endereço e contatos informados na planilha.", `
      <p>${escape(school.address || "Endereço indisponível")}</p><p>${escape(school.zone)}</p>
      <p class="note">${escape(school.modes)}</p>`)}
      ${card("Etapas e atendimento", "Quantitativos do cadastro escolar e do AEE.", bars(school.counts ? [
        ["Infantil", school.counts[1]], ["Fundamental", school.counts[2]], ["Médio", school.counts[5]], ["Educação especial", school.counts[6]],
      ] : []) + `<p class="note">Alunos AEE na escola em ${detail.year}: ${n(aee?.[4])}. Calendário ${detail.year}: ${escape(row?.[detail.year - 2013 + 2] || "sem registro")}.</p>`)}
    </div>
    ${card("Turmas da unidade", `${n(totals.pressure)} turmas com preenchimento acima da oferta.`,
      paged(classHeaders, classes, classCells, detail.page, "detail-page", 10),
      `<select id="detail-year" aria-label="Ano das turmas da escola">${options([[2026, "2026"], [2025, "2025"]])}</select>`)}`;
  $("#detail-year").value = String(detail.year);
  if (!$("#detail").open) $("#detail").showModal();
}

function cityOptions() {
  const allowed = citiesByCre.get(current.cre);
  return [["", "Todos os municípios"], ...D.map.filter(([id]) => !allowed || allowed.has(id)).map(([id, name]) => [id, name])];
}

function saveView() {
  const url = new URL(location.href);
  for (const [key, value] of Object.entries({
    ano: current.year === 2026 ? "" : current.year, cre: current.cre, municipio: current.city,
    modalidade: current.mode, camada: current.layer === "students" ? "" : current.layer,
    tela: current.screens[current.section] === editions[0]?.[0] ? "" : current.screens[current.section],
  })) {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
  }
  url.hash = current.section === "visao" ? "" : current.section;
  if (url.href !== location.href) history.replaceState(null, "", url.href);
  return url.href;
}

function filters() {
  $("#year").innerHTML = options([[2026, "2026"], [2025, "2025"]]);
  $("#cre").innerHTML = options([["", "Todas as CREs"], ...creNames.map(cre => [cre, cre])]);
  const cities = cityOptions();
  if (!cities.some(([id]) => id === current.city)) current.city = "";
  const year = current.section === "plano" ? 2026 : current.year;
  const availableModes = [...new Set(matchingClasses(year, current.city, "").map(row => row[5]).filter(Boolean))].sort(order);
  if (current.mode && !availableModes.includes(current.mode)) current.mode = "";
  $("#city").innerHTML = options(cities);
  $("#mode").innerHTML = options([["", "Todas as modalidades"], ...availableModes.map(mode => [mode, mode])]);
  for (const key of ["year", "cre", "city", "mode"]) $("#" + key).value = current[key];
  $("#year").disabled = current.section === "plano";
  if (current.section === "plano") $("#year").value = "2026";
  const hide = ["historico", "auditoria"].includes(current.section);
  $("#filters").hidden = hide;
  const toggle = $("#toggle-filters");
  toggle.hidden = hide;
  const filtersApplied = [current.year !== 2026 && current.section !== "plano", current.cre, current.city, current.mode].filter(Boolean).length;
  toggle.textContent = filtersApplied ? `Filtros (${filtersApplied})` : "Filtros";
}

function download(rows) {
  const data = rows.map(row => row.map(value => {
    let cell = String(value ?? "");
    if (typeof value === "string" && /^[=+\-@\t\r]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  }).join(";")).join("\r\n");
  const href = URL.createObjectURL(new Blob(["\ufeff", data], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = `educacao-${current.tab}-${current.year}.csv`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function render() {
  const active = document.activeElement;
  const focusedControl = $("#view").contains(active) ? active.dataset.control : null;
  tooltip(null, "");
  document.body.classList.toggle("inner", current.section !== "visao");
  $("#navigation").innerHTML = Object.entries(sections).map(([id, label]) =>
    `<button data-nav="${id}" ${current.section === id ? 'aria-current="page"' : ""}>${label}</button>`).join("");
  filters();
  const ctx = context();
  insights.clear();
  let output;
  let csv;
  let plan;
  switch (current.section) {
    case "territorio": output = territory(ctx); break;
    case "vagas": ({ html: output, csv } = capacity(ctx)); break;
    case "alertas": output = alerts(ctx); break;
    case "inclusao": output = people(ctx); break;
    case "historico": output = historyPanel(); break;
    case "plano": plan = projections(); output = planPanel(plan); break;
    case "auditoria": output = auditPanel(); break;
    default: output = executive(ctx);
  }
  $("#view").innerHTML = output;
  saveView();
  $("#view").scrollTop = 0;
  for (const input of $("#view").querySelectorAll("select[data-control]")) {
    input.value = current[input.dataset.control];
  }
  if (focusedControl) $("#view").querySelector(`[data-control="${focusedControl}"]`)?.focus({ preventScroll: true });
  if (csv) $("#download").onclick = () => download(csv);
  const activeEdition = editions.findIndex(([id]) => id === current.screens[current.section]);
  $("#previous-screen").hidden = editions.length < 2;
  $("#next-screen").hidden = editions.length < 2;
  $("#previous-screen").disabled = activeEdition <= 0;
  $("#next-screen").disabled = activeEdition === editions.length - 1;
  const selectedTab = $("#view .screen-nav [aria-current='page']");
  if (selectedTab) selectedTab.parentElement.scrollLeft = selectedTab.offsetLeft - selectedTab.parentElement.offsetLeft - 10;
  if (observer) observer.disconnect();
  const map = $(".screen:not([hidden]) #municipal-map");
  const chart = $(".screen:not([hidden]) #history-chart");
  const tension = $(".screen:not([hidden]) #tension-chart");
  if (map || chart || tension) {
    const values = map ? mapData(plan?.areas || territorial(), Boolean(plan)) : null;
    const tensionData = tension ? [...territorial().values()].filter(item => item.mainCount) : null;
    const redraw = () => {
      if (map) syncMap(map, values);
      if (chart) drawHistory(chart);
      if (tension) drawTension(tension, tensionData);
    };
    observer = new ResizeObserver(redraw);
    observer.observe(map ? map.parentElement : chart || tension);
    redraw();
  }
}

function navigate(id) {
  if (id === current.section) {
    render();
    return;
  }
  current.section = id;
  current.page = 1;
  current.search = "";
  current.mapExpanded = false;
  render();
  $("#conteudo").focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function chooseCity(id, toggle = true) {
  current.city = toggle && current.city === id ? "" : id;
  if (current.city && current.cre && !citiesByCre.get(current.cre)?.has(current.city)) current.cre = "";
  current.page = 1;
  if (current.section === "visao" && current.city) {
    current.screens.territorio = "mapa";
    navigate("territorio");
  }
  else {
    if (current.section === "territorio" && !toggle) current.screens.territorio = "mapa";
    render();
  }
}

function chooseScreen(id, focus = false) {
  current.screens[current.section] = id;
  current.page = 1;
  current.matrixPage = 1;
  render();
  if (focus) $("#view [aria-current='page']")?.focus({ preventScroll: true });
}

function stepScreen(delta) {
  const index = Math.max(0, editions.findIndex(([id]) => id === current.screens[current.section]));
  const next = editions[index + delta];
  if (next) chooseScreen(next[0], true);
}

const controls = new Set(["year", "cre", "city", "mode"]);
const numeric = { growth: [0, 100], size: [1, 100], extra: [0, 20000], reach: [0, 100] };
document.addEventListener("change", event => {
  const input = event.target;
  if (input.dataset.alert) {
    const records = storage("educacao-alertas-v1", {});
    if (!records[input.dataset.alert]) records[input.dataset.alert] = {};
    records[input.dataset.alert][input.dataset.field] = input.value;
    store("educacao-alertas-v1", records);
    return;
  }
  if (input.id === "detail-year") {
    detail.year = Number(input.value);
    detail.page = 1;
    showDetail();
    return;
  }
  const key = input.dataset.control || (controls.has(input.id) ? input.id : "");
  if (!key) return;
  if (numeric[key]) {
    const [min, max] = numeric[key];
    current[key] = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0)));
  } else {
    current[key] = ["year", "historyYear"].includes(key) ? Number(input.value) : input.value;
  }
  current.page = 1;
  current.matrixPage = 1;
  render();
});

document.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const action = button.dataset;
  if (action.screen) {
    chooseScreen(action.screen, true);
  } else if (action.mapMode) {
    current.mapMode = action.mapMode;
    store("educacao-mapa", current.mapMode);
    render();
    $(".screen:not([hidden]) [data-map-mode='" + current.mapMode + "']")?.focus({ preventScroll: true });
  } else if (action.mapAction) {
    const command = action.mapAction;
    if (command === "expand") {
      current.mapExpanded = !current.mapExpanded;
      render();
      $(".screen:not([hidden]) [data-map-action=expand]")?.focus({ preventScroll: true });
    } else if (command === "reset") educationMap?.reset();
    else educationMap?.zoom(command === "zoom-in" ? 1.18 : 1 / 1.18);
  } else if (action.insight) {
    showInsight(action.insight);
  } else if (action.cre) {
    current.cre = action.cre;
    current.city = "";
    if (action.year) current.year = Number(action.year);
    current.screens.territorio = "mapa";
    $("#detail").close();
    navigate("territorio");
  } else if (action.openAlert) {
    current.alert = action.openAlert;
    render();
    $("#view [data-open-alert][aria-pressed='true']")?.focus({ preventScroll: true });
  } else if (action.nav) {
    if ($("#detail").open) $("#detail").close();
    if (action.year) current.year = Number(action.year);
    if (action.edition) current.screens[action.nav] = action.edition;
    if (action.grade !== undefined) {
      Object.assign(current, { tab: "turmas", classGrade: action.grade, shift: action.shift, kind: "P", risk: "", extension: "" });
    } else if (action.evidence === "turmas" || action.evidence === "escolas") {
      current.tab = action.evidence;
      current.risk = "risk";
      current.kind = action.evidence === "turmas" ? "P" : "";
      current.shift = "*";
      current.extension = "";
      current.classGrade = "";
    } else if (action.evidence === "oculto") {
      current.tab = "escolas";
      current.risk = "masked";
    } else if (action.nav === "vagas") {
      current.tab = "escolas";
      current.risk = "";
      current.classGrade = "";
    }
    navigate(action.nav);
  } else if (action.school) {
    detail.school = schoolById.get(action.school);
    detail.year = current.section === "plano" ? 2026 : current.year;
    detail.page = 1;
    showDetail();
  } else if (action.city) {
    chooseCity(action.city, false);
  } else if (action.tab) {
    current.tab = action.tab;
    current.page = 1;
    current.search = "";
    if (action.tab === "turmas" && current.risk === "masked") current.risk = "";
    render();
  } else if (action.page) {
    current.page = Number(action.page);
    render();
  } else if (action.detailPage) {
    detail.page = Number(action.detailPage);
    showDetail();
  } else if (action.auditPage) {
    current.auditPage = Number(action.auditPage);
    render();
  } else if (action.matrixPage) {
    current.matrixPage = Number(action.matrixPage);
    render();
  } else if (action.growth) {
    current.growth = Number(action.growth);
    render();
  }
});

$("#reset").onclick = () => {
  Object.assign(current, { year: 2026, cre: "", city: "", mode: "", search: "", page: 1, matrixPage: 1, shift: "*", kind: "", extension: "", risk: "", classGrade: "" });
  render();
};
$("#share-view").onclick = async event => {
  const button = event.currentTarget;
  const url = saveView();
  try {
    await navigator.clipboard.writeText(url);
    button.textContent = "Link copiado";
    setTimeout(() => { button.textContent = "Copiar recorte"; }, 1700);
  } catch {
    window.prompt("Copie o link deste recorte", url);
  }
};
$("#close-detail").onclick = () => $("#detail").close();
$(".brand").onclick = event => {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  current.screens.visao = "painel";
  navigate("visao");
};
$("#detail").addEventListener("close", () => { activeInsight = ""; });
$("#detail-back").onclick = () => showInsight(activeInsight);
$("#print").onclick = () => window.print();
$("#toggle-filters").onclick = event => {
  const button = event.currentTarget;
  button.setAttribute("aria-expanded", String(button.getAttribute("aria-expanded") !== "true"));
};
$("#previous-screen").onclick = () => stepScreen(-1);
$("#next-screen").onclick = () => stepScreen(1);
document.addEventListener("keydown", event => {
  if ($("#detail").open || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key === "Escape" && current.mapExpanded) {
    current.mapExpanded = false;
    render();
    $(".screen:not([hidden]) [data-map-action=expand]")?.focus({ preventScroll: true });
    return;
  }
  if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
  if (!event.target.closest(".screen-nav") && (!document.body.classList.contains("present")
      || event.target.closest("input,select,a,summary"))) return;
  event.preventDefault();
  stepScreen(event.key === "ArrowLeft" ? -1 : 1);
});
const theme = $("#theme");
function setTheme(dark) {
  document.body.dataset.theme = dark ? "dark" : "light";
  theme.textContent = dark ? "Modo claro" : "Modo escuro";
  theme.setAttribute("aria-pressed", String(dark));
  store("educacao-theme", dark);
}
theme.onclick = () => { setTheme(document.body.dataset.theme !== "dark"); render(); };
setTheme(storage("educacao-theme", false));
const presentation = $("#presentation");
function present(on) {
  document.body.classList.toggle("present", on);
  presentation.textContent = on ? "Sair da apresentação" : "Apresentar";
  presentation.setAttribute("aria-pressed", String(on));
}
presentation.onclick = async () => {
  const on = !document.body.classList.contains("present");
  present(on);
  try {
    if (on && document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
    else if (!on && document.fullscreenElement) await document.exitFullscreen();
  } catch { /* o modo visual funciona quando o navegador bloqueia tela cheia */ }
};
document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) present(false); });
window.addEventListener("hashchange", () => { if (sections[location.hash.slice(1)]) navigate(location.hash.slice(1)); });

$("#snapshot").textContent = "SDE · " + D.date;
$("#coverage").textContent = n(creNames.length) + " CREs";
$("#map-coverage").textContent = n(D.map.length) + " municípios no mapa";
$("#source").textContent = D.source + " · consulta de " + D.date;
render();
