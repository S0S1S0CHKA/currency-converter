import {
  Dropdown,
  TextField,
  PanelSection,
  PanelSectionRow,
  staticClasses,
  SliderField
} from "@decky/ui";
import {
  definePlugin,
  callable,
  addEventListener,
  removeEventListener,
  fetchNoCors
} from "@decky/api";
import { useState, useEffect } from "react";
import { FaCoins } from "react-icons/fa";

// Интерфейс настроек плагина
interface Settings {
  mode: "auto" | "manual";
  manual_rate: number;
  source_default: string;
  target: string;
  format: "full" | "minimalism";
  placement: "above" | "below";
  original_font_size: number;
  converted_font_size: number;
}

// Вызовы методов бэкенда Python
const getSettingsBackend = callable<[], Settings>("get_settings");
const setSettingsBackend = callable<[settings: Settings], boolean>("set_settings");

// Поддерживаемые символы валют для автоопределения
const CURRENCY_MAP: { [symbol: string]: string } = {
  "₸": "KZT",
  "KZT": "KZT",
  "₽": "RUB",
  "руб.": "RUB",
  "руб": "RUB",
  "RUB": "RUB",
  "$": "USD",
  "USD": "USD",
  "€": "EUR",
  "EUR": "EUR",
  "₴": "UAH",
  "грн.": "UAH",
  "грн": "UAH",
  "UAH": "UAH",
  "zł": "PLN",
  "PLN": "PLN",
  "TL": "TRY",
  "₺": "TRY",
  "TRY": "TRY",
  "£": "GBP",
  "GBP": "GBP",
  "₩": "KRW",
  "KRW": "KRW",
  "¥": "CNY",
  "CNY": "CNY",
  "円": "JPY",
  "JPY": "JPY",
  "AMD": "AMD",
  "GEL": "GEL",
  "₾": "GEL",
  "₹": "INR",
  "INR": "INR",
  "R$": "BRL",
  "BRL": "BRL",
  "CAD": "CAD",
  "C$": "CAD",
  "AUD": "AUD",
  "A$": "AUD",
  "CHF": "CHF"
};

// Символы валют для отображения
const SYMBOL_MAP: { [code: string]: string } = {
  "KZT": "₸",
  "RUB": "₽",
  "USD": "$",
  "EUR": "€",
  "UAH": "₴",
  "TRY": "₺",
  "PLN": "zł",
  "GBP": "£",
  "KRW": "₩",
  "CNY": "¥",
  "JPY": "円",
  "AMD": "драм",
  "GEL": "₾",
  "INR": "₹",
  "BRL": "R$",
  "CAD": "C$",
  "AUD": "A$",
  "CHF": "CHF"
};

function getCurrencySymbol(code: string): string {
  return SYMBOL_MAP[code] || code;
}

// Кэш курсов валют для минимизации сетевых запросов
const ratesCache: { [pair: string]: number } = {};
const pendingFetches: { [pair: string]: Promise<number | null> | undefined } = {};
let allRatesForTarget: { [curr: string]: number } = {};
let lastRatesFetchTime = 0;
let lastRatesTarget = "";

/**
 * Получение всех курсов для целевой валюты за один запрос
 */
async function updateRatesForTarget(target: string): Promise<{ [curr: string]: number }> {
  const now = Date.now();
  if (lastRatesTarget === target && Object.keys(allRatesForTarget).length > 0 && (now - lastRatesFetchTime < 30 * 60 * 1000)) {
    return allRatesForTarget;
  }

  try {
    const res = await fetch(`https://open.er-api.com/v6/latest/${target}`);
    if (res.ok) {
      const data = await res.json();
      if (data && data.result === "success" && data.rates) {
        const newRates: { [curr: string]: number } = {};
        for (const [curr, r] of Object.entries(data.rates)) {
          const rateVal = r as number;
          if (rateVal > 0) {
            newRates[curr] = 1 / rateVal;
            ratesCache[`${curr}_${target}`] = 1 / rateVal;
          }
        }
        newRates[target] = 1.0;
        allRatesForTarget = newRates;
        lastRatesFetchTime = now;
        lastRatesTarget = target;
        return newRates;
      }
    }
  } catch (e) {
    console.error("Ошибка обновления курсов валют:", e);
  }
  return allRatesForTarget;
}

// Таймер для отложенного сохранения настроек (дебаунс)
let saveTimeout: any = null;

function saveSettingsDebounced(newSettings: Settings) {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }
  saveTimeout = setTimeout(() => {
    setSettingsBackend(newSettings);
  }, 400); // 400мс задержки перед отправкой на бэкенд
}

/**
 * Получение курса обмена между валютами с использованием кэша и API
 */
async function fetchRate(source: string, target: string): Promise<number | null> {
  const pair = `${source}_${target}`;
  if (ratesCache[pair]) return ratesCache[pair];
  if (pendingFetches[pair]) return pendingFetches[pair];

  const fetchPromise = (async () => {
    try {
      const rates = await updateRatesForTarget(target);
      if (rates[source]) return rates[source];

      const res = await fetch(`https://open.er-api.com/v6/latest/${source}`);
      if (!res.ok) throw new Error("Ошибка сети");
      const data = await res.json();
      if (data && data.result === "success" && data.rates) {
        // Сохраняем все курсы для текущей базовой валюты
        for (const [t, r] of Object.entries(data.rates)) {
          ratesCache[`${source}_${t}`] = r as number;
        }
        return data.rates[target] || null;
      }
    } catch (e) {
      console.error(`Ошибка получения курса ${source} -> ${target}:`, e);
    }
    return null;
  })();

  pendingFetches[pair] = fetchPromise;
  const rate = await fetchPromise;
  delete pendingFetches[pair];
  return rate;
}

/**
 * Вспомогательная функция для проверки, находится ли элемент внутри уже сконвертированного элемента
 */
function isInsideConvertedElement(el: HTMLElement): boolean {
  let parent = el.parentElement;
  while (parent) {
    if (parent.hasAttribute("data-settings-hash") || parent.hasAttribute("data-original-text")) {
      return true;
    }
    parent = parent.parentElement;
  }
  return false;
}

