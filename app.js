"use strict";

const $ = (id) => document.getElementById(id);
const { request, renderDiff: renderDiffLines } = window.Parliament;
let current = null;
let renderedDiff = null;
let connectionLost = false;
let busy = false;

function notice(message, kind = "error") {
  const element = $("notice");
  element.textContent = message;
  element.dataset.kind = kind;
  element.hidden = !message;
}

function renderDiff(text) {
  if (text === renderedDiff) return;
  renderedDiff = text;
  const lines = text.split("\n");
  renderDiffLines($("diff-content"), text);
  $("diff-stats").textContent = `${lines.length} lignes · ${new Blob([text]).size.toLocaleString("fr-FR")} octets`;
}

function render(state) {
  current = state;
  const { phase, error } = state.debate;
  const running = phase === "opening" || phase === "rebuttal";
  const complete = phase === "complete";
  $("round-label").textContent = `SÉANCE ${String(state.round || 1).padStart(2, "0")}`;
  $("session-file").textContent = state.filename;
  $("diff-filename").textContent = state.filename;
  $("source-tag").textContent = state.source === "demo" ? "DÉMONSTRATION" : state.source === "pr" ? "PULL REQUEST" : "FICHIER IMPORTÉ";
  $("phase-label").textContent = {
    ready: "EN ATTENTE", opening: "PLAIDOIRIES EN COURS", rebuttal: "DROITS DE RÉPONSE",
    complete: "DÉBAT TERMINÉ", error: "DÉBAT INTERROMPU",
  }[phase] || "ÉTAT INCONNU";
  $("phase-label").dataset.phase = phase;
  $("start-debate").disabled = running || busy;
  $("start-debate").firstChild.textContent = running ? "Débat en cours " : complete || phase === "error" ? "Relancer le débat " : "Lancer le débat ";
  $("load-pr").disabled = running || busy;
  $("diff-file").disabled = running || busy;
  $("reset-demo").disabled = running || busy;

  for (const side of ["for", "against"]) {
    const label = side === "for" ? "Le plaidoyer" : "La contradiction";
    $("" + side + "-opening").textContent = state.debate[side].opening ||
      (running ? "L'agent prépare son intervention…" : `${label} apparaîtra ici après le lancement du débat.`);
    const reply = state.debate[side].rebuttal;
    $(`${side}-reply-block`).hidden = !reply && phase !== "rebuttal";
    $(`${side}-rebuttal`).textContent = reply || "L'agent prépare sa réponse…";
  }
  $("debate-error").hidden = phase !== "error";
  $("debate-error").textContent = phase === "error" ? error : "";

  const room = $("room-url");
  if (state.roomUrl) {
    room.textContent = state.roomUrl.replace(/^https?:\/\//, "");
    room.href = state.roomUrl;
  }
  const { counts, open, outcome } = state.voting;
  $("for-count").textContent = counts.for;
  $("against-count").textContent = counts.against;
  const percentage = counts.total ? Math.round(counts.for * 100 / counts.total) : 0;
  $("for-progress").value = percentage;
  $("vote-bar").dataset.empty = String(counts.total === 0);
  $("for-percent").textContent = counts.total ? `${percentage} %` : "—";
  $("against-percent").textContent = counts.total ? `${100 - percentage} %` : "—";
  $("vote-status").textContent = !complete ? "EN ATTENTE" : open ? "OUVERT" : "CLOS";
  const toggle = $("toggle-voting");
  toggle.disabled = !complete || busy;
  toggle.firstChild.textContent = !complete ? "Vote en attente " : open ? "Clore le vote " : "Rouvrir le vote ";
  if (!complete) {
    $("result-text").textContent = phase === "error"
      ? "Le vote reste fermé : relancez le débat."
      : "Le vote s'ouvrira après le débat.";
  } else if (open) {
    $("result-text").textContent = counts.total
      ? `${counts.total} vote${counts.total > 1 ? "s" : ""} enregistré${counts.total > 1 ? "s" : ""}. À vous de clore le scrutin.`
      : "Le scrutin est ouvert. À vous de jouer !";
  } else {
    $("result-text").textContent = {
      for: "Le public donne raison au camp POUR : avis favorable, éventuellement sous conditions.",
      against: "Le public donne raison au camp CONTRE : la diff est rejetée à titre consultatif.",
      tie: "Égalité : le public n'a pas départagé les deux camps.",
      none: "Aucun vote : aucune décision n'a été prise.",
    }[outcome] || "Résultat indisponible.";
  }
  renderDiff(state.diff);
}

async function refresh() {
  try {
    const state = await request("/api/state");
    render(state);
    if (connectionLost) {
      connectionLost = false;
      notice("Connexion rétablie.", "success");
    }
  } catch (error) {
    connectionLost = true;
    notice(`Connexion au Parlement impossible : ${error.message}`);
  }
}

function confirmDiscard() {
  return !current?.voting.counts.total ||
    window.confirm("Cette action effacera les votes de la séance en cours. Continuer ?");
}

async function perform(action, success) {
  if (busy) return;
  busy = true;
  if (current) render(current);
  notice("");
  try {
    await action();
    if (success) notice(success, "success");
    await refresh();
  } catch (error) {
    notice(error.message);
  } finally {
    busy = false;
    if (current) render(current);
  }
}

$("start-debate").addEventListener("click", () => {
  if (!confirmDiscard()) return;
  void perform(() => request("/api/start", {}));
});

$("toggle-voting").addEventListener("click", () => {
  if (!current) return;
  void perform(() => request("/api/voting", { open: !current.voting.open }));
});

$("load-pr").addEventListener("click", () => {
  if (!confirmDiscard()) return;
  const url = $("pr-url").value.trim();
  void perform(async () => {
    await request("/api/pr", { url });
    $("import-menu").open = false;
  }, "Pull request chargée.");
});

$("diff-file").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  if (!confirmDiscard()) {
    event.target.value = "";
    return;
  }
  void perform(async () => {
    if (file.size > 64 * 1024) throw new Error("La diff dépasse la limite de 64 Ko.");
    await request("/api/diff", { filename: file.name, diff: await file.text() });
    $("import-menu").open = false;
    event.target.value = "";
  }, "Diff chargée.");
});

$("reset-demo").addEventListener("click", () => {
  if (!confirmDiscard()) return;
  void perform(async () => {
    const response = await fetch("/demo.diff");
    if (!response.ok) throw new Error("Impossible de charger la diff de démonstration.");
    await request("/api/diff", { filename: "demo.diff", diff: await response.text() });
    $("import-menu").open = false;
  }, "Diff de démonstration chargée.");
});

$("copy-link").addEventListener("click", async () => {
  try {
    if (!current?.roomUrl || !navigator.clipboard) throw new Error("Sélectionnez l'adresse affichée pour la copier.");
    await navigator.clipboard.writeText(current.roomUrl);
    notice("Lien de participation copié.", "success");
  } catch (error) {
    notice(error.message || "Impossible de copier le lien.");
  }
});

void refresh();
setInterval(() => {
  if (document.visibilityState === "visible") void refresh();
}, 2500);
