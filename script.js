// ==UserScript==
// @name         CoinGlass - spot volume as % of futures volume
// @namespace    coinglass-spot-futures-ratio
// @version      1.3.0
// @description  Adds a "Spot / Futures" card (spot as % of futures, and spot as % of spot + futures) next to the 24h futures and spot volume cards on CoinGlass coin volume pages.
// @match        https://www.coinglass.com/*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

// @match covers the whole site because CoinGlass switches pages without reloading.
// The script only does something on /volume/<coin>, e.g. /volume/BTC (English site).

(function () {
  'use strict';

  const TITLE = 'Spot / Futures';
  // The figures in the card, top to bottom: the caption under each one and how it is calculated
  const ROWS = [
    { note: 'raw', ratio: (spot, futures) => spot / futures },
    { note: 'combined', ratio: (spot, futures) => spot / (spot + futures) },
  ];
  const DECIMALS = 2;

  const BOX_ID = 'spot-futures-ratio';
  const CARD = '.MuiCard-root, .cgj-card';
  const UNITS = { '': 1, K: 1e3, M: 1e6, B: 1e9, T: 1e12 };

  const BOX_WIDTH = 190; // 170px card + the site's 20px gap between cards

  const style = document.createElement('style');
  style.textContent = `
    #${BOX_ID}, #${BOX_ID} > * { box-sizing: border-box; }
    #${BOX_ID} { padding-top: 10px; white-space: nowrap; }
    #${BOX_ID} > *, #${BOX_ID} > * > * { height: auto; }
    #${BOX_ID} .ratio-rows { width: 100%; padding-top: 10px; text-align: center; }
    #${BOX_ID} .ratio-row { justify-content: center; margin: 0; padding: 0; font-size: 20px; line-height: 28px; }
    #${BOX_ID} .ratio-value { font-size: inherit; line-height: inherit; }
    #${BOX_ID} .ratio-note { font-size: 14px; line-height: 18px; }
    #${BOX_ID} .ratio-note + .ratio-row { margin-top: 8px; }
    @media (min-width: 900px) {
      #${BOX_ID} { width: 260px; margin: 0 auto; padding-top: 20px; }
    }
    #${BOX_ID}.beside {
      position: absolute; top: 0; bottom: 0; left: 100%;
      width: ${BOX_WIDTH}px; margin: 0; padding: 0 0 0 20px;
    }
    #${BOX_ID}.beside > * { padding-left: 8px; padding-right: 8px; }
  `;
  document.head.append(style);

  // "$70.02B" -> 70020000000, or null while the page still shows "--"
  function toNumber(text) {
    const match = /^\$([\d,]+(?:\.\d+)?)([KMBT]?)$/.exec(text.trim());
    return match ? parseFloat(match[1].replace(/,/g, '')) * UNITS[match[2]] : null;
  }

  // Finds the two 24h cards by their titles. Class names like "box10__KeD93" are
  // avoided on purpose: they change whenever CoinGlass updates the site.
  function readCards() {
    if (!/^\/volume\/[^/]+/.test(location.pathname)) return null;

    const panel = document.querySelector('h1')?.closest(CARD);
    if (!panel) return null;

    const found = {};
    for (const card of panel.querySelectorAll(CARD)) {
      if (card.closest(`#${BOX_ID}`)) continue;
      const title = card.querySelector('hr')?.previousElementSibling;
      const number = card.querySelector('.Number'); // the first one is the volume, the second the 24h change
      if (!title || !number) continue;

      const entry = { card, title, number, value: toNumber(number.textContent) };
      if (/futures/i.test(title.textContent)) found.futures = entry;
      else if (/spot/i.test(title.textContent)) found.spot = entry;
    }
    return found.futures?.value && found.spot?.value != null ? found : null;
  }

  // Spot share of the last 30 days, from the first bar of "<coin> Volume Distribution (30D)"
  // (futures share, then spot share). Returns e.g. "8.69", or null if it isn't loaded.
  function readSpotShare30d() {
    const heading = [...document.querySelectorAll('h2')]
      .find((h) => /volume distribution\s*\(30d\)/i.test(h.textContent));
    if (!heading) return null;

    const shares = [...heading.parentElement.querySelectorAll('*')]
      .filter((el) => !el.children.length && /^\d+(\.\d+)?%$/.test(el.textContent.trim()));
    return shares[1] ? parseFloat(shares[1].textContent).toFixed(DECIMALS) : null;
  }

  // Copies the (empty) elements of the futures card, so the new card always has
  // the site's own look in both the dark and the light theme.
  function buildBox({ card, title, number }) {
    const divider = card.querySelector('hr');

    const newTitle = title.cloneNode(false);
    newTitle.textContent = TITLE;
    const rows = document.createElement('div');
    rows.className = 'ratio-rows';
    rows.append(...ROWS.flatMap(({ note }) => {
      const newValue = number.parentElement.cloneNode(true);
      newValue.classList.add('ratio-row');
      newValue.querySelector('.Number').classList.add('ratio-value');
      const newNote = document.createElement('div');
      newNote.className = 'ratio-note';
      newNote.textContent = note;
      return [newValue, newNote];
    }));

    const body = divider.parentElement.cloneNode(false);
    body.append(newTitle, divider.cloneNode(false), rows);
    const newCard = card.cloneNode(false);
    newCard.append(body);

    const box = document.createElement('div');
    box.id = BOX_ID;
    box.append(newCard);
    return box;
  }

  // Makes the three cards equally tall, and centres the figures of the shorter ones
  // in the space under their divider. Everything changed is remembered for resetCards().
  let adjusted = [];
  function equalizeCards(cards) {
    const heights = cards.map((card) => card.offsetHeight);
    const tallest = Math.max(...heights);
    cards.forEach((card, i) => {
      const extra = tallest - heights[i];
      if (!extra) return;
      adjusted.push(card);
      card.style.minHeight = `${tallest}px`;
      const excess = card.offsetHeight - tallest; // padding, if the card is not border-box
      if (excess > 0) card.style.minHeight = `${tallest - excess}px`;

      let el = card.querySelector('hr').nextElementSibling;
      for (; el; el = el.nextElementSibling) {
        adjusted.push(el);
        el.style.transform = `translateY(${extra / 2}px)`;
      }
    });
  }

  function resetCards() {
    for (const el of adjusted) {
      el.style.minHeight = '';
      el.style.transform = '';
    }
    adjusted = [];
  }

  // Puts the box right of the Spot card, with the three cards centred as one group.
  // If the row is too narrow for that, the box goes underneath.
  function placeBox(box, futuresCard, spotCard) {
    const spotColumn = spotCard.parentElement;
    const row = spotColumn.parentElement;
    spotColumn.style.marginRight = ''; // measure the site's own layout
    const a = futuresCard.getBoundingClientRect();
    const b = spotCard.getBoundingClientRect();
    const blank = row.clientWidth - (Math.max(a.right, b.right) - Math.min(a.left, b.left));
    const beside = blank >= BOX_WIDTH;

    const home = beside ? spotColumn : row.parentElement;
    if (home.lastElementChild !== box) home.append(box);
    box.classList.toggle('beside', beside);
    spotColumn.style.position = 'relative';
    spotColumn.style.marginRight = beside ? `${BOX_WIDTH}px` : '';
    if (beside) equalizeCards([futuresCard, spotCard, box.firstElementChild]);
  }

  function update() {
    resetCards();
    let box = document.getElementById(BOX_ID);
    const cards = readCards();

    if (!cards) {
      // Another page, data still loading, or a coin without both markets
      if (box) {
        box.parentElement.style.marginRight = '';
        box.remove();
      }
      return;
    }

    const { futures, spot } = cards;
    box ??= buildBox(futures);

    const share30d = readSpotShare30d();
    const prefix = share30d === null ? '' : `${share30d} / `; // 30d figure / 24h figure
    const outputs = box.querySelectorAll('.ratio-value');
    ROWS.forEach(({ ratio }, i) => {
      const text = `${prefix}${(ratio(spot.value, futures.value) * 100).toFixed(DECIMALS)}%`;
      if (outputs[i].textContent !== text) outputs[i].textContent = text;
    });

    placeBox(box, futures.card, spot.card);
  }

  // Recalculate whenever the page changes (new figures, another coin), at most 5x a second
  let queued = false;
  function queueUpdate() {
    if (queued) return;
    queued = true;
    setTimeout(() => {
      queued = false;
      update();
    }, 200);
  }

  new MutationObserver(queueUpdate).observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
  });
  window.addEventListener('resize', queueUpdate);
  update();
})();