/**
 * Валидация элемента: отсекаем родительские контейнеры, чтобы не ломать структуру верстки
 */
function isValidPriceElement(el: HTMLElement): boolean {
  if (isInsideConvertedElement(el)) return false;

  // Крупные контейнеры пропускаем
  if (
    el.classList.contains("discount_prices") || 
    el.classList.contains("discount_block") || 
    el.classList.contains("game_purchase_action_bg") ||
    el.classList.contains("StoreSalePriceWidgetContainer")
  ) {
    return false;
  }

  // Если внутри есть дочерние элементы с ценниками, пропускаем родителя (пусть конвертируются дети)
  if (el.children.length > 0) {
    const symbols = Object.keys(CURRENCY_MAP);
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i] as HTMLElement;
      const childTxt = child.innerText || child.textContent || "";
      if (symbols.some(sym => childTxt.includes(sym)) && /\d/.test(childTxt)) {
        return false;
      }
    }
  }

  // Если элемент содержит лейбл "Цена для вас", мы не должны затирать структуру этого блока
  if (el.classList.contains("your_price") && el.querySelector(".your_price_label")) {
    return false;
  }

  // Если внутри есть более мелкие ценники, конвертируем их, а не родительский элемент
  if (el.querySelector(".discount_original_price") || el.querySelector(".discount_final_price")) {
    return false;
  }

  return true;
}

/**
 * Определение валюты и числового значения из текста
 */
function detectCurrencyAndValue(text: string): { currency: string | null; value: number | null; symbol: string | null } {
  let foundSymbol: string | null = null;
  let foundCurrency: string | null = null;

  // Сортируем символы по длине, чтобы составные ("руб.", "грн.", "R$") проверялись первыми
  const sortedSymbols = Object.keys(CURRENCY_MAP).sort((a, b) => b.length - a.length);
  for (const symbol of sortedSymbols) {
    if (text.includes(symbol)) {
      foundSymbol = symbol;
      foundCurrency = CURRENCY_MAP[symbol];
      break;
    }
  }

  if (!foundSymbol) {
    const currencyMatch = text.match(/\b([A-Z]{3})\b/);
    if (currencyMatch && CURRENCY_MAP[currencyMatch[1]]) {
      foundSymbol = currencyMatch[1];
      foundCurrency = CURRENCY_MAP[currencyMatch[1]];
    }
  }

  if (!foundCurrency) {
    return { currency: null, value: null, symbol: null };
  }

  // Очистка текста от букв и символов для парсинга числа
  const cleanText = text
    .replace(foundSymbol!, "")
    .replace(/[^0-9.,\s\u00a0]/g, "")
    .trim();

  // Удаление пробелов
  const noSpaces = cleanText.replace(/[\s\u00a0]/g, "");

  let parsedValue: number | null = null;
  if (noSpaces.includes(",") && noSpaces.includes(".")) {
    const commaIndex = noSpaces.indexOf(",");
    const dotIndex = noSpaces.indexOf(".");
    if (commaIndex < dotIndex) {
      parsedValue = parseFloat(noSpaces.replace(/,/g, ""));
    } else {
      parsedValue = parseFloat(noSpaces.replace(/\./g, "").replace(/,/g, "."));
    }
  } else if (noSpaces.includes(",")) {
    const parts = noSpaces.split(",");
    if (parts[1] && parts[1].length === 2) {
      parsedValue = parseFloat(noSpaces.replace(/,/g, "."));
    } else {
      parsedValue = parseFloat(noSpaces.replace(/,/g, ""));
    }
  } else if (noSpaces.includes(".")) {
    const parts = noSpaces.split(".");
    if (parts[1] && parts[1].length === 2) {
      parsedValue = parseFloat(noSpaces);
    } else {
      parsedValue = parseFloat(noSpaces.replace(/\./g, ""));
    }
  } else {
    parsedValue = parseInt(noSpaces, 10);
  }

  if (isNaN(parsedValue)) {
    return { currency: foundCurrency, value: null, symbol: foundSymbol };
  }

  return { currency: foundCurrency, value: parsedValue, symbol: foundSymbol };
}

/**
 * Красивое форматирование цены под целевую валюту (без лишних пробелов)
 */
function formatPrice(value: number, currencyCode: string): string {
  const symbol = getCurrencySymbol(currencyCode);
  let formattedValue = "";

  if (["RUB", "KZT", "JPY", "KRW"].includes(currencyCode)) {
    const rounded = Math.round(value);
    formattedValue = rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  } else {
    const rounded = value.toFixed(2);
    formattedValue = rounded.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  }

  if (["USD", "GBP", "EUR"].includes(currencyCode) && symbol !== currencyCode) {
    return `${symbol}${formattedValue}`;
  } else {
    return `${formattedValue} ${symbol}`;
  }
}

/**
 * Конвертация отдельного DOM-элемента
 */
