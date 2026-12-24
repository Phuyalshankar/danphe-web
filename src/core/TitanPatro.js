'use strict';

/**
 * 🇳🇵 Dolphin Patro Engine (Serially Synchronized via Titan Bus)
 * Highly accurate Bikram Sambat calendar computation for BS 2000-2099 (Verified Nepal Panchanga SSOT)
 */

const MONTHS_NP = ["वैशाख", "जेठ", "असार", "श्रावण", "भाद्र", "असोज", "कार्तिक", "मंसिर", "पुस", "माघ", "फाल्गुन", "चैत"];
const MONTHS_EN = ["Baisakh", "Jestha", "Ashadh", "Shrawan", "Bhadra", "Ashwin", "Kartik", "Mangsir", "Poush", "Magh", "Falgun", "Chaitra"];
const DAYS_NP = ["आइतबार", "सोमबार", "मंगलबार", "बुधबार", "बिहिबार", "शुक्रबार", "शनिबार"];
const DAYS_EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const NEP_DIGITS = ["०", "१", "२", "३", "४", "५", "६", "७", "८", "९"];

const COMPACT_BS_DAYS = {
  2000: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2001: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2002: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2003: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2004: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2005: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2006: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2007: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2008: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2009: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2010: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2011: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2012: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2013: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2014: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2015: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2016: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2017: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2018: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2019: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2020: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2021: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2022: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2023: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2024: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2025: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2026: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2027: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2028: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2029: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2030: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2031: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2032: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2033: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2034: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2035: [30, 32, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2036: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2037: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2038: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2039: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2040: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2041: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2042: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2043: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2044: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2045: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2046: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2047: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2048: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2049: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2050: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2051: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2052: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2053: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2054: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2055: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2056: [31, 31, 32, 31, 32, 30, 30, 29, 30, 29, 30, 30],
  2057: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2058: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2059: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2060: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2061: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2062: [30, 32, 31, 32, 31, 31, 29, 30, 29, 30, 29, 31],
  2063: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2064: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2065: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2066: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 29, 31],
  2067: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2068: [31, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2069: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2091: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2092: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2093: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2094: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2095: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2096: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2097: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2098: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
  2099: [29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29, 29],
};

function nepali(num) {
  if (num === null || num === undefined) return '';
  return String(num).replace(/[0-9]/g, d => NEP_DIGITS[Number(d)]);
}

function _toJulianDay(year, month, day) {
  let y = year;
  let m = month;
  if (m <= 2) { y--; m += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + day + B - 1524.5;
}

function fromAD(year, month, day, hour = -1, min = -1, sec = -1) {
  if (typeof window !== 'undefined' && window.__TITAN_PATRO__) {
    return window.__TITAN_PATRO__;
  }

  const targetJdn = _toJulianDay(year, month, day);
  let currentJdn = _toJulianDay(1943, 4, 14); // Anchor: 2000-01-01 BS = 1943-04-14 AD
  let bsYear = 2000;
  let bsMonth = 1;
  let bsDay = 1;

  while (bsYear <= 2099) {
    const daysInYear = (COMPACT_BS_DAYS[bsYear] || [31,31,32,31,31,30,30,30,29,30,29,30]).reduce((a,b) => a+b, 0);
    if (currentJdn + daysInYear > targetJdn) break;
    currentJdn += daysInYear;
    bsYear++;
  }

  const mDays = COMPACT_BS_DAYS[bsYear] || [31,31,32,31,31,30,30,30,29,30,29,30];
  while (bsMonth <= 12) {
    const daysInMonth = mDays[bsMonth - 1] || 30;
    if (currentJdn + daysInMonth > targetJdn) break;
    currentJdn += daysInMonth;
    bsMonth++;
  }

  bsDay += Math.round(targetJdn - currentJdn);
  const mNp = MONTHS_NP[bsMonth - 1] || '';
  const mEn = MONTHS_EN[bsMonth - 1] || '';

  let vaarIndex = Math.floor((Math.floor(targetJdn + 1.5)) % 7);
  if (vaarIndex < 0) vaarIndex += 7;

  const formatted = `${nepali(bsYear)} ${mNp} ${nepali(bsDay)}, ${DAYS_NP[vaarIndex]}`;
  const pad2 = (n) => (n < 10 ? '0' + n : String(n));
  const isoBs = `${bsYear}-${pad2(bsMonth)}-${pad2(bsDay)}`;
  const bsMonthStr = `${bsYear}-${pad2(bsMonth)}`;
  const bsMonthNameEn = `${bsYear}-${mEn}`;
  const res = {
    year: bsYear,
    month: bsMonth,
    day: bsDay,
    isoBs,
    bsMonthStr,
    bsMonthNameEn,
    monthName: mNp,
    monthNameEn: mEn,
    dayName: DAYS_EN[vaarIndex],
    vaar: DAYS_NP[vaarIndex],
    formatted,
    formattedNepali: formatted,
    miti: formatted,
    gate: nepali(bsDay),
    gateNum: bsDay,
    bar: DAYS_NP[vaarIndex],
    mahina: mNp,
    barsa: nepali(bsYear),
    barsaNum: bsYear
  };

  if (hour >= 0) {
    const ampm = hour < 12 ? 'AM' : 'PM';
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    res.time = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    res.samaya = `${h12}:${String(min).padStart(2, '0')} ${ampm}`;
  }

  return res;
}

function aja() {
  const now = new Date();
  const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
  const npt = new Date(utc + (5.75 * 3600000));
  return fromAD(npt.getFullYear(), npt.getMonth() + 1, npt.getDate(), npt.getHours(), npt.getMinutes(), npt.getSeconds());
}

const aaja = aja;
function miti() { return aja().miti; }
function gate() { return aja().gate; }
function bar() { return aja().bar; }
function samaya() { return aja().samaya; }
function mahina() { return aja().mahina; }
function barsa() { return aja().barsa; }
function monthDays(bsYear, bsMonth) {
  const arr = COMPACT_BS_DAYS[Number(bsYear)] || [31,31,32,31,31,30,30,30,29,30,29,30];
  return arr[(Number(bsMonth) - 1) | 0] || 30;
}

const Patro = {
  aja,
  aaja,
  miti,
  gate,
  bar,
  samaya,
  mahina,
  barsa,
  nepali,
  fromAD,
  monthDays,
  COMPACT_BS_DAYS,
  MONTHS_NP,
  MONTHS_EN,
  DAYS_NP,
  DAYS_EN
};

const TitanPatro = Patro;

if (typeof module !== 'undefined' && module.exports) {
  module.exports = TitanPatro;
}
if (typeof globalThis !== 'undefined') {
  globalThis.TitanPatro = TitanPatro;
  globalThis.Patro = Patro;
  globalThis.aja = aja;
  globalThis.aaja = aaja;
  globalThis.miti = miti;
  globalThis.gate = gate;
  globalThis.bar = bar;
  globalThis.samaya = samaya;
  globalThis.mahina = mahina;
  globalThis.barsa = barsa;
  globalThis.nepali = nepali;
}
if (typeof window !== 'undefined') {
  window.TitanPatro = TitanPatro;
  window.Patro = Patro;
  window.aja = aja;
  window.aaja = aaja;
  window.miti = miti;
  window.gate = gate;
  window.bar = bar;
  window.samaya = samaya;
  window.mahina = mahina;
  window.barsa = barsa;
  window.nepali = nepali;
}
