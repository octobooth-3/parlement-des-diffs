"use strict";

const $ = (id) => document.getElementById(id);
const { request, renderDiff: renderDiffLines } = window.Parliament;
const match = location.pathname.match(/^\/v\/([a-f0-9]{12})$/);
const room = match?.[1];
let voter = null;
let current = null;
let renderedDiff = null;
let submitting = false;
let connectionLost = false;

function showNotice(message, kind = "error") {
  const element = $("voter-notice");
  element.textContent = message;
  element.dataset.kind = kind;
  element.hidden = !message;
}

function identifyVoter() {
  const key = `parlement-voter-${room}`;
  let id = localStorage.getItem(key);
  if (!/^[a-f0-9]{32}$/.test(id || "")) {
    if (!globalThis.crypto?.getRandomValues) throw new Error("Ce navigateur ne permet pas de sécuriser votre vote.");
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(key, id);
  }
  return id;
}

function renderDiff(text) {
  if (text === renderedDiff) return;
  renderedDiff = text;
  renderDiffLines($("voter-diff-content"), text);
}

function render(state) {
  current = state;
  const complete = state.debate.phase === "complete";
  const open = state.voting.open;
  $("voter-round").textContent = `SÉANCE ${String(state.round || 1).padStart(2, "0")}`;
  $("voter-file").textContent = state.filename;
  $("voter-status").textContent = !complete ? "EN ATTENTE" : open ? "VOTE OUVERT" : "VOTE CLOS";
  $("waiting-card").hidden = complete;
  $("ballot").hidden = !complete;
  if (!complete) {
    const interrupted = state.debate.phase === "error";
    $("waiting-card").querySelector("h2").textContent = interrupted ? "Le débat a été interrompu." : "Le débat se prépare.";
    $("waiting-card").querySelector("p").textContent = interrupted
      ? "L'organisateur peut relancer la séance. Cette page se mettra à jour automatiquement."
      : "Cette page se mettra à jour automatiquement dès que les IA auront terminé.";
  } else {
    for (const side of ["for", "against"]) {
      $(`voter-${side}-opening`).textContent = state.debate[side].opening;
      $(`voter-${side}-rebuttal`).textContent = state.debate[side].rebuttal;
      const button = $(`vote-${side}`);
      button.disabled = !open || !voter || submitting;
      button.setAttribute("aria-pressed", String(state.voting.myVote === side));
      button.firstChild.textContent = state.voting.myVote === side
        ? (side === "for" ? "Votre vote : pour " : "Votre vote : contre ")
        : (side === "for" ? "Voter pour " : "Voter contre ");
    }
    const choice = state.voting.myVote;
    $("your-vote").textContent = choice
      ? `Votre voix est enregistrée pour le camp ${choice === "for" ? "POUR" : "CONTRE"}.${open ? " Vous pouvez changer d'avis." : " Le vote est clos."}`
      : open ? "Choisissez le camp qui vous a convaincu." : "Le vote est clos.";
    $("voter-for-count").textContent = state.voting.counts.for;
    $("voter-against-count").textContent = state.voting.counts.against;
    $("voter-outcome").textContent = {
      pending: "VOTE EN COURS", for: "LE CAMP POUR L'EMPORTE", against: "LE CAMP CONTRE L'EMPORTE",
      tie: "ÉGALITÉ", none: "AUCUN VOTE",
    }[state.voting.outcome] || "RÉSULTAT INDISPONIBLE";
  }
  renderDiff(state.diff);
}

async function refresh() {
  if (!room) {
    showNotice("Lien de participation invalide.");
    return;
  }
  try {
    const suffix = voter ? `?voter=${encodeURIComponent(voter)}` : "";
    const state = await request(`/api/public/${room}${suffix}`);
    render(state);
    if (connectionLost) {
      connectionLost = false;
      showNotice("Connexion rétablie.", "success");
    }
  } catch (error) {
    connectionLost = true;
    showNotice(`Connexion à la séance impossible : ${error.message}`);
  }
}

for (const side of ["for", "against"]) {
  $(`vote-${side}`).addEventListener("click", async () => {
    if (submitting || !voter) return;
    submitting = true;
    if (current) render(current);
    try {
      const state = await request(`/api/public/${room}/vote`, { voter, choice: side });
      render(state);
      showNotice("Votre vote a bien été enregistré.", "success");
    } catch (error) {
      showNotice(error.message);
      await refresh();
    } finally {
      submitting = false;
      if (current) render(current);
    }
  });
}

try {
  if (room) voter = identifyVoter();
} catch (error) {
  showNotice(`Impossible d'enregistrer un vote dans ce navigateur : ${error.message}`);
}
void refresh();
setInterval(() => {
  if (document.visibilityState === "visible") void refresh();
}, 2500);