function convertElement(el: HTMLElement, settings: Settings, rate: number) {
  if (!isValidPriceElement(el)) return;

  const settingsHash = `${settings.target}-${settings.format}-${settings.placement}-${rate}-${settings.original_font_size}-${settings.converted_font_size}`;
  if (el.getAttribute("data-settings-hash") === settingsHash) {
    return; // Уже сконвертировано с актуальными настройками
  }

  let originalText = el.getAttribute("data-original-text");
  if (originalText) {
    // Используем сохраненный оригинальный текст
  } else {
    originalText = el.innerText || el.textContent || "";
    if (!originalText.trim()) return;

    // Игнорируем проценты скидок и уже сконвертированные строки
    const targetSymbol = SYMBOL_MAP[settings.target] || settings.target;
    if (originalText.includes("%") || originalText.includes("≈") || originalText.includes(targetSymbol) || originalText.includes(settings.target)) {
      return;
    }

    // Сохраняем оригинал навсегда в атрибут элемента
    el.setAttribute("data-original-text", originalText);
  }

  const detected = detectCurrencyAndValue(originalText);
  let srcCurrency = detected.currency;
  let srcValue = detected.value;

  if (!srcCurrency || srcValue === null) {
    const numMatch = originalText.match(/\d+/);
    if (numMatch && settings.source_default) {
      srcCurrency = settings.source_default;
      const parsedNum = parseFloat(originalText.replace(/[^0-9.,]/g, "").replace(/,/g, "."));
      if (!isNaN(parsedNum)) {
        srcValue = parsedNum;
      }
    }
  }

  if (!srcCurrency || srcValue === null) return;

  if (srcCurrency === settings.target) {
    el.innerHTML = originalText;
    el.removeAttribute("data-settings-hash");
    return;
  }

  const convertedValue = srcValue * rate;
  const convertedText = formatPrice(convertedValue, settings.target);

  let newHTML = "";
  if (settings.format === "minimalism") {
    newHTML = `<span style="font-weight: bold; color: #fff; text-decoration: none !important; font-size: ${settings.converted_font_size || 12}px !important;">${convertedText}</span>`;
  } else {
    if (settings.placement === "above") {
      newHTML = `<span style="display: inline-flex; flex-direction: column; align-items: inherit; line-height: 1.2;"><span style="font-weight: bold; color: #fff; text-decoration: none !important; display: inline-block; font-size: ${settings.converted_font_size || 12}px !important;">${convertedText}</span><span style="opacity: 0.6; text-decoration: inherit; font-size: ${settings.original_font_size || 10}px !important;">${originalText}</span></span>`;
    } else {
      newHTML = `<span style="display: inline-flex; flex-direction: column; align-items: inherit; line-height: 1.2;"><span style="opacity: 0.6; text-decoration: inherit; font-size: ${settings.original_font_size || 10}px !important;">${originalText}</span><span style="font-weight: bold; color: #fff; text-decoration: none !important; display: inline-block; font-size: ${settings.converted_font_size || 12}px !important;">${convertedText}</span></span>`;
    }
  }

  el.innerHTML = newHTML;
  el.setAttribute("data-settings-hash", settingsHash);
}

/**
 * Рекурсивный поиск цен в переданном документе или Shadow DOM
 */
async function processPricesInDocument(rootNode: Document | ShadowRoot, settings: Settings) {
  // Внедрение оптимизированных CSS стилей на страницу Магазина
  try {
    const doc = rootNode instanceof ShadowRoot ? rootNode.ownerDocument : rootNode;
    if (doc && !doc.getElementById("currency-converter-styles")) {
      const style = doc.createElement("style");
      style.id = "currency-converter-styles";
      style.innerHTML = `
        .store_main_capsule .app_name > div {
            padding-top: 2px !important;
        }
        .dailydeal_desc, .dailydeal_ctn .discount_block {
            padding: 0px 7px 0px 7px !important;
            font-size: 12px !important;
        }
        html.GamepadMode .store_capsule .discount_block.discount_block_large .discount_prices {
            padding: 0px 6px !important;
        }
        html.GamepadMode .discount_block_large .discount_prices {
            padding: 0px 6px !important;
            background: var(--gpStoreDarkGrey) !important;
        }
        html.GamepadMode .carousel_container.maincap .info {
            display: flex !important;
            flex-wrap: wrap !important;
            justify-content: space-between !important;
            align-items: center !important;
        }
        html.responsive.GamepadMode .carousel_container.maincap .discount_block {
            position: relative !important;
            bottom: initial !important;
            left: initial !important;
            font-size: 14px !important;
            line-height: 21px !important;
            padding: 0px 6px !important;
            max-height: none !important;
            margin-left: auto !important;
        }
        /* Решение проблемы 26px по высоте: сброс статической высоты */
        html.GamepadMode .discount_prices,
        html.GamepadMode .discount_block_large .discount_prices,
        html.GamepadMode .store_capsule .discount_block.discount_block_large .discount_prices {
            height: auto !important;
            min-height: unset !important;
            line-height: normal !important;
        }
      `;
      doc.head?.appendChild(style);
    }
  } catch (e) {}

  const selectors = [
    ".discount_original_price",
    ".discount_final_price",
    ".game_purchase_price",
    ".search_price",
    ".price",
    ".normal_price",
    "[class*=price i]",
    "[class*=Price i]"
  ];

  const elements: HTMLElement[] = [];
  
  // 1. Поиск элементов по стандартным селекторам Steam
  for (const selector of selectors) {
    try {
      const els = rootNode.querySelectorAll(selector);
      els.forEach((el) => {
        if (el instanceof HTMLElement && !elements.includes(el)) {
          elements.push(el);
        }
      });
    } catch (e) {}
  }

  // 2. Универсальный поиск конечных текстовых элементов (children.length === 0)
  try {
    const allEls = rootNode.querySelectorAll("span, div, b, strong, a");
    const symbols = Object.keys(CURRENCY_MAP);
    allEls.forEach((el) => {
      if (el instanceof HTMLElement && el.children.length === 0 && !elements.includes(el)) {
        const txt = el.innerText || el.textContent || "";
        if (txt.length < 50 && symbols.some(s => txt.includes(s)) && /\d/.test(txt)) {
          elements.push(el);
        }
      }
    });
  } catch (e) {}

  // 3. Конвертация найденных цен
  for (const el of elements) {
    if (!isValidPriceElement(el)) continue;

    let originalText = el.getAttribute("data-original-text");
    if (originalText) {
      // Используем чистый оригинальный текст
    } else {
      originalText = el.innerText || el.textContent || "";
      if (!originalText.trim()) continue;

      // Пропускаем проценты скидок и уже сконвертированные строки
      const targetSymbol = SYMBOL_MAP[settings.target] || settings.target;
      if (originalText.includes("%") || originalText.includes("≈") || originalText.includes(targetSymbol) || originalText.includes(settings.target)) {
        continue;
      }

      el.setAttribute("data-original-text", originalText);
    }

    const detected = detectCurrencyAndValue(originalText);
    let srcCurrency = detected.currency;
    let srcValue = detected.value;

    if (!srcCurrency || srcValue === null) {
      const numMatch = originalText.match(/\d+/);
      if (numMatch && settings.source_default) {
        srcCurrency = settings.source_default;
        const parsedNum = parseFloat(originalText.replace(/[^0-9.,]/g, "").replace(/,/g, "."));
        if (!isNaN(parsedNum)) {
          srcValue = parsedNum;
        }
      }
    }

    if (!srcCurrency || srcValue === null) continue;

    let rate = 1.0;
    if (settings.mode === "manual") {
      rate = settings.manual_rate;
    } else {
      const pair = `${srcCurrency}_${settings.target}`;
      if (ratesCache[pair]) {
        rate = ratesCache[pair];
      } else {
        fetchRate(srcCurrency, settings.target).then((fetchedRate) => {
          if (fetchedRate !== null) {
            convertElement(el, settings, fetchedRate);
          }
        });
        continue;
      }
    }

    convertElement(el, settings, rate);
  }
}

