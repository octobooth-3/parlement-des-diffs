"use strict";

window.Parliament = {
  async request(url, body) {
    const response = await fetch(url, body === undefined ? {} : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Erreur HTTP ${response.status}.`);
    return data;
  },

  renderDiff(container, text) {
    const fragment = document.createDocumentFragment();
    for (const line of text.split("\n")) {
      const element = document.createElement("span");
      element.className = "diff-line";
      if (line.startsWith("+") && !line.startsWith("+++")) element.classList.add("diff-add");
      else if (line.startsWith("-") && !line.startsWith("---")) element.classList.add("diff-remove");
      else if (line.startsWith("@@")) element.classList.add("diff-hunk");
      else if (/^(diff --git|index |--- |\+\+\+ )/.test(line)) element.classList.add("diff-meta");
      element.textContent = line || " ";
      fragment.append(element);
    }
    container.replaceChildren(fragment);
  },
};