/**
 * Сканирование всех областей: основного документа, iframe-фреймов, Shadow DOM и внешних окон (popups)
 */
function scanAll(settings: Settings) {
  // 1. Поиск в основном окне
  processPricesInDocument(document, settings);

  // 2. Рекурсивный поиск внутри всех iframe
  try {
    const iframes = document.querySelectorAll("iframe");
    iframes.forEach((iframe) => {
      try {
        const doc = iframe.contentDocument || iframe.contentWindow?.document;
        if (doc) {
          processPricesInDocument(doc, settings);
        }
      } catch (e) {}
    });
  } catch (e) {}

  // 3. Сканирование всех Shadow DOM элементов основного окна
  try {
    const all = document.querySelectorAll("*");
    all.forEach((el) => {
      if (el.shadowRoot) {
        processPricesInDocument(el.shadowRoot, settings);
      }
    });
  } catch (e) {}

  // 4. Сканирование внешних окон
  try {
    const popupManager = (window as any).g_PopupManager;
    if (popupManager && popupManager.m_mapPopups) {
      const popups = popupManager.m_mapPopups;

      const processPopup = (popup: any) => {
        try {
          const win = popup.m_popupWindow;
          if (win && win.document) {
            processPricesInDocument(win.document, settings);

            const winIframes = win.document.querySelectorAll("iframe");
            winIframes.forEach((iframe: any) => {
              try {
                const doc = iframe.contentDocument || iframe.contentWindow?.document;
                if (doc) {
                  processPricesInDocument(doc, settings);
                }
              } catch (e) {}
            });

            const winAll = win.document.querySelectorAll("*");
            winAll.forEach((el: any) => {
              if (el.shadowRoot) {
                processPricesInDocument(el.shadowRoot, settings);
              }
            });
          }
        } catch (e) {}
      };

      if (typeof popups.forEach === "function") {
        popups.forEach(processPopup);
      } else if (typeof popups.values === "function") {
        for (const popup of popups.values()) {
          processPopup(popup);
        }
      } else {
        for (const popup of Object.values(popups)) {
          processPopup(popup);
        }
      }
    }
  } catch (e) {}
}

// Переменные для обхода CORS через WebSocket CDP
let activeWebSocket: WebSocket | null = null;
let webSocketUrl: string | null = null;
let storePollInterval: any = null;

/**
 * Генерация оптимизированного JS-кода для инжекта на страницу Магазина Steam
 */
function generateInjectJS(settings: Settings, rates: { [curr: string]: number }): string {
  return `
    (() => {
      const settings = ${JSON.stringify(settings)};
      const rates = ${JSON.stringify(rates)};
      const CURRENCY_MAP = ${JSON.stringify(CURRENCY_MAP)};
      const SYMBOL_MAP = ${JSON.stringify(SYMBOL_MAP)};
      const symbols = Object.keys(CURRENCY_MAP);
      
      // Внедрение точечных CSS-стилей от пользователя на страницу Магазина Steam
      if (!document.getElementById("currency-converter-styles")) {
        const style = document.createElement("style");
        style.id = "currency-converter-styles";
        style.innerHTML = \`
          .store_main_capsule .app_name > div {
              padding-top: 2px !important;
          }
          .dailydeal_desc, .dailydeal_ctn .discount_block {
              padding: 0px 7px 0px 7px !important;
              font-size: 12px !important;
          }
          html.GamepadMode .store_capsule .discount_block.discount_block_large .discount_prices {
              padding: 0px 6px !important;
          }
          html.GamepadMode .discount_block_large .discount_prices {
              padding: 0px 6px !important;
              background: var(--gpStoreDarkGrey) !important;
          }
          html.GamepadMode .carousel_container.maincap .info {
              display: flex !important;
              flex-wrap: wrap !important;
              justify-content: space-between !important;
              align-items: center !important;
          }
          html.responsive.GamepadMode .carousel_container.maincap .discount_block {
              position: relative !important;
              bottom: initial !important;
              left: initial !important;
              font-size: 14px !important;
              line-height: 21px !important;
              padding: 0px 6px !important;
              max-height: none !important;
              margin-left: auto !important;
          }
          /* Решение проблемы 26px по высоте: сброс статической высоты */
          html.GamepadMode .discount_prices,
          html.GamepadMode .discount_block_large .discount_prices,
          html.GamepadMode .store_capsule .discount_block.discount_block_large .discount_prices {
              height: auto !important;
              min-height: unset !important;
              line-height: normal !important;
          }
        \`;
        document.head.appendChild(style);
      }
      
      function isInsideConvertedElement(el) {
        let parent = el.parentElement;
        while (parent) {
          if (parent.hasAttribute("data-settings-hash") || parent.hasAttribute("data-original-text")) {
            return true;
          }
          parent = parent.parentElement;
        }
        return false;
      }

      function isValidPriceElement(el) {
        if (isInsideConvertedElement(el)) return false;

        if (
          el.classList.contains("discount_prices") || 
          el.classList.contains("discount_block") || 
          el.classList.contains("game_purchase_action_bg") ||
          el.classList.contains("StoreSalePriceWidgetContainer")
        ) {
          return false;
        }

        if (el.classList.contains("your_price") && el.querySelector(".your_price_label")) {
          return false;
        }

        if (el.querySelector(".discount_original_price") || el.querySelector(".discount_final_price")) {
          return false;
        }

        // Если внутри есть дочерние элементы с ценниками, пропускаем родителя (пусть конвертируются дети)
        if (el.children.length > 0) {
          for (let i = 0; i < el.children.length; i++) {
            const child = el.children[i];
            const childTxt = child.innerText || child.textContent || "";
            if (symbols.some(s => childTxt.includes(s)) && /\\d/.test(childTxt)) {
              return false;
            }
          }
        }

        return true;
      }
      
      function detectCurrencyAndValue(text) {
        let foundSymbol = null;
        let foundCurrency = null;
        const sortedSymbols = symbols.slice().sort((a, b) => b.length - a.length);
        for (const symbol of sortedSymbols) {
          if (text.includes(symbol)) {
            foundSymbol = symbol;
            foundCurrency = CURRENCY_MAP[symbol];
            break;
          }
        }
        
        if (!foundSymbol) {
          const currencyMatch = text.match(/\\b([A-Z]{3})\\b/);
          if (currencyMatch && CURRENCY_MAP[currencyMatch[1]]) {
            foundSymbol = currencyMatch[1];
            foundCurrency = CURRENCY_MAP[currencyMatch[1]];
          }
        }
        
        if (!foundCurrency) return { currency: null, value: null };
        
        const cleanText = text
          .replace(foundSymbol, "")
          .replace(/[^0-9.,\\s\\u00a0]/g, "")
          .trim();
          
        const noSpaces = cleanText.replace(/[\\s\\u00a0]/g, "");
        let parsedValue = null;
        
        if (noSpaces.includes(",") && noSpaces.includes(".")) {
          const commaIndex = noSpaces.indexOf(",");
          const dotIndex = noSpaces.indexOf(".");
          if (commaIndex < dotIndex) {
            parsedValue = parseFloat(noSpaces.replace(/,/g, ""));
          } else {
            parsedValue = parseFloat(noSpaces.replace(/\\./g, "").replace(/,/g, "."));
          }
        } else if (noSpaces.includes(",")) {
          const parts = noSpaces.split(",");
          if (parts[1] && parts[1].length === 2) {
            parsedValue = parseFloat(noSpaces.replace(/,/g, "."));
          } else {
            parsedValue = parseFloat(noSpaces.replace(/,/g, ""));
          }
        } else if (noSpaces.includes(".")) {
          const parts = noSpaces.split(".");
          if (parts[1] && parts[1].length === 2) {
            parsedValue = parseFloat(noSpaces);
          } else {
            parsedValue = parseFloat(noSpaces.replace(/\\./g, ""));
          }
        } else {
          parsedValue = parseInt(noSpaces, 10);
        }
        
        if (isNaN(parsedValue)) return { currency: foundCurrency, value: null };
        return { currency: foundCurrency, value: parsedValue };
      }
      
      function formatPrice(value, currencyCode) {
        const symbol = SYMBOL_MAP[currencyCode] || currencyCode;
        let formattedValue = "";
        if (["RUB", "KZT", "JPY", "KRW"].includes(currencyCode)) {
          const rounded = Math.round(value);
          formattedValue = rounded.toString().replace(/\\B(?=(\\d{3})+(?!\\d))/g, " ");
        } else {
          const rounded = value.toFixed(2);
          formattedValue = rounded.replace(/\\B(?=(\\d{3})+(?!\\d))/g, " ");
        }
        if (["USD", "GBP", "EUR"].includes(currencyCode) && symbol !== currencyCode) {
          return symbol + formattedValue;
        } else {
          return formattedValue + " " + symbol;
        }
      }
      
      const selectors = [
        ".discount_original_price",
        ".discount_final_price",
        ".game_purchase_price",
        ".search_price",
        ".price",
        ".normal_price",
        "[class*=price i]",
        "[class*=Price i]"
      ];
      
      const elements = [];
      for (const selector of selectors) {
        try {
          const els = document.querySelectorAll(selector);
          els.forEach((el) => {
            if (el instanceof HTMLElement && !elements.includes(el)) {
              elements.push(el);
            }
          });
        } catch (e) {}
      }
      
      try {
        const allEls = document.querySelectorAll("span, div, b, strong, a");
        allEls.forEach((el) => {
          if (el instanceof HTMLElement && el.children.length === 0 && !elements.includes(el)) {
            const txt = el.innerText || el.textContent || "";
            if (txt.length < 50 && symbols.some(s => txt.includes(s)) && /\\d/.test(txt)) {
              elements.push(el);
            }
          }
        });
      } catch (e) {}
      
      elements.forEach((el) => {
        if (!isValidPriceElement(el)) return;

        let originalText = el.getAttribute("data-original-text");
        if (originalText) {
          // Восстанавливаем чистый оригинальный текст
        } else {
          originalText = el.innerText || el.textContent || "";
          if (!originalText.trim()) return;

          const targetSymbol = SYMBOL_MAP[settings.target] || settings.target;
          if (originalText.includes("%") || originalText.includes("≈") || originalText.includes(targetSymbol) || originalText.includes(settings.target)) {
            return;
          }

          el.setAttribute("data-original-text", originalText);
        }
        
        const detected = detectCurrencyAndValue(originalText);
        let srcCurrency = detected.currency;
        let srcValue = detected.value;
        
        if (!srcCurrency || srcValue === null) {
          const numMatch = originalText.match(/\\d+/);
          if (numMatch && settings.source_default) {
            srcCurrency = settings.source_default;
            const parsedNum = parseFloat(originalText.replace(/[^0-9.,]/g, "").replace(/,/g, "."));
            if (!isNaN(parsedNum)) {
              srcValue = parsedNum;
            }
          }
        }
        
        if (!srcCurrency || srcValue === null) return;
        if (srcCurrency === settings.target) {
          el.innerHTML = originalText;
          el.removeAttribute("data-settings-hash");
          return;
        }

        let rate = rates[srcCurrency];
        if (!rate && settings.mode === "manual") {
          rate = settings.manual_rate;
        }
        if (!rate) return;

        const settingsHash = settings.target + "-" + settings.format + "-" + settings.placement + "-" + rate.toFixed(4) + "-" + settings.original_font_size + "-" + settings.converted_font_size;
        if (el.getAttribute("data-settings-hash") === settingsHash) return;
        
        const convertedValue = srcValue * rate;
        const convertedText = formatPrice(convertedValue, settings.target);
        
        let newHTML = "";
        if (settings.format === "minimalism") {
          newHTML = '<span style="font-weight: bold; color: #fff; text-decoration: none !important; font-size: ' + (settings.converted_font_size || 12) + 'px !important;">' + convertedText + '</span>';
        } else {
          if (settings.placement === "above") {
            newHTML = '<span style="display: inline-flex; flex-direction: column; align-items: inherit; line-height: 1.2;"><span style="font-weight: bold; color: #fff; text-decoration: none !important; display: inline-block; font-size: ' + (settings.converted_font_size || 12) + 'px !important;">' + convertedText + '</span><span style="opacity: 0.6; font-size: ' + (settings.original_font_size || 10) + 'px !important; text-decoration: inherit;">' + originalText + '</span></span>';
          } else {
            newHTML = '<span style="display: inline-flex; flex-direction: column; align-items: inherit; line-height: 1.2;"><span style="opacity: 0.6; font-size: ' + (settings.original_font_size || 10) + 'px !important; text-decoration: inherit;">' + originalText + '</span><span style="font-weight: bold; color: #fff; text-decoration: none !important; display: inline-block; font-size: ' + (settings.converted_font_size || 12) + 'px !important;">' + convertedText + '</span></span>';
          }
        }
        
        el.innerHTML = newHTML;
        el.setAttribute("data-settings-hash", settingsHash);
      });
    })();
  `;
}

/**
 * Отправка JS-кода во вкладку магазина через WebSocket
 */
async function sendInjection(settings: Settings) {
  if (!activeWebSocket || activeWebSocket.readyState !== WebSocket.OPEN) return;

  let rates = await updateRatesForTarget(settings.target);

  if (settings.mode === "manual") {
    rates = { ...rates, [settings.source_default || "KZT"]: settings.manual_rate };
  }

  const code = generateInjectJS(settings, rates);
  
  try {
    activeWebSocket.send(JSON.stringify({
      id: Math.floor(Math.random() * 100000),
      method: "Runtime.evaluate",
      params: {
        expression: code
      }
    }));
  } catch (e) {}
}

/**
 * Фоновое подключение к отладчику вкладки Магазина Steam
 */
async function checkAndConnectToStore(settings: Settings) {
  if (activeWebSocket && activeWebSocket.readyState === WebSocket.OPEN) {
    sendInjection(settings);
    return;
  }

  let tabs: any[] = [];
  
  // 1. Пытаемся получить список вкладок с порта 8080
  try {
    const res = await fetchNoCors("http://localhost:8080/json");
    if (res.ok) {
      tabs = await res.json();
    }
  } catch (e) {}

  // 2. Если не вышло, пробуем порт 8081
  if (!tabs || tabs.length === 0) {
    try {
      const res = await fetchNoCors("http://localhost:8081/json");
      if (res.ok) {
        tabs = await res.json();
      }
    } catch (e) {}
  }

  if (!tabs || tabs.length === 0) {
    if (activeWebSocket) {
      activeWebSocket.close();
      activeWebSocket = null;
      webSocketUrl = null;
    }
    return;
  }

  // Ищем вкладку Магазина Steam
  const storeTab = tabs.find((t: any) => t.url && t.url.includes("store.steampowered.com"));
  if (!storeTab || !storeTab.webSocketDebuggerUrl) {
    if (activeWebSocket) {
      activeWebSocket.close();
      activeWebSocket = null;
      webSocketUrl = null;
    }
    return;
  }

  // Если URL WebSocket изменился или соединения нет
  if (webSocketUrl !== storeTab.webSocketDebuggerUrl) {
    if (activeWebSocket) {
      activeWebSocket.close();
    }
    webSocketUrl = storeTab.webSocketDebuggerUrl;
    try {
      activeWebSocket = new WebSocket(webSocketUrl!);
      
      activeWebSocket.onopen = () => {
        sendInjection(settings);
      };
      
      activeWebSocket.onclose = () => {
        activeWebSocket = null;
        webSocketUrl = null;
      };
      
      activeWebSocket.onerror = () => {
        activeWebSocket = null;
        webSocketUrl = null;
      };
    } catch (e) {
      activeWebSocket = null;
      webSocketUrl = null;
    }
  } else if (activeWebSocket && activeWebSocket.readyState === WebSocket.OPEN) {
    sendInjection(settings);
  }
}

// Глобальные переменные для фонового опроса
let activeSettings: Settings | null = null;
let pollInterval: any = null;

/**
 * Запуск фонового опроса DOM, работающего глобально во всех CEF targets
 */
function startPolling(settings: Settings) {
  activeSettings = settings;
  if (pollInterval) {
    clearInterval(pollInterval);
  }
  if (storePollInterval) {
    clearInterval(storePollInterval);
  }

  // 1. Опрос локального DOM в текущей CEF-вкладке (каждые 800мс)
  pollInterval = setInterval(() => {
    if (activeSettings) {
      scanAll(activeSettings);
    }
  }, 800);

  // 2. Периодический инжект во вкладку Магазина Steam через WebSocket
  storePollInterval = setInterval(() => {
    if (activeSettings) {
      checkAndConnectToStore(activeSettings);
    }
  }, 800);
}

/**
 * Компонент настроек в меню быстрого доступа (QAM)
 */
function Content() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [manualRateStr, setManualRateStr] = useState<string>("");

  useEffect(() => {
    let resolved = false;

    // Временные дефолтные настройки на случай сбоя бэкенда
    const defaultSettings: Settings = {
      mode: "auto",
      manual_rate: 0.20,
      source_default: "KZT",
      target: "RUB",
      format: "full",
      placement: "below",
      original_font_size: 10,
      converted_font_size: 12
    };

    // Запускаем таймаут на 800мс. Если бэкенд не отвечает, загружаем дефолт, чтобы не вешать QAM
    const timeout = setTimeout(() => {
      if (!resolved) {
        console.warn("Таймаут получения настроек из бэкенда. Используем дефолтные параметры.");
        setSettings(defaultSettings);
        setManualRateStr("0.20");
      }
    }, 800);

    // Первичная загрузка
    getSettingsBackend()
      .then((loadedSettings) => {
        resolved = true;
        clearTimeout(timeout);
        if (loadedSettings) {
          setSettings(loadedSettings);
          setManualRateStr(loadedSettings.manual_rate?.toString() || "0.20");
        } else {
          setSettings(defaultSettings);
          setManualRateStr("0.20");
        }
      })
      .catch((err) => {
        resolved = true;
        clearTimeout(timeout);
        console.error("Ошибка загрузки настроек из бэкенда:", err);
        setSettings(defaultSettings);
        setManualRateStr("0.20");
      });

    // Слушаем изменение настроек во всех вкладках (синхронизация)
    const l = addEventListener<[Settings]>("settings_changed", (newSettings) => {
      if (newSettings) {
        setSettings(newSettings);
        
        // Обновляем строку ввода ручного коэффициента только если числовое значение действительно отличается,
        // чтобы избежать затирания нулей на конце или точки в процессе набора пользователем.
        setManualRateStr((prevStr) => {
          const safeStr = prevStr || "";
          const currentVal = parseFloat(safeStr.replace(/,/g, "."));
          if (!isNaN(currentVal) && currentVal === newSettings.manual_rate) {
            return prevStr;
          }
          return newSettings.manual_rate?.toString() || "0.20";
        });
      }
    });

    return () => {
      removeEventListener("settings_changed", l);
    };
  }, []);

  if (!settings) {
    return <PanelSection title="Загрузка настроек..."></PanelSection>;
  }

  const updateSetting = (key: keyof Settings, value: any) => {
    const updated = { ...settings, [key]: value };
    setSettings(updated);
    saveSettingsDebounced(updated);
  };

  const handleManualRateChange = (val: string) => {
    setManualRateStr(val);
    const parsed = parseFloat(val.replace(/,/g, "."));
    if (!isNaN(parsed) && parsed > 0) {
      updateSetting("manual_rate", parsed);
    }
  };

  const modeOptions = [
    { data: "auto", label: "Автоматический" },
    { data: "manual", label: "Ручной курс" }
  ];

  const currencyOptions = [
    { data: "RUB", label: "RUB (₽)" },
    { data: "USD", label: "USD ($)" },
    { data: "EUR", label: "EUR (€)" },
    { data: "KZT", label: "KZT (₸)" },
    { data: "INR", label: "INR (₹)" },
    { data: "TRY", label: "TRY (₺)" },
    { data: "UAH", label: "UAH (₴)" },
    { data: "GBP", label: "GBP (£)" },
    { data: "PLN", label: "PLN (zł)" }
  ];

  const formatOptions = [
    { data: "full", label: "Полный" },
    { data: "minimalism", label: "Минимализм" }
  ];

  const placementOptions = [
    { data: "above", label: "Сверху" },
    { data: "below", label: "Снизу" }
  ];

  return (
    <PanelSection title="Параметры конвертера">
      {/* Блок инструкции для пользователя вверху панели настроек */}
      <PanelSectionRow>
        <div style={{
          backgroundColor: "#3d2e1c",
          borderLeft: "4px solid #f0a020",
          padding: "10px",
          borderRadius: "4px",
          marginBottom: "12px",
          lineHeight: "1.4"
        }}>
          <div style={{ fontSize: "12px", fontWeight: "bold", color: "#f0a020", marginBottom: "4px" }}>
            Важное требование
          </div>
          <div style={{ fontSize: "11px", color: "#e0e0e0" }}>
            Для работы конвертера в магазине включите режим разработчика: 
            <strong style={{ color: "#fff" }}> Настройки → Система → Включить режим разработчика</strong>, 
            затем в новом меню <strong style={{ color: "#fff" }}>«Разработчик»</strong> активируйте 
            <strong style={{ color: "#fff" }}> «Разрешить удаленную отладку CEF»</strong> (Allow Remote CEF Debugging).
          </div>
        </div>
      </PanelSectionRow>

      {/* РАЗДЕЛ 1: Базовые параметры */}
      <div style={{
        fontSize: "11px",
        fontWeight: "bold",
        color: "#66c0f4",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
        marginBottom: "8px",
        marginTop: "4px"
      }}>
        Целевые параметры
      </div>

      {/* Целевая валюта */}
      <PanelSectionRow>
        <div style={{ marginBottom: "6px" }}>
          <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Целевая валюта</div>
          <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
            Валюта, в которую будут пересчитаны все цены в магазине (например, рубли ₽)
          </div>
        </div>
        <Dropdown
          menuLabel="Целевая валюта"
          rgOptions={currencyOptions}
          selectedOption={settings.target}
          onChange={(opt: any) => updateSetting("target", opt.data)}
        />
      </PanelSectionRow>

      {/* РАЗДЕЛ 2: Настройка курса */}
      <div style={{
        height: "1px",
        backgroundColor: "#2e3a47",
        margin: "16px 0 10px 0"
      }} />
      <div style={{
        fontSize: "11px",
        fontWeight: "bold",
        color: "#66c0f4",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
        marginBottom: "8px"
      }}>
        Настройка курса
      </div>

      {/* Режим курса */}
      <PanelSectionRow>
        <div style={{ marginBottom: "6px" }}>
          <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Режим курса</div>
          <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
            «Автоматический» обновляет курсы через интернет. «Ручной курс» использует ваш собственный коэффициент.
          </div>
        </div>
        <Dropdown
          menuLabel="Режим курса"
          rgOptions={modeOptions}
          selectedOption={settings.mode}
          onChange={(opt: any) => updateSetting("mode", opt.data)}
        />
      </PanelSectionRow>

      {/* Валюта по умолчанию */}
      {settings.mode === "auto" && (
        <PanelSectionRow>
          <div style={{ marginBottom: "6px", marginTop: "8px" }}>
            <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Валюта по умолчанию</div>
            <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
              Используется для расчетов, если плагин не смог автоопределить валюту на странице по значку
            </div>
          </div>
          <Dropdown
            menuLabel="Валюта по умолчанию"
            rgOptions={currencyOptions}
            selectedOption={settings.source_default}
            onChange={(opt: any) => updateSetting("source_default", opt.data)}
          />
        </PanelSectionRow>
      )}

      {/* Поле ввода для ручного курса */}
      {settings.mode === "manual" && (
        <PanelSectionRow>
          <div style={{ marginBottom: "6px", marginTop: "8px" }}>
            <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Ручной коэффициент</div>
            <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
              Задайте курс обмена (например: 1 тенге = 0.20 рубля)
            </div>
          </div>
          <TextField
            label="Курс (1 исх. = X цел.)"
            value={manualRateStr}
            onChange={(e: any) => handleManualRateChange(e.target.value)}
          />
        </PanelSectionRow>
      )}

      {/* РАЗДЕЛ 3: Настройка размеров */}
      <div style={{
        height: "1px",
        backgroundColor: "#2e3a47",
        margin: "16px 0 10px 0"
      }} />
      <div style={{
        fontSize: "11px",
        fontWeight: "bold",
        color: "#66c0f4",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
        marginBottom: "8px"
      }}>
        Настройка размеров
      </div>

      {/* Размер оригинальной цены */}
      <PanelSectionRow>
        <SliderField
          label={`Размер оригинала: ${settings.original_font_size || 10}px`}
          description="Размер оригинальной цены (по умолчанию 10px)"
          value={settings.original_font_size || 10}
          min={1}
          max={16}
          step={1}
          onChange={(val: number) => updateSetting("original_font_size", val)}
        />
      </PanelSectionRow>

      {/* Размер сконвертированной цены */}
      <PanelSectionRow>
        <SliderField
          label={`Размер конвертации: ${settings.converted_font_size || 12}px`}
          description="Размер сконвертированной цены (по умолчанию 12px)"
          value={settings.converted_font_size || 12}
          min={1}
          max={16}
          step={1}
          onChange={(val: number) => updateSetting("converted_font_size", val)}
        />
      </PanelSectionRow>

      {/* РАЗДЕЛ 4: Стили отображения */}
      <div style={{
        height: "1px",
        backgroundColor: "#2e3a47",
        margin: "16px 0 10px 0"
      }} />
      <div style={{
        fontSize: "11px",
        fontWeight: "bold",
        color: "#66c0f4",
        textTransform: "uppercase",
        letterSpacing: "0.5px",
        marginBottom: "8px"
      }}>
        Стили отображения
      </div>

      {/* Формат отображения цен */}
      <PanelSectionRow>
        <div style={{ marginBottom: "6px" }}>
          <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Формат отображения</div>
          <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
            «Полный» показывает старую и новую цену. «Минимализм» показывает только новую цену.
          </div>
        </div>
        <Dropdown
          menuLabel="Формат отображения"
          rgOptions={formatOptions}
          selectedOption={settings.format}
          onChange={(opt: any) => updateSetting("format", opt.data)}
        />
      </PanelSectionRow>

      {/* Расположение цены */}
      {settings.format === "full" && (
        <PanelSectionRow>
          <div style={{ marginBottom: "6px", marginTop: "8px" }}>
            <div style={{ fontSize: "13px", fontWeight: "bold", color: "#fff" }}>Расположение цен</div>
            <div style={{ fontSize: "11px", color: "#a3a3a3", marginTop: "2px", lineHeight: "1.3" }}>
              Где отображать новую сконвертированную цену относительно оригинальной (Сверху или Снизу)
            </div>
          </div>
          <Dropdown
            menuLabel="Расположение цен"
            rgOptions={placementOptions}
            selectedOption={settings.placement}
            onChange={(opt: any) => updateSetting("placement", opt.data)}
          />
        </PanelSectionRow>
      )}
    </PanelSection>
  );
}

export default definePlugin(() => {
  const defaultSettings: Settings = {
    mode: "auto",
    manual_rate: 0.20,
    source_default: "KZT",
    target: "RUB",
    format: "full",
    placement: "below",
    original_font_size: 10,
    converted_font_size: 12
  };

  // Инициализируем настройки и запускаем опрос глобально
  getSettingsBackend()
    .then((loadedSettings) => {
      if (loadedSettings) {
        startPolling(loadedSettings);
      } else {
        startPolling(defaultSettings);
      }
    })
    .catch((err) => {
      console.error("Ошибка при инициализации опроса цен:", err);
      startPolling(defaultSettings);
    });

  // Слушаем изменения настроек из бэкенда во всех вкладках
  const listener = addEventListener<[Settings]>("settings_changed", (newSettings) => {
    if (newSettings) {
      startPolling(newSettings);
    }
  });

  return {
    name: "Currency Converter",
    titleView: <div className={staticClasses.Title}>Конвертер валют</div>,
    content: <Content />,
    icon: <FaCoins />,
    onDismount() {
      removeEventListener("settings_changed", listener);
      if (pollInterval) {
        clearInterval(pollInterval);
      }
      if (storePollInterval) {
        clearInterval(storePollInterval);
      }
      if (activeWebSocket) {
        activeWebSocket.close();
      }
    },
  };
});
